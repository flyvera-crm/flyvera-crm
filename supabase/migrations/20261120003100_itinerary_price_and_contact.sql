-- ════════════════════════════════════════════════════════════════════════════
-- FLYVERA CRM · Migration 31 · Itinerary Generator: ticket price and contact email
-- ════════════════════════════════════════════════════════════════════════════
-- Two optional additions to manual itineraries (migrations 28 and 30). Nothing is removed or rewritten,
-- nothing is filled in for itineraries already saved, and every one of them stays valid as it is.
--
--   1. contact_email: the email the passenger should contact, printed on the itinerary. The editor offers
--      the agency's address by default and the agent can change it per itinerary.
--        • null  = never set (itineraries saved before this migration): nothing is printed, and the editor
--                  offers the default the next time the itinerary is edited.
--        • ''    = the agent cleared it on purpose: nothing is printed and the editor keeps it empty.
--        • otherwise a well-formed email address (same check as passenger_email).
--   2. ticket_price + price_currency: an optional price, 0 or more with up to two decimals, in USD, CAD or
--      GBP. Both are given or both are left empty.
--
-- The table-level grants from migration 29 (select, insert, update for authenticated) cover the new columns.

alter table public.manual_itineraries
  add column contact_email  text
    constraint manual_itineraries_contact_email_check
    check (contact_email = '' or (char_length(contact_email) <= 254 and contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  add column ticket_price   numeric(12, 2)
    constraint manual_itineraries_ticket_price_check check (ticket_price >= 0),
  add column price_currency text
    constraint manual_itineraries_price_currency_check check (price_currency in ('USD', 'CAD', 'GBP')),
  add constraint manual_itineraries_price_with_currency
    check ((ticket_price is null) = (price_currency is null));

comment on column public.manual_itineraries.contact_email is
  'Contact email printed on the itinerary. null = never set (saved before migration 31); empty = cleared by the agent.';
comment on column public.manual_itineraries.ticket_price is
  'Optional ticket price printed on the itinerary, in price_currency. Not an invoice or payment.';
comment on column public.manual_itineraries.price_currency is
  'USD, CAD or GBP; set exactly when ticket_price is.';
