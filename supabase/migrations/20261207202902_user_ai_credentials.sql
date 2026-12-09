-- The credentials of each person's own AI provider (bring your own key), ported
-- from AUREN's 20261124230000_onboarding_data.sql.
--
-- Revoke first so the result does not depend on the project's default grants;
-- grants decide which columns a role can touch, policies decide which rows.
-- Deleting the auth user deletes the credentials.

-- Written by the server only, after it has validated the key with the provider.
create table public.user_ai_credentials (
  user_id uuid primary key references auth.users (id) on delete cascade,
  provider text not null
    check (provider in ('anthropic', 'openai', 'google', 'deepseek', 'openai_compatible')),
  model text not null check (char_length(model) between 1 and 200),
  base_url text
    check (char_length(base_url) <= 2048 and base_url ~ '^https://[^[:space:]]+$'),
  -- Encrypted by the app. No API role but service_role can read it.
  key_ciphertext text not null check (char_length(key_ciphertext) between 1 and 4096),
  key_last4 text not null check (char_length(key_last4) = 4),
  status text not null check (status in ('valid', 'invalid')),
  validated_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The other providers have a fixed address: a URL there would send the key elsewhere.
  constraint user_ai_credentials_base_url_provider_check
    check ((provider = 'openai_compatible') = (base_url is not null))
);

alter table public.user_ai_credentials enable row level security;

revoke all on table public.user_ai_credentials from public, anon, authenticated, service_role;
-- The exact list of what a browser may see. `key_ciphertext` must never join it.
grant select (provider, model, base_url, key_last4, status, validated_at)
  on table public.user_ai_credentials to authenticated;
grant select, insert, update, delete on table public.user_ai_credentials to service_role;

create policy "Users read their own AI credentials"
  on public.user_ai_credentials for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- AUREN uses its private.set_updated_at(); this project already has an equivalent.
create trigger user_ai_credentials_set_updated_at
  before update on public.user_ai_credentials
  for each row execute function public.update_updated_at_column();
