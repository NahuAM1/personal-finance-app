-- When each person completed the onboarding (S4). Null, or no row in user_settings: not yet.
--
-- Written by the server only (app/api/onboarding/complete), after it has checked that a plan
-- without the app's AI has an own AI with a valid key; once set, the first date stays.
-- A person reads it on their own row through the table's SELECT grant to authenticated and the
-- policy "own settings select" (20261207195829_baseline.sql); anon reads nothing.
--
-- Nullable and without a default: adding it rewrites no row.
alter table public.user_settings
  add column onboarding_completed_at timestamptz;

comment on column public.user_settings.onboarding_completed_at is
  'When the person completed the onboarding. Null: pending. Written only by the server.';

-- The column grants of user_settings let authenticated insert user_id and ars_rate_type and
-- update ars_rate_type and updated_at, never a new column. Said here as well: no API role may
-- write the date of the onboarding, which is what lets the server trust it.
revoke insert (onboarding_completed_at), update (onboarding_completed_at)
  on table public.user_settings from public, anon, authenticated;
