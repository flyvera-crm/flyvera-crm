-- ════════════════════════════════════════════════════════════════════════════
-- FLYVERA CRM · Migration 30 · Itinerary Generator: Return journeys and cabin class
-- ════════════════════════════════════════════════════════════════════════════
-- Two additions to manual itineraries (migration 28). Nothing is removed or rewritten, and every
-- itinerary already saved stays valid as it is.
--
--   1. Journey type "Return": a single return-direction flight. Like One-way it needs only one flight;
--      Round-trip and Multi-city still need at least two.
--   2. Cabin class on each flight (optional key "cabin"): Economy, Premium Economy, Business Class or
--      First Class, or left out / null when not specified. Nothing is filled in for existing flights.

alter table public.manual_itineraries
  drop constraint manual_itineraries_journey_type_check,
  add constraint manual_itineraries_journey_type_check
    check (journey_type in ('One-way', 'Return', 'Round-trip', 'Multi-city')),
  drop constraint manual_itineraries_round_trip_segments,
  add constraint manual_itineraries_round_trip_segments
    check (journey_type in ('One-way', 'Return') or jsonb_array_length(segments) >= 2);

-- Same checks as migration 28, plus the optional "cabin" key.
create or replace function private.itinerary_segments_valid(segs jsonb)
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  s jsonb;
  allowed constant text[] := array['airline', 'flightNumber', 'from', 'to', 'departDate', 'departTime', 'arriveDate', 'arriveTime', 'stops', 'baggage', 'cabin'];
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
    if s ? 'cabin' and jsonb_typeof(s -> 'cabin') <> 'null'
       and (jsonb_typeof(s -> 'cabin') <> 'string' or (s ->> 'cabin') not in ('Economy', 'Premium Economy', 'Business Class', 'First Class')) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- CREATE OR REPLACE keeps the function's permissions; restated so the intent is clear.
revoke execute on function private.itinerary_segments_valid(jsonb) from public, anon;
grant execute on function private.itinerary_segments_valid(jsonb) to authenticated, service_role;
