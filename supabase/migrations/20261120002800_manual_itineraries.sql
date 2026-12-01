-- ════════════════════════════════════════════════════════════════════════════
-- FLYVERA CRM · Migration 28 · Manual itineraries
-- ════════════════════════════════════════════════════════════════════════════
-- A stand-alone itinerary generator: an admin or ticketing agent types a passenger's flights by hand and
-- produces a Flyvera-branded itinerary PDF. Nothing here is a booking, quotation, invoice, ticket or
-- Duffel test order, and nothing links to those tables.
--
--   • manual_itineraries: one row per itinerary, readable code IT-5001, IT-5002…
--   • Segments are stored as a JSON array, checked by the database: only the known fields, the required
--     ones present (airline, flight number, from, to, departure date), dates and times well formed.
--     There is no field for a ticket number, and none can be added inside a segment.
--   • Status is Proposed (the default) or Confirmed. Confirmed needs the airline booking reference the
--     agent was given by the airline; nothing is ever filled in for them.
--   • Admins and ticketing agents read, create and edit (Row Level Security). No one deletes.
--   • Who created and last changed a row is stamped by the database. Every change is in the audit log.

create table public.manual_itineraries (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  code               text not null,
  status             text not null default 'Proposed' check (status in ('Proposed', 'Confirmed')),
  journey_type       text not null check (journey_type in ('One-way', 'Round-trip', 'Multi-city')),
  passenger_name     text not null check (char_length(btrim(passenger_name)) between 1 and 120),
  passenger_email    text check (char_length(passenger_email) <= 254 and passenger_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  passenger_phone    text check (char_length(passenger_phone) <= 40 and passenger_phone ~ '^[0-9+()\s./-]+$'),
  airline_reference  text check (airline_reference ~ '^[A-Z0-9]{5,8}$'),
  segments           jsonb not null,
  notes              text check (char_length(notes) <= 2000),
  created_by         uuid references public.profiles (id) on delete set null,
  updated_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (organization_id, code),
  unique (id, organization_id),
  constraint manual_itineraries_confirmed_needs_reference
    check (status <> 'Confirmed' or airline_reference is not null),
  constraint manual_itineraries_round_trip_segments
    check (journey_type = 'One-way' or jsonb_array_length(segments) >= 2)
);
create index manual_itineraries_org_idx on public.manual_itineraries (organization_id, created_at desc);

comment on table public.manual_itineraries is
  'Itineraries typed in by hand by admins and ticketing agents (Itinerary Generator). Not bookings, quotations, invoices, tickets or supplier test orders, and never linked to them. Proposed until the agent records the airline booking reference and marks it Confirmed.';

-- ── Segments: only the known fields, well formed ────────────────────────────
create or replace function private.itinerary_segments_valid(segs jsonb)
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  s jsonb;
  allowed constant text[] := array['airline', 'flightNumber', 'from', 'to', 'departDate', 'departTime', 'arriveDate', 'arriveTime', 'stops', 'baggage'];
  req text;
  k text;
begin
  if segs is null or jsonb_typeof(segs) <> 'array' or jsonb_array_length(segs) not between 1 and 16 then
    return false;
  end if;
  for s in select value from jsonb_array_elements(segs) loop
    if jsonb_typeof(s) <> 'object' then return false; end if;
    for k in select jsonb_object_keys(s) loop
      if not k = any (allowed) then return false; end if;
    end loop;
    foreach req in array array['airline', 'flightNumber', 'from', 'to', 'departDate'] loop
      if jsonb_typeof(s -> req) is distinct from 'string' or btrim(s ->> req) = '' then return false; end if;
    end loop;
    if char_length(s ->> 'airline') > 80 or char_length(s ->> 'from') > 80 or char_length(s ->> 'to') > 80
       or (s ->> 'flightNumber') !~ '^[A-Z0-9]{2,3} ?[0-9]{1,4}[A-Z]?$' then
      return false;
    end if;
    if (s ->> 'departDate') !~ '^\d{4}-\d{2}-\d{2}$'
       or (s ? 'arriveDate' and jsonb_typeof(s -> 'arriveDate') <> 'null' and coalesce(s ->> 'arriveDate', '') !~ '^\d{4}-\d{2}-\d{2}$')
       or (s ? 'departTime' and jsonb_typeof(s -> 'departTime') <> 'null' and coalesce(s ->> 'departTime', '') !~ '^([01]\d|2[0-3]):[0-5]\d$')
       or (s ? 'arriveTime' and jsonb_typeof(s -> 'arriveTime') <> 'null' and coalesce(s ->> 'arriveTime', '') !~ '^([01]\d|2[0-3]):[0-5]\d$') then
      return false;
    end if;
    if s ? 'stops' and jsonb_typeof(s -> 'stops') <> 'null'
       and (jsonb_typeof(s -> 'stops') <> 'number' or (s ->> 'stops') !~ '^[0-5]$') then
      return false;
    end if;
    if s ? 'baggage' and jsonb_typeof(s -> 'baggage') <> 'null'
       and (jsonb_typeof(s -> 'baggage') <> 'string' or char_length(s ->> 'baggage') > 200) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

alter table public.manual_itineraries
  add constraint manual_itineraries_segments_valid check (private.itinerary_segments_valid(segments));

-- ── Readable code, who changed it, and fields that never change ─────────────
create trigger manual_itineraries_code before insert on public.manual_itineraries
  for each row execute function private.assign_code('itinerary', 'IT-', '5001');

create or replace function private.manual_itinerary_stamp()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.updated_by := new.created_by;
  else
    new.organization_id := old.organization_id;
    new.code := old.code;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  end if;
  return new;
end;
$$;

-- Runs before the code trigger on insert (trigger names fire in alphabetical order).
create trigger manual_itineraries_a_stamp before insert or update on public.manual_itineraries
  for each row execute function private.manual_itinerary_stamp();
create trigger manual_itineraries_updated_at before update on public.manual_itineraries
  for each row execute function private.set_updated_at();
create trigger manual_itineraries_audit after insert or update or delete on public.manual_itineraries
  for each row execute function private.audit_change();

-- ── Who may do what ─────────────────────────────────────────────────────────
alter table public.manual_itineraries enable row level security;
create policy "manual itineraries: admin & ticketing read" on public.manual_itineraries
  for select to authenticated using (private.has_role(organization_id, 'admin', 'ticketing_agent'));
create policy "manual itineraries: admin & ticketing create" on public.manual_itineraries
  for insert to authenticated with check (private.has_role(organization_id, 'admin', 'ticketing_agent'));
create policy "manual itineraries: admin & ticketing edit" on public.manual_itineraries
  for update to authenticated
  using (private.has_role(organization_id, 'admin', 'ticketing_agent'))
  with check (private.has_role(organization_id, 'admin', 'ticketing_agent'));
revoke delete, truncate on public.manual_itineraries from authenticated, anon;

-- The segment check runs as the person saving; the stamp runs only as a trigger.
revoke execute on function private.itinerary_segments_valid(jsonb) from public, anon;
grant execute on function private.itinerary_segments_valid(jsonb) to authenticated, service_role;
revoke execute on function private.manual_itinerary_stamp() from public, anon, authenticated;
