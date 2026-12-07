-- Ported from AUREN's supabase/migrations/20261124234000_attempt_limits.sql.
--
-- How many times a person tried something lately (lib/attempt-limits.ts). The app asks before
-- it calls an AI provider: every request leaves from the same servers, so the limits of a
-- provider by address would be shared by everyone.
--
-- The key is a keyed hash that the app computes: no account and no address is stored. The
-- schema private comes from 20261207205050_app_ai.sql, with usage for the server only.

create table private.attempts (
  key text primary key check (char_length(key) between 1 and 128),
  attempts integer not null,
  window_started_at timestamptz not null default now()
);

create index attempts_window_started_at_idx on private.attempts (window_started_at);

-- No policy: only the server, which is not subject to them, has any grant.
alter table private.attempts enable row level security;

revoke all on table private.attempts from public, anon, authenticated, service_role;
grant usage on schema private to service_role;
grant select, insert, update, delete on table private.attempts to service_role;

-- Counts one attempt and says whether it is within the limit. One statement, so simultaneous
-- requests cannot count the same attempt twice. Insisting does not move the window: it ends
-- when it would have ended.
create function public.take_attempt(
  attempt_key text,
  max_attempts integer,
  window_seconds integer
)
returns boolean
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  window_length constant interval := pg_catalog.make_interval(secs => window_seconds);
  allowed boolean;
begin
  if attempt_key is null
    or coalesce(max_attempts, 0) not between 1 and 10000
    or coalesce(window_seconds, 0) not between 1 and 86400
  then
    raise exception 'take_attempt: the limit or the window makes no sense'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into private.attempts as stored (key, attempts)
  values (attempt_key, 1)
  on conflict (key) do update
  set
    attempts = case
      when stored.window_started_at <= pg_catalog.now() - window_length then 1
      -- It stops counting past the limit: the number never overflows.
      else least(stored.attempts + 1, max_attempts + 1)
    end,
    window_started_at = case
      when stored.window_started_at <= pg_catalog.now() - window_length then pg_catalog.now()
      else stored.window_started_at
    end
  returning stored.attempts <= max_attempts into allowed;

  -- Cleans up as it goes, once in a while: no window is longer than a day.
  if pg_catalog.random() < 0.01 then
    -- Rows that another call holds are left for later: waiting could deadlock.
    delete from private.attempts
    where key in (
      select old.key
      from private.attempts as old
      where old.window_started_at < pg_catalog.now() - interval '1 day'
      limit 1000
      for update skip locked
    );
  end if;

  return allowed;
end;
$$;

revoke all on function public.take_attempt(text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.take_attempt(text, integer, integer) to service_role;
