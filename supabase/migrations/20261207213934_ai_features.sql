-- Every feature of the app with an AI makes the same choice as the chat: the person's own
-- key first, else the app's AI for the plans that include it, within the same caps. Besides
-- the chat, the app's AI is now used by the receipt scan, the dictation of a movement and
-- the shopping recommendations; each use is recorded in ai_usage with its feature.
--
-- Every use counts one against the same daily cap of the person, whatever its kind
-- (assumption A4); each kind reserves its own most, which the server computes. Nothing else
-- changes: the grants, the SECURITY INVOKER of claim_app_ai and its empty search_path stay
-- as 20261207205050_app_ai.sql left them. settle_app_ai does not read the kind.
--
-- Apply it in one transaction: see 20261207205050_app_ai.sql.
set local lock_timeout = '3s';

-- What ai_usage records ----------------------------------------------------

alter table public.ai_usage drop constraint ai_usage_purpose_check;
alter table public.ai_usage add constraint ai_usage_purpose_check
  check (
    purpose in (
      'chat',
      'key_check',
      'eval',
      'receipt_scan',
      'dictation',
      'shopping_recommendations'
    )
  );

-- What may be reserved -----------------------------------------------------

alter table private.app_ai_reservations drop constraint app_ai_reservations_kind_check;
alter table private.app_ai_reservations add constraint app_ai_reservations_kind_check
  check (kind in ('chat', 'receipt_scan', 'dictation', 'shopping_recommendations'));

-- Claims -------------------------------------------------------------------

-- Asks to use the app's AI once. `granted` comes with the token to settle it with.
-- Otherwise there is none, and nothing was counted nor reserved:
-- - `not_allowed`: the plan does not include it, or the account is disabled or gone.
-- - `daily_limit`: the uses of the day of the person are over, of every kind together. Not
--   for an admin. The role decides it, never the caller.
-- - `month_limit`: what it may cost does not fit in the month. It is for everybody.
--
-- `use_id` is of a message of the chat with its text, or of one request of another feature.
-- The same one again is a retry: it counts in the day once up to three attempts, and then
-- each time. Every attempt reserves.
create or replace function public.claim_app_ai(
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
    or coalesce(use_kind, '') not in ('chat', 'receipt_scan', 'dictation', 'shopping_recommendations')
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

  if account_role <> 'admin' and messages_per_day is null then
    raise exception 'claim_app_ai: the messages per day are missing'
      using errcode = 'invalid_parameter_value';
  end if;

  -- One use of a person at a time, of any kind: what follows reads before it writes.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('claim_app_ai ' || person::text, 0)
  );

  -- Cleans up as it goes, once in a while. Not before that lock: another use of the
  -- person, which has it, may be an old one that waits for what is cleaned. Nor after the
  -- month, where everybody waits.
  if pg_catalog.random() < 0.01 then
    perform private.drop_old_app_ai();
  end if;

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

  insert into private.app_ai_messages as tried (user_id, message_id)
  values (person, use_id)
  on conflict (user_id, message_id) do update
  set attempts = tried.attempts + 1, claimed_at = excluded.claimed_at;

  if counts then
    insert into private.app_ai_days as counted (user_id, local_date)
    values (person, today)
    on conflict (user_id, local_date) do update
    set messages = counted.messages + 1;
  end if;

  return query select 'granted', reservation;
end;
$$;

-- Replacing a function keeps its grants; they are said again, as strict as before.
revoke all on function public.claim_app_ai(uuid, uuid, text, integer, bigint, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.claim_app_ai(uuid, uuid, text, integer, bigint, bigint)
  to service_role;
