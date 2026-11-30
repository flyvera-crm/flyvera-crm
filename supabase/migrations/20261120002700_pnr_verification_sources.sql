-- ════════════════════════════════════════════════════════════════════════════
-- FLYVERA CRM · Migration 27 · PNR verification: results, source, and an API path
-- ════════════════════════════════════════════════════════════════════════════
-- Extends migration 23 (manual PNR verification). Verification stays separate from the PNR's reservation
-- status and from tickets (issue_ticket and 13-digit ticket numbers are unchanged).
--
--   1. Results: Pending / Verified / Not found / Failed.
--        Not found  the airline or supplier has no such reservation (was "Not verified");
--        Failed     the check couldn't be completed (supplier unreachable, API error).
--      Not found and Failed must say why.
--   2. verification_source: how the result was obtained.
--        Manual supplier check  a staff member checked with the supplier / airline directly;
--        Supplier API, Airline API  returned by an authorised connection (only the server's supplier
--        connection can record these, never a staff member's own call).
--      Every result has a source; Pending has none.
--   3. verify_pnr(pnr, status, notes): unchanged signature and roles (admins and ticketing agents); now
--      accepts the new results and records the source as "Manual supplier check".
--   4. record_pnr_api_verification(...): for the server's supplier connection only (service role). It records
--      an API result for the staff member who asked for the check, after checking they may verify PNRs.
--      Not callable by app users. No API is connected today, so it is unused until one is.
--   5. A PNR is never verified because its format looks right: only these two functions set a result,
--      and the existing guard (migration 23) keeps every other path from changing it.
--
-- Unchanged: who may read, add, edit or delete PNRs; the PNR status values; the reset to Pending when a PNR's
-- identity changes; the booking timeline line and the audit trail (pnr_records is already audited).
-- Existing results keep their meaning ("Not verified" becomes "Not found"; production and staging have none).

-- ── 1. Results ───────────────────────────────────────────────────────────────
alter type public.pnr_verification_status rename value 'Not verified' to 'Not found';
alter type public.pnr_verification_status add value if not exists 'Failed';

-- ── 2. Source ───────────────────────────────────────────────────────────────
create type public.pnr_verification_source as enum ('Manual supplier check', 'Supplier API', 'Airline API');

alter table public.pnr_records add column verification_source public.pnr_verification_source;
-- Results recorded before this migration were all manual checks.
update public.pnr_records set verification_source = 'Manual supplier check' where verification_status <> 'Pending';

-- Compared as text, so the new enum value isn't used in the transaction that adds it.
alter table public.pnr_records
  drop constraint pnr_records_not_verified_needs_notes,
  add constraint pnr_records_negative_result_needs_notes
    check (verification_status::text not in ('Not found', 'Failed') or char_length(btrim(coalesce(verification_notes, ''))) >= 3),
  add constraint pnr_records_result_has_source
    check ((verification_status::text = 'Pending') = (verification_source is null));

comment on column public.pnr_records.verification_source is
  'How the verification result was obtained: Manual supplier check (staff, verify_pnr) or Supplier API / Airline API (server connection, record_pnr_api_verification). Null while Pending.';

-- ── 3. The guard also protects the source ────────────────────────────────────
create or replace function private.guard_pnr_verification()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or current_setting('crm.verifying_pnr', true) = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- A new PNR always starts unverified, whatever was sent.
    new.verification_status := 'Pending';
    new.verification_source := null;
    new.verified_at := null;
    new.verified_by := null;
    new.verification_notes := null;
    return new;
  end if;

  -- Identifying details changed: the earlier check no longer applies.
  if (new.record_locator, new.airline_locator, new.airline, new.provider)
     is distinct from (old.record_locator, old.airline_locator, old.airline, old.provider) then
    new.verification_status := 'Pending';
    new.verification_source := null;
    new.verified_at := null;
    new.verified_by := null;
    new.verification_notes := null;
    return new;
  end if;

  -- Otherwise the verification fields keep their values (only the two functions below record a result).
  new.verification_status := old.verification_status;
  new.verification_source := old.verification_source;
  new.verified_at := old.verified_at;
  new.verified_by := old.verified_by;
  new.verification_notes := old.verification_notes;
  return new;
end;
$$;

-- ── 4. Manual result (staff) ────────────────────────────────────────────────
create or replace function public.verify_pnr(
  p_pnr_id uuid,
  p_status public.pnr_verification_status,
  p_notes  text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p     record;
  notes text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  select id, organization_id, booking_id, record_locator into p
  from public.pnr_records where id = p_pnr_id;
  if p.id is null or not private.has_role(p.organization_id, 'admin', 'ticketing_agent') then
    raise exception 'You cannot verify this PNR.' using errcode = '42501';
  end if;
  if p_status is null or p_status::text not in ('Verified', 'Not found', 'Failed') then
    raise exception 'Choose Verified, Not found or Failed.' using errcode = 'P0001';
  end if;
  if p_status::text in ('Not found', 'Failed') and char_length(coalesce(notes, '')) < 3 then
    raise exception 'Say why the PNR was not verified.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(notes, '')) > 500 then
    raise exception 'Notes can be at most 500 characters.' using errcode = 'P0001';
  end if;

  perform set_config('crm.verifying_pnr', 'on', true);
  update public.pnr_records
     set verification_status = p_status,
         verification_source = 'Manual supplier check',
         verified_at = now(),
         verified_by = auth.uid(),
         verification_notes = notes
   where id = p.id;
  perform set_config('crm.verifying_pnr', 'off', true);

  insert into public.booking_events (organization_id, booking_id, body, created_by)
  values (p.organization_id, p.booking_id,
          left(format('PNR %s %s (manual supplier check)', p.record_locator, lower(p_status::text)) || coalesce(' — ' || notes, ''), 300),
          auth.uid());
end;
$$;

-- ── 5. API result (server supplier connection only) ─────────────────────────
create or replace function public.record_pnr_api_verification(
  p_pnr_id       uuid,
  p_status       public.pnr_verification_status,
  p_source       public.pnr_verification_source,
  p_notes        text,
  p_requested_by uuid
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p     record;
  notes text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  if p_source is null or p_source::text = 'Manual supplier check' then
    raise exception 'An API result needs an API source.' using errcode = 'P0001';
  end if;
  select id, organization_id, booking_id, record_locator into p
  from public.pnr_records where id = p_pnr_id;
  if p.id is null then
    raise exception 'PNR not found.' using errcode = 'P0002';
  end if;
  -- The person who asked for the check must be an active admin or ticketing agent of this agency.
  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = p.organization_id and m.user_id = p_requested_by
      and m.status = 'active' and m.role in ('admin', 'ticketing_agent')
  ) then
    raise exception 'You cannot verify this PNR.' using errcode = '42501';
  end if;
  if p_status is null or p_status::text not in ('Verified', 'Not found', 'Failed') then
    raise exception 'Choose Verified, Not found or Failed.' using errcode = 'P0001';
  end if;
  if p_status::text in ('Not found', 'Failed') and char_length(coalesce(notes, '')) < 3 then
    raise exception 'Say why the PNR was not verified.' using errcode = 'P0001';
  end if;

  perform set_config('crm.verifying_pnr', 'on', true);
  update public.pnr_records
     set verification_status = p_status,
         verification_source = p_source,
         verified_at = now(),
         verified_by = p_requested_by,
         verification_notes = left(notes, 500)
   where id = p.id;
  perform set_config('crm.verifying_pnr', 'off', true);

  insert into public.booking_events (organization_id, booking_id, body, created_by)
  values (p.organization_id, p.booking_id,
          left(format('PNR %s %s (%s)', p.record_locator, lower(p_status::text), p_source::text) || coalesce(' — ' || notes, ''), 300),
          p_requested_by);
end;
$$;

revoke execute on function public.record_pnr_api_verification(uuid, public.pnr_verification_status, public.pnr_verification_source, text, uuid) from public, anon, authenticated;
revoke execute on function private.guard_pnr_verification() from public, anon, authenticated;
