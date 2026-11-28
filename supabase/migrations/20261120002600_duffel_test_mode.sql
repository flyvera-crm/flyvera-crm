-- ════════════════════════════════════════════════════════════════════════════
-- FLYVERA CRM · Migration 26 · Duffel flight supplier, TEST MODE ONLY
-- ════════════════════════════════════════════════════════════════════════════
-- Connects Duffel (an NDC flight supplier) in its test environment. Test offers and test orders are
-- Duffel's own sandbox data: they are never real fares, availability, PNRs or tickets, and are kept
-- apart from the CRM's bookings, PNR records and tickets.
--
--   1. supplier_search_requests: one row per supplier search. Agents start a search only through
--      claim_supplier_search(), which checks they may see the saved search and have the right role, and
--      enforces 100 supplier searches per person per day (UTC). The server's supplier connection
--      (service role) records the outcome. Test mode only.
--   2. flight_offers: each offer records whether it is test data (test_mode), and which search request
--      and Duffel offer request it came from. Duffel offers MUST be test mode: a live Duffel offer is
--      refused by the database until live mode is approved in a later migration. App users still can't
--      write offers (migration 24); only the supplier connection can.
--   3. supplier_test_orders: test orders created in Duffel's test environment, written only by the
--      supplier connection after the server has checked the person is an admin or ticketing agent.
--      Test mode only. Nothing links them to bookings, pnr_records or tickets, and no passenger
--      details are stored here. Every change is in the audit log.
--
-- Unchanged: flight searches and who may read them, the manual booking / PNR / ticket workflow, offers'
-- other rules (real provider names only, supplier offer ID present). Production has no flight offers.

-- ── 1. Supplier search requests ─────────────────────────────────────────────
create table public.supplier_search_requests (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  search_id            uuid not null,
  provider             text not null check (provider in ('Duffel')),
  test_mode            boolean not null default true check (test_mode),
  status               text not null default 'Requested' check (status in ('Requested', 'Completed', 'Failed')),
  provider_request_id  text check (char_length(provider_request_id) between 1 and 200),   -- Duffel "orq_…"
  offer_count          integer check (offer_count >= 0),
  error                text check (char_length(error) <= 300),
  requested_by         uuid not null references public.profiles (id) on delete cascade,
  created_at           timestamptz not null default now(),
  completed_at         timestamptz,
  unique (id, organization_id),
  foreign key (search_id, organization_id) references public.flight_searches (id, organization_id) on delete cascade
);
create index supplier_search_requests_person_idx on public.supplier_search_requests (requested_by, created_at desc);
create index supplier_search_requests_search_idx on public.supplier_search_requests (search_id, created_at desc);

comment on table public.supplier_search_requests is
  'One supplier search (Duffel, test mode only). Started by an agent through claim_supplier_search(); the outcome is recorded by the server''s supplier connection (service role).';

alter table public.supplier_search_requests enable row level security;
create policy "supplier searches: read with the flight search" on public.supplier_search_requests
  for select to authenticated using (private.flight_search_visible(search_id));
revoke insert, update, delete on public.supplier_search_requests from authenticated, anon;

-- Starting a search: checks access, role and the daily limit, one person at a time.
create or replace function public.claim_supplier_search(p_search_id uuid, p_provider text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  daily_limit constant integer := 100;
  org    uuid;
  used   integer;
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to search flights.' using errcode = '42501';
  end if;
  if p_provider is distinct from 'Duffel' then
    raise exception 'That flight supplier isn''t connected.' using errcode = 'P0001';
  end if;
  select organization_id into org from public.flight_searches where id = p_search_id;
  if org is null or not private.flight_search_visible(p_search_id) then
    raise exception 'That flight search couldn''t be found.' using errcode = 'P0001';
  end if;
  if not private.has_role(org, 'admin', 'sales_manager', 'sales_agent', 'ticketing_agent') then
    raise exception 'Your role can''t search flight suppliers.' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext('supplier-search:' || auth.uid()::text));
  select count(*) into used
  from public.supplier_search_requests
  where requested_by = auth.uid()
    and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  if used >= daily_limit then
    raise exception 'Daily limit reached: % supplier searches per person per day. Try again tomorrow.', daily_limit
      using errcode = 'P0001';
  end if;

  insert into public.supplier_search_requests (organization_id, search_id, provider, test_mode, requested_by)
  values (org, p_search_id, p_provider, true, auth.uid())
  returning id into new_id;
  return new_id;
end;
$$;

revoke execute on function public.claim_supplier_search(uuid, text) from public, anon;
grant execute on function public.claim_supplier_search(uuid, text) to authenticated;

-- ── 2. Flight offers: test data is marked, Duffel is test only ──────────────
alter table public.flight_offers
  add column test_mode            boolean not null default false,
  add column supplier_request_id  uuid,
  add column provider_request_id  text check (char_length(provider_request_id) between 1 and 200),
  add constraint flight_offers_supplier_request_fkey
    foreign key (supplier_request_id, organization_id)
    references public.supplier_search_requests (id, organization_id) on delete set null (supplier_request_id),
  add constraint flight_offers_duffel_test_only
    check (lower(btrim(provider)) <> 'duffel' or test_mode);

comment on column public.flight_offers.test_mode is
  'True for a supplier''s TEST environment (e.g. Duffel test mode): sandbox data, never a real fare or real availability.';

-- ── 3. Test orders ──────────────────────────────────────────────────────────
create table public.supplier_test_orders (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  search_id          uuid not null,
  offer_id           uuid,
  provider           text not null check (provider in ('Duffel')),
  provider_order_id  text not null check (char_length(provider_order_id) between 1 and 200),   -- Duffel "ord_…"
  order_type         text not null check (order_type in ('hold', 'instant')),
  status             text not null check (status in ('Held', 'Confirmed', 'Cancelled')),
  booking_reference  text check (booking_reference ~ '^[A-Za-z0-9]{1,20}$'),                     -- as Duffel returned it (TEST)
  documents          jsonb not null default '[]'::jsonb check (jsonb_typeof(documents) = 'array'),  -- as Duffel returned them (TEST)
  total_amount       numeric(12, 2) check (total_amount >= 0),
  currency           char(3) check (currency ~ '^[A-Z]{3}$'),
  test_mode          boolean not null default true check (test_mode),
  raw                jsonb,   -- Duffel's response without passenger details
  created_by         uuid not null references public.profiles (id) on delete restrict,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (organization_id, provider, provider_order_id),
  unique (id, organization_id),
  foreign key (search_id, organization_id) references public.flight_searches (id, organization_id) on delete cascade,
  foreign key (offer_id, organization_id) references public.flight_offers (id, organization_id) on delete set null (offer_id)
);
create index supplier_test_orders_search_idx on public.supplier_test_orders (search_id, created_at desc);

comment on table public.supplier_test_orders is
  'Orders created in a supplier''s TEST environment (Duffel test mode). Never real bookings, PNRs or tickets, and never linked to bookings, pnr_records or tickets. Written only by the server''s supplier connection after checking the person is an admin or ticketing agent.';

alter table public.supplier_test_orders enable row level security;
create policy "supplier test orders: read with the flight search" on public.supplier_test_orders
  for select to authenticated using (private.flight_search_visible(search_id));
revoke insert, update, delete on public.supplier_test_orders from authenticated, anon;

create trigger supplier_test_orders_updated_at before update on public.supplier_test_orders
  for each row execute function private.set_updated_at();
create trigger supplier_test_orders_audit after insert or update or delete on public.supplier_test_orders
  for each row execute function private.audit_change();
create trigger supplier_search_requests_audit after insert or update or delete on public.supplier_search_requests
  for each row execute function private.audit_change();
