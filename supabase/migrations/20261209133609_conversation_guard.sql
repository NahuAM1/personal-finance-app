-- What the review of 20261209125817_conversation_data.sql and 20261209125820_month_totals.sql
-- found, fixed on top of them: those were already applied, and `supabase migration down`
-- empties the local database to apply them again.
--
-- "Deshacer" on an answer that its turn is still writing reverted what there was of it, and
-- the turn then added more that nobody could undo. Now an answer is `writing` while its turn
-- may add to it, and it cannot be undone until it ends: with how it ended, or `interrupted`
-- when its turn ends or another one begins without it. Once undone, an answer does not change.
--
-- Besides: `month_totals` only for a person, since the server has nobody's movements to add
-- up; and `user_facts` says when it changed with a function that no API role can call.
set local lock_timeout = '3s';

-- An answer being written ------------------------------------------------------

alter table public.messages drop constraint messages_status_check;
alter table public.messages add constraint messages_status_check
  check (status in ('writing', 'complete', 'interrupted', 'failed'));

-- Only an answer being written changes, and it is not undone until it ends. An undo is not
-- taken back, nor is what it undid changed: a second "Deshacer" would take a deposit out of
-- a goal again. The database says when it was undone.
create or replace function private.guard_message_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.undone_at is not null then
    raise exception 'messages: an undone answer does not change'
      using errcode = 'check_violation';
  end if;

  if old.status <> 'writing' and (
    new.parts is distinct from old.parts
    or new.status is distinct from old.status
    or new.changes is distinct from old.changes
  ) then
    raise exception 'messages: only an answer being written changes'
      using errcode = 'check_violation';
  end if;

  if new.undone_at is not null then
    if old.status = 'writing' or new.status = 'writing' then
      raise exception 'messages: an answer being written is not undone'
        using errcode = 'check_violation';
    end if;
    new.undone_at := pg_catalog.now();
  end if;

  return new;
end;
$$;

-- When a turn ends or another one begins, what it left `writing` will not change any more.
create function private.end_writing(person uuid)
returns void
language sql
volatile
security invoker
set search_path = ''
as $$
  update public.messages as answer
  set status = 'interrupted'
  where answer.user_id = person and answer.status = 'writing';
$$;

revoke all on function private.end_writing(uuid) from public, anon, authenticated, service_role;
grant execute on function private.end_writing(uuid) to service_role;

create or replace function public.begin_chat_turn(
  person uuid,
  message uuid,
  turn uuid,
  lease_seconds integer
)
returns text
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  stopping boolean;
begin
  insert into private.chat_turns as held (user_id, message_id, turn_id, expires_at)
  values (person, message, turn, pg_catalog.now() + private.chat_turn_lease(lease_seconds))
  on conflict (user_id) do update
  set
    message_id = excluded.message_id,
    turn_id = excluded.turn_id,
    stop_requested = false,
    expires_at = excluded.expires_at
  where held.expires_at <= pg_catalog.now();

  if found then
    -- No other turn holds it: the one before died, and will store nothing more.
    perform private.end_writing(person);
    return 'started';
  end if;

  select held.stop_requested into stopping
  from private.chat_turns as held
  where held.user_id = person;
  -- Without a row, it ended in the meantime.
  return case when coalesce(stopping, true) then 'ending' else 'busy' end;
end;
$$;

create or replace function public.end_chat_turn(person uuid, turn uuid)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  delete from private.chat_turns as held
  where held.user_id = person and held.turn_id = turn;
  -- Only if it was still this one: otherwise what is `writing` is of the next.
  if found then
    perform private.end_writing(person);
  end if;
end;
$$;

-- Refused, with nothing back: the turn is not this one any more, or there is already
-- something else with that id that does not change. An answer that was undone says so, and
-- its turn stops writing.
create or replace function public.save_chat_message(
  person uuid,
  turn uuid,
  message uuid,
  message_role text,
  message_parts jsonb,
  message_status text,
  message_changes jsonb
)
returns setof public.messages
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  perform 1
  from private.chat_turns as held
  where held.user_id = person and held.turn_id = turn
  for update;

  if not found then
    return;
  end if;

  if exists (
    select 1
    from public.messages as stored
    where stored.id = message and stored.user_id = person and stored.undone_at is not null
  ) then
    raise exception 'chat_message_undone: that answer was undone'
      using errcode = 'check_violation';
  end if;

  return query
  insert into public.messages as stored (id, user_id, role, parts, status, changes)
  values (message, person, message_role, message_parts, message_status, message_changes)
  on conflict (id) do update
  set parts = excluded.parts, status = excluded.status, changes = excluded.changes
  where stored.user_id = excluded.user_id
    and stored.role = 'assistant'
    and excluded.role = 'assistant'
    and stored.status = 'writing'
  returning stored.*;
end;
$$;

-- `create or replace` keeps the grants of 20261209125817: EXECUTE for service_role only.

-- The totals of a month -----------------------------------------------------------

-- `auth.uid()` is nobody for the server: it would add up nothing, and look like it.
revoke execute on function public.month_totals(date, date, text, text, text) from service_role;

-- Facts ------------------------------------------------------------------------

-- From AUREN's 20261124162726_profiles.sql. public.update_updated_at_column(), of the tables
-- of this app, keeps the search path of its caller and is callable by everybody; those tables
-- are left as they are.
create function private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public, anon, authenticated, service_role;

drop trigger user_facts_set_updated_at on public.user_facts;
create trigger user_facts_set_updated_at
  before update on public.user_facts
  for each row execute function private.set_updated_at();
