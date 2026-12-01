-- ════════════════════════════════════════════════════════════════════════════
-- FLYVERA CRM · Migration 29 · Table permissions for manual itineraries
-- ════════════════════════════════════════════════════════════════════════════
-- Migration 28 created public.manual_itineraries with Row Level Security, but the hosted Supabase projects
-- don't give the API's signed-in role table permissions on new tables automatically (migration 10 granted
-- them only for the tables that existed then). Without this grant, admins and ticketing agents get
-- "permission denied" before Row Level Security is even checked.
--
-- Grants read, create and edit to signed-in users; Row Level Security (migration 28) still limits this to
-- admins and ticketing agents of the same agency. No delete, and nothing for logged-out visitors (anon).

grant select, insert, update on public.manual_itineraries to authenticated;
