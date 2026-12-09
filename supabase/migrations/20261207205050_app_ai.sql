-- The app's AI, for the plans that include it: who may use it, how much in a day, and how
-- much it may cost in a month. Ported from AUREN's 20261126003000_auren_ai.sql, with what
-- it needs of 20261124162726_profiles.sql (the private schema),
-- 20261125000000_conversation_data.sql (ai_usage) and 20261125004000_review_jobs.sql
-- (is_active_account).
--
-- Not ported, since they belong to AUREN only: month_spend (it reads the time zone of
-- AUREN's profiles), has_auren_ai and the jobs of its summaries and reviews. AUREN counts
-- the day of each person in the zone of their profile; this app has no such zone, and
-- counts the day of Argentina, where its people live.
--
-- The app pays, so nothing here is counted from what a person can delete, nor from what is
-- written after a call. A use is claimed before its first call to a model and settled
-- after the last one. What it may cost is reserved in between: a server that dies before
-- it settles leaves it counted. Only the server runs these functions.
--
-- Apply it in one transaction, so that the app sees all of it or nothing, and so that the
-- next line holds for all of it: changing a table waits for whoever reads it, and whoever
-- comes after waits for the change. It fails instead, and can be applied again.
set local lock_timeout = '3s';

-- Internal functions and tables live outside the schemas exposed by the Data API.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

-- AI usage -----------------------------------------------------------------

-- Every call that the app made with an AI: the person's own key, or the app's. Append
-- only, for the server too. Revoke first so the result does not depend on the project's
-- default grants; grants decide which columns a role can touch, policies decide which rows.
create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null
    check (provider in ('anthropic', 'openai', 'google', 'deepseek', 'openai_compatible')),
  model text not null check (char_length(model) between 1 and 200),
  -- AUREN's daily_summary and weekly_review are not features of this app.
  purpose text not null check (purpose in ('chat', 'key_check', 'eval')),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cached_input_tokens integer not null default 0 check (cached_input_tokens >= 0),
  -- Millionths of a dollar. Null when the price of the model is not known.
  estimated_cost_micros bigint check (estimated_cost_micros between 0 and 1000000000000),
  -- A code of the app, never the provider's text. Not a list: a call with a new outcome
  -- must not go unrecorded.
  outcome text not null check (outcome ~ '^[a-z_]{1,32}$'),
  -- Who pays for the call. The default is for a server that does not know of another one.
  paid_by text not null default 'person' check (paid_by in ('person', 'app')),
  created_at timestamptz not null default now()
);

create index ai_usage_user_id_created_at_idx on public.ai_usage (user_id, created_at);

alter table public.ai_usage enable row level security;

revoke all on table public.ai_usage from public, anon, authenticated, service_role;
grant select on table public.ai_usage to authenticated;
grant select, insert on table public.ai_usage to service_role;

create policy "Users read their own AI usage"
  on public.ai_usage for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Accounts -----------------------------------------------------------------

-- Whether an account can be used: an admin may have disabled or deleted it.
--
-- SECURITY DEFINER is unavoidable: no API role reads auth.users. An auth.uid() check does
-- not apply, since nobody is signed in: only the server runs it, and it answers nothing
-- but this.
create function private.is_active_account(person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select
    from auth.users
    where users.id = person
      and users.deleted_at is null
      and (users.banned_until is null or users.banned_until <= pg_catalog.now())
  );
$$;

revoke all on function private.is_active_account(uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.is_active_account(uuid) to service_role;

-- The role of an account, as the app reads it (`user.app_metadata.role`): a missing or an
-- unknown one is free. It is the one of now, and not the one of a token, which is as old as
-- its session.
--
-- SECURITY DEFINER for the same reason as above.
create function private.account_role(person uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select users.raw_app_meta_data ->> 'role'
      from auth.users
      where users.id = person
        and users.raw_app_meta_data ->> 'role' in ('premium', 'admin')
    ),
    'free'
  );
$$;

revoke all on function private.account_role(uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.account_role(uuid) to service_role;

-- Whether an account can be used, and it is not deleted until the transaction ends. Who
-- asks while it is being deleted waits here, where it holds up nobody else, and not at a
-- foreign key.
--
-- SECURITY DEFINER for the same reason as above.
create function private.hold_account(person uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform 1 from auth.users where users.id = person for key share;
  return private.is_active_account(person);
end;
$$;

revoke all on function private.hold_account(uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.hold_account(uuid) to service_role;

-- What is counted ----------------------------------------------------------

-- How many messages counted on each date of a person.
create table private.app_ai_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  local_date date not null check (isfinite(local_date)),
  messages integer not null default 1 check (messages >= 0),
  -- Also the index of the foreign key.
  primary key (user_id, local_date)
);

create index app_ai_days_local_date_idx on private.app_ai_days (local_date);

-- How many times each message was granted. Without a foreign key to the messages: their
-- owner can delete one and send it again.
create table private.app_ai_messages (
  user_id uuid not null references auth.users (id) on delete cascade,
  message_id uuid not null,
  attempts integer not null default 1 check (attempts >= 1),
  claimed_at timestamptz not null default now(),
  -- The person is part of it: the ids come from the browser.
  primary key (user_id, message_id)
);

create index app_ai_messages_claimed_at_idx on private.app_ai_messages (claimed_at);

-- What the app spends in each month of UTC, in millionths of a dollar. There is no person
-- in it: it does not go down when an account is deleted.
create table private.app_ai_months (
  month date primary key check (extract(day from month) = 1),
  reserved_micros bigint not null default 0 check (reserved_micros >= 0),
  spent_micros bigint not null default 0 check (spent_micros >= 0)
);

-- What was reserved for a use that is not settled. There is no person in it either: what
-- the use of an account that is gone cost is settled all the same.
create table private.app_ai_reservations (
  token uuid primary key default gen_random_uuid(),
  month date not null,
  kind text not null check (kind in ('chat')),
  micros bigint not null check (micros > 0),
  created_at timestamptz not null default now()
);

-- Nobody has a policy: the server skips them, and the rest has no grant either.
alter table private.app_ai_days enable row level security;
alter table private.app_ai_messages enable row level security;
alter table private.app_ai_months enable row level security;
alter table private.app_ai_reservations enable row level security;

revoke all on table
  private.app_ai_days,
  private.app_ai_messages,
  private.app_ai_months,
  private.app_ai_reservations
  from public, anon, authenticated, service_role;
grant select, insert, update, delete on table
  private.app_ai_days,
  private.app_ai_messages
  to service_role;
-- Nobody deletes a month.
grant select, insert, update on table private.app_ai_months to service_role;
-- FOR UPDATE, to leave what another call holds, needs the grant of a column.
grant select, insert, delete, update (created_at) on table private.app_ai_reservations
  to service_role;

-- What is kept for two months. A message this old that comes again counts as a new one,
-- and nothing this old is settled: the month keeps what was reserved.
create function private.drop_old_app_ai()
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  -- Rows that another call holds are left for later: waiting could deadlock. They are
  -- chosen once, and found where they are: with a join, what the planner believes about a
  -- table could choose them again for each row of it.
  with old as materialized (
    select days.ctid as place
    from private.app_ai_days as days
    where days.local_date < pg_catalog.timezone('UTC', pg_catalog.now())::date - 60
    limit 1000
    for update skip locked
  )
  delete from private.app_ai_days as days
  where days.ctid = any (array(select old.place from old));

  with old as materialized (
    select messages.ctid as place
    from private.app_ai_messages as messages
    where messages.claimed_at < pg_catalog.now() - interval '60 days'
    limit 1000
    for update skip locked
  )
  delete from private.app_ai_messages as messages
  where messages.ctid = any (array(select old.place from old));

  with old as materialized (
    select reservations.ctid as place
    from private.app_ai_reservations as reservations
    where reservations.created_at < pg_catalog.now() - interval '60 days'
    limit 1000
    for update skip locked
  )
  delete from private.app_ai_reservations as reservations
  where reservations.ctid = any (array(select old.place from old));
end;
$$;

revoke all on function private.drop_old_app_ai()
  from public, anon, authenticated, service_role;
grant execute on function private.drop_old_app_ai() to service_role;

-- Claims -------------------------------------------------------------------

-- Asks to use the app's AI once. `granted` comes with the token to settle it with.
-- Otherwise there is none, and nothing was counted nor reserved:
-- - `not_allowed`: the plan does not include it, or the account is disabled or gone.
-- - `daily_limit`: the messages of the day of the person are over. Not for an admin. The
--   role decides it, never the caller.
-- - `month_limit`: what it may cost does not fit in the month. It is for everybody.
--
-- `use_id` is of a message of the chat with its text. The same one again is a retry: it
-- counts in the day once up to three attempts, and then each time. Every attempt reserves.
create function public.claim_app_ai(
  person uuid,
  use_id uuid,
  use_kind text,
  messages_per_day integer,
  month_limit_micros bigint,
  reserve_micros bigint
)
returns table (answer text, token uuid)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- A million dollars, as in `ai_usage`.
  most constant bigint := 1000000000000;
  attempts_that_count_once constant integer := 3;
  -- Where the people of this app live: their day ends at its midnight.
  app_zone constant text := 'America/Argentina/Buenos_Aires';
  this_month constant date :=
    pg_catalog.date_trunc('month', pg_catalog.timezone('UTC', pg_catalog.now()))::date;
  today date;
  account_role text;
  attempt integer;
  counts boolean := false;
  reservation uuid;
begin
  if person is null
    or use_id is null
    or coalesce(use_kind, '') not in ('chat')
    -- Null only matters to whoever has a limit: see below.
    or coalesce(messages_per_day, 1) not between 1 and 10000
    or coalesce(month_limit_micros, 0) not between 1 and most
    or coalesce(reserve_micros, 0) not between 1 and most
  then
    raise exception 'claim_app_ai: the use or its limits make no sense'
      using errcode = 'invalid_parameter_value';
  end if;

  -- First, and the month last: every claim of everybody stops at the month, so nobody
  -- waits for anything else after it.
  if not private.hold_account(person) then
    return query select 'not_allowed', null::uuid;
    return;
  end if;
  account_role := private.account_role(person);
  if account_role not in ('premium', 'admin') then
    return query select 'not_allowed', null::uuid;
    return;
  end if;

  if use_kind = 'chat' then
    if account_role <> 'admin' and messages_per_day is null then
      raise exception 'claim_app_ai: the messages per day are missing'
        using errcode = 'invalid_parameter_value';
    end if;

    -- One message of a person at a time: what follows reads before it writes.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('claim_app_ai ' || person::text, 0)
    );
  end if;

  -- Cleans up as it goes, once in a while. Not before that lock: another message of the
  -- person, which has it, may be an old one that waits for what is cleaned. Nor after the
  -- month, where everybody waits.
  if pg_catalog.random() < 0.01 then
    perform private.drop_old_app_ai();
  end if;

  if use_kind = 'chat' then
    today := pg_catalog.timezone(app_zone, pg_catalog.now())::date;

    select tried.attempts + 1 into attempt
    from private.app_ai_messages as tried
    where tried.user_id = person and tried.message_id = use_id
    for update;
    attempt := coalesce(attempt, 1);
    counts := attempt = 1 or attempt > attempts_that_count_once;

    if counts and account_role <> 'admin' and exists (
      select
      from private.app_ai_days as counted
      where counted.user_id = person
        and counted.local_date = today
        and counted.messages >= messages_per_day
    ) then
      return query select 'daily_limit', null::uuid;
      return;
    end if;
  end if;

  insert into private.app_ai_months as total (month, reserved_micros)
  select this_month, reserve_micros
  where reserve_micros <= month_limit_micros
  on conflict (month) do update
  set reserved_micros = total.reserved_micros + excluded.reserved_micros
  -- Read again with the row locked: another claim may have taken what was left.
  where total.reserved_micros + total.spent_micros + excluded.reserved_micros
    <= month_limit_micros;

  if not found then
    return query select 'month_limit', null::uuid;
    return;
  end if;

  insert into private.app_ai_reservations as reserved (month, kind, micros)
  values (this_month, use_kind, reserve_micros)
  returning reserved.token into reservation;

  if use_kind = 'chat' then
    insert into private.app_ai_messages as tried (user_id, message_id)
    values (person, use_id)
    on conflict (user_id, message_id) do update
    set attempts = tried.attempts + 1, claimed_at = excluded.claimed_at;
  end if;
  if counts then
    insert into private.app_ai_days as counted (user_id, local_date)
    values (person, today)
    on conflict (user_id, local_date) do update
    set messages = counted.messages + 1;
  end if;

  return query select 'granted', reservation;
end;
$$;

revoke all on function public.claim_app_ai(uuid, uuid, text, integer, bigint, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.claim_app_ai(uuid, uuid, text, integer, bigint, bigint)
  to service_role;

-- What a use cost in the end, once: what was reserved for it becomes that. Without a cost,
-- nobody knows it, and the month keeps what was reserved. False: it was settled already,
-- or it is too old.
create function public.settle_app_ai(claim uuid, cost_micros bigint default null)
returns boolean
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  reserved record;
begin
  if cost_micros not between 0 and 1000000000000 then
    raise exception 'settle_app_ai: that is not a cost'
      using errcode = 'invalid_parameter_value';
  end if;

  -- Whoever deletes it is the one who settles it.
  delete from private.app_ai_reservations as pending
  where pending.token = claim
  returning pending.month, pending.micros into reserved;

  if not found then
    return false;
  end if;

  if cost_micros is not null then
    update private.app_ai_months as total
    set
      reserved_micros = total.reserved_micros - reserved.micros,
      spent_micros = total.spent_micros + cost_micros
    where total.month = reserved.month;
  end if;
  return true;
end;
$$;

revoke all on function public.settle_app_ai(uuid, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.settle_app_ai(uuid, bigint) to service_role;
