-- The conversation of the agent: its messages, what it learned of each person, and one turn
-- at a time per person. Ported from AUREN's 20261125000000_conversation_data.sql (messages),
-- 20261124230000_onboarding_data.sql (user_facts) and 20261125002000_chat_turns.sql (the
-- turns), without what only AUREN has: entries, goals, daily summaries and weekly reviews.
--
-- Unlike AUREN, an answer keeps what its tools wrote (`changes`), so that "Deshacer" reads it
-- from here and never from the browser, and when it was undone (`undone_at`), so that it is
-- undone once. The id of what a person says is made by the server, and it is also the use id
-- of `claim_app_ai`: the browser cannot send the same one again.
--
-- On every table: revoke first so the result does not depend on the project's default
-- grants; grants decide which columns a role can touch, policies decide which rows. Deleting
-- the auth user deletes everything. Every function runs as its caller.
--
-- Apply it in one transaction: changing a table waits for whoever reads it, and whoever comes
-- after waits for the change. It fails instead, and can be applied again.
set local lock_timeout = '3s';

-- The schema comes from 20261207205050_app_ai.sql, with usage for the server only.
create schema if not exists private;
grant usage on schema private to service_role;

-- Messages -----------------------------------------------------------------

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The order of the conversation: several messages can share `created_at`.
  position bigint generated always as identity,
  role text not null check (role in ('user', 'assistant')),
  -- What the provider returned. The size is that of its text, in bytes.
  parts jsonb not null
    check (jsonb_typeof(parts) = 'array' and octet_length(parts::text) <= 65536),
  status text not null check (status in ('complete', 'interrupted', 'failed')),
  -- What the tools of an answer created or changed, with what undoes it
  -- (lib/agent/tools/finance-ports.ts). At most the calls of one turn.
  changes jsonb not null default '[]'::jsonb
    check (
      jsonb_typeof(changes) = 'array'
      and jsonb_array_length(changes) <= 100
      and octet_length(changes::text) <= 524288
    ),
  -- Set by the trigger below, once.
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  -- Also the index of the foreign key and of the policies.
  unique (user_id, position),
  -- What a person says writes nothing, and has nothing to undo.
  constraint messages_role_changes_check
    check (role = 'assistant' or (changes = '[]'::jsonb and undone_at is null))
);

alter table public.messages enable row level security;

revoke all on table public.messages from public, anon, authenticated, service_role;
revoke all on sequence public.messages_position_seq from public, anon, authenticated, service_role;
grant select, delete on table public.messages to authenticated;
-- "Deshacer" marks the answer through the person's own client: only when.
grant update (undone_at) on table public.messages to authenticated;
grant select, insert, delete on table public.messages to service_role;
grant update (parts, status, changes) on table public.messages to service_role;

create policy "Users read their own messages"
  on public.messages for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users mark their own messages as undone"
  on public.messages for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own messages"
  on public.messages for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- A complete message does not change, and an undo is not taken back: a second "Deshacer"
-- would take a deposit out of a goal again. The database says when it was undone.
create function private.guard_message_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.status = 'complete' and (
    new.parts is distinct from old.parts
    or new.status is distinct from old.status
    or new.changes is distinct from old.changes
  ) then
    raise exception 'messages: a complete message does not change'
      using errcode = 'check_violation';
  end if;

  if old.undone_at is not null and new.undone_at is distinct from old.undone_at then
    raise exception 'messages: an undo is not taken back'
      using errcode = 'check_violation';
  end if;

  if old.undone_at is null and new.undone_at is not null then
    new.undone_at := pg_catalog.now();
  end if;

  return new;
end;
$$;

revoke all on function private.guard_message_change()
  from public, anon, authenticated, service_role;

create trigger messages_guard_change
  before update on public.messages
  for each row
  execute function private.guard_message_change();

-- Facts --------------------------------------------------------------------

-- What a person said about themselves that helps in the next conversations: how they get
-- paid, what they spend on, how they like to be answered. The kinds are of this app.
create table public.user_facts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('income', 'spending', 'preference', 'other')),
  content text not null check (char_length(content) between 1 and 200),
  -- Users have no grant on it: what the AI learned cannot be written by hand.
  source text not null default 'onboarding' check (source in ('onboarding', 'conversation')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index user_facts_user_id_idx on public.user_facts (user_id);

alter table public.user_facts enable row level security;

revoke all on table public.user_facts from public, anon, authenticated, service_role;
grant select, delete on table public.user_facts to authenticated;
grant insert (kind, content) on table public.user_facts to authenticated;
grant update (content) on table public.user_facts to authenticated;
grant select, insert, update, delete on table public.user_facts to service_role;

create policy "Users read their own facts"
  on public.user_facts for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own onboarding facts"
  on public.user_facts for insert
  to authenticated
  with check ((select auth.uid()) = user_id and source = 'onboarding');

create policy "Users update their own facts"
  on public.user_facts for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own facts"
  on public.user_facts for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- AUREN uses its private.set_updated_at(); this project already has an equivalent.
create trigger user_facts_set_updated_at
  before update on public.user_facts
  for each row execute function public.update_updated_at_column();

-- Every fact goes into the request of every turn, so the number is bounded.
-- SECURITY INVOKER is enough: a user counts only rows that they can read, which are
-- the rows of the only person they can write for.
create function private.enforce_user_facts_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- One writer per person at a time, until it commits. Without the lock,
  -- simultaneous requests would each count the rows before seeing the others'.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('user_facts:' || new.user_id::text, 0)
  );

  if (
    select pg_catalog.count(*)
    from public.user_facts
    where user_id = new.user_id and id <> new.id
  ) >= 50 then
    raise exception 'user_facts_limit: a person can have at most 50 facts'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_user_facts_limit()
  from public, anon, authenticated, service_role;

-- Also on a change of owner, or the server could fill up someone else's list.
create trigger user_facts_enforce_limit
  before insert or update of user_id on public.user_facts
  for each row execute function private.enforce_user_facts_limit();

-- Turns --------------------------------------------------------------------

-- One turn of the conversation at a time per person, whichever server runs it. The server
-- that runs a turn holds it for some seconds at a time, and renews it. One that crashes
-- stops renewing, so the next turn starts when that time is over.
create table private.chat_turns (
  -- Also the index of the foreign key.
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- What the turn answers. Two runs of the same message are two turns.
  message_id uuid not null,
  turn_id uuid not null,
  stop_requested boolean not null default false,
  expires_at timestamptz not null
);

-- Without policies: only the server, through the functions below.
alter table private.chat_turns enable row level security;

revoke all on table private.chat_turns from public, anon, authenticated, service_role;
grant select, insert, update, delete on table private.chat_turns to service_role;

create function private.chat_turn_lease(seconds integer)
returns interval
language plpgsql
immutable
security invoker
set search_path = ''
as $$
begin
  if coalesce(seconds, 0) not between 1 and 300 then
    raise exception 'chat_turns: that is not a time to hold a turn for'
      using errcode = 'invalid_parameter_value';
  end if;
  return pg_catalog.make_interval(secs => seconds);
end;
$$;

revoke all on function private.chat_turn_lease(integer)
  from public, anon, authenticated, service_role;
grant execute on function private.chat_turn_lease(integer) to service_role;

-- `started`: this server has the turn. `ending`: another one was told to stop and will
-- let it go soon. `busy`: another one has it.
create function public.begin_chat_turn(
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
    return 'started';
  end if;

  select held.stop_requested into stopping
  from private.chat_turns as held
  where held.user_id = person;
  -- Without a row, it ended in the meantime.
  return case when coalesce(stopping, true) then 'ending' else 'busy' end;
end;
$$;

-- `kept`: for that long again. `stop`: also, and somebody asked to stop it. `lost`:
-- another turn started.
create function public.keep_chat_turn(person uuid, turn uuid, lease_seconds integer)
returns text
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  stopping boolean;
begin
  update private.chat_turns as held
  set expires_at = pg_catalog.now() + private.chat_turn_lease(lease_seconds)
  where held.user_id = person and held.turn_id = turn
  returning held.stop_requested into stopping;

  return case
    when stopping is null then 'lost'
    when stopping then 'stop'
    else 'kept'
  end;
end;
$$;

create function public.end_chat_turn(person uuid, turn uuid)
returns void
language sql
volatile
security invoker
set search_path = ''
as $$
  delete from private.chat_turns as held
  where held.user_id = person and held.turn_id = turn;
$$;

-- Asks whichever server runs it to stop. False: nobody is answering that message.
create function public.stop_chat_turn(person uuid, message uuid)
returns boolean
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  update private.chat_turns as held
  set stop_requested = true
  where held.user_id = person
    and held.message_id = message
    and held.expires_at > pg_catalog.now();
  return found;
end;
$$;

-- The message that is being answered, if there is one.
create function public.running_chat_turn(person uuid)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select held.message_id
  from private.chat_turns as held
  where held.user_id = person and held.expires_at > pg_catalog.now();
$$;

-- Stores what a person says, or what there is of an answer, which changes until it is
-- complete, with what its tools wrote. Nothing comes back when it is refused: the turn is
-- not this one any more, or there is already something else with that id. The row of the
-- turn stays locked until it is stored, so another turn does not start in between.
create function public.save_chat_message(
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

  return query
  insert into public.messages as stored (id, user_id, role, parts, status, changes)
  values (message, person, message_role, message_parts, message_status, message_changes)
  on conflict (id) do update
  set parts = excluded.parts, status = excluded.status, changes = excluded.changes
  where stored.user_id = excluded.user_id
    and stored.role = 'assistant'
    and excluded.role = 'assistant'
    and stored.status <> 'complete'
  returning stored.*;
end;
$$;

revoke all on function public.begin_chat_turn(uuid, uuid, uuid, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.keep_chat_turn(uuid, uuid, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.end_chat_turn(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.stop_chat_turn(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.running_chat_turn(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.save_chat_message(uuid, uuid, uuid, text, jsonb, text, jsonb)
  from public, anon, authenticated, service_role;

grant execute on function public.begin_chat_turn(uuid, uuid, uuid, integer) to service_role;
grant execute on function public.keep_chat_turn(uuid, uuid, integer) to service_role;
grant execute on function public.end_chat_turn(uuid, uuid) to service_role;
grant execute on function public.stop_chat_turn(uuid, uuid) to service_role;
grant execute on function public.running_chat_turn(uuid) to service_role;
grant execute on function public.save_chat_message(uuid, uuid, uuid, text, jsonb, text, jsonb)
  to service_role;
