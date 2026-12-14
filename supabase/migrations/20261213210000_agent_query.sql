-- What the agent may read with its own SQL (lib/agent/tools/query-tools.ts, query_database):
-- the schema `agent` holds one view per kind of record of the person, with the columns that
-- answer questions and nothing internal, and public.agent_query runs one SELECT over them.
--
-- The SQL comes from the model, so:
-- 1. Only the server calls agent_query (service_role), never a browser: every SQL that reaches
--    it went through lib/agent/tools/sql-guard.ts, which parses it with the Postgres parser and
--    only lets through one SELECT over these views, with an allowlist of functions, operators
--    and types. That is what keeps it from calling set_config() to change who it runs as.
-- 2. Here, as `authenticated` with the claims of the person the server names, agent_query
--    copies the views of that person (their policies apply, and the views name the person
--    besides) to temporary tables. The query runs over those copies as agent_sandbox, a role
--    that reads nothing else, inside a SECURITY DEFINER function, where Postgres does not let
--    it change role; the transaction is read-only by then, so nothing it calls can write. Even
--    a query that got past the check of the server only sees the records of that person.
--
-- Days are the days of Argentina, as the app writes them: nothing here goes through UTC.

create schema agent;
revoke all on schema agent from public;
grant usage on schema agent to authenticated;

comment on schema agent is
  'Read-only views of the signed-in person''s records, for the SQL of the agent (public.agent_query).';

-- Movements. amount is in the base currency of the person; original_amount in currency, as paid.
-- type: income, expense, or credit (the payment of a card installment, also spending).
create view agent.movements with (security_invoker = true) as
select
  movements.id,
  movements.date,
  movements.period_key as month,
  movements.type::text as type,
  movements.category::text as category,
  movements.description,
  movements.amount,
  movements.currency,
  movements.original_amount,
  movements.exchange_rate
from public.transactions as movements
where movements.user_id = (select auth.uid());

-- Investments. While active (started, not liquidated), their amount is not liquid money.
create view agent.investments with (security_invoker = true) as
select
  investments.id,
  investments.investment_type::text as type,
  investments.description,
  investments.amount,
  investments.currency,
  investments.original_amount,
  investments.start_date,
  investments.maturity_date,
  investments.annual_rate,
  investments.estimated_return,
  investments.is_liquidated,
  investments.liquidation_date,
  investments.actual_return
from public.investments as investments
where investments.user_id = (select auth.uid());

-- Savings goals that were not deleted. current_amount is what they hold today, in currency:
-- there is no history of deposits.
create view agent.savings_goals with (security_invoker = true) as
select
  goals.id,
  goals.name::text as name,
  goals.category::text as category,
  goals.target_amount,
  coalesce(goals.current_amount, 0) as current_amount,
  goals.currency,
  goals.deadline,
  (goals.created_at at time zone 'America/Argentina/Buenos_Aires')::date as created_on
from public.expense_plans as goals
where goals.user_id = (select auth.uid())
  and goals.deleted_at is null;

create view agent.cards with (security_invoker = true) as
select cards.id, cards.name::text as name, cards.network::text as network
from public.cards as cards
where cards.user_id = (select auth.uid());

-- Card purchases in installments. total_amount and monthly_amount in the base currency.
create view agent.card_purchases with (security_invoker = true) as
select
  purchases.id,
  purchases.card_id,
  purchases.description,
  purchases.category::text as category,
  purchases.total_amount,
  purchases.monthly_amount,
  purchases.installments,
  purchases.start_date,
  purchases.currency,
  purchases.original_amount
from public.credit_purchases as purchases
where purchases.user_id = (select auth.uid());

-- Each installment of a card purchase. Paying one writes a movement of type credit.
create view agent.card_installments with (security_invoker = true) as
select
  installments.id,
  installments.credit_purchase_id as purchase_id,
  installments.installment_number as number,
  installments.due_date,
  installments.amount,
  installments.currency,
  installments.original_amount,
  installments.paid,
  installments.paid_date
from public.credit_installments as installments
join public.credit_purchases as purchases on purchases.id = installments.credit_purchase_id
where purchases.user_id = (select auth.uid());

-- Loans. loan_type: given (the person lent), received (the person borrowed) or payment_plan.
create view agent.loans with (security_invoker = true) as
select
  loans.id,
  loans.loan_type::text as loan_type,
  loans.counterparty_name::text as counterparty,
  loans.description,
  loans.principal_amount,
  loans.interest_rate,
  loans.total_amount,
  loans.installments_count,
  loans.status::text as status,
  loans.start_date,
  loans.due_date,
  loans.currency,
  loans.original_amount
from public.loans as loans
where loans.user_id = (select auth.uid());

create view agent.loan_payments with (security_invoker = true) as
select
  payments.id,
  payments.loan_id,
  payments.payment_number as number,
  payments.due_date,
  payments.amount,
  payments.currency,
  payments.original_amount,
  payments.paid,
  payments.paid_date
from public.loan_payments as payments
join public.loans as loans on loans.id = payments.loan_id
where loans.user_id = (select auth.uid());

-- Fixed services (rent, electricity...). mode and due_day as the app keeps them.
create view agent.services with (security_invoker = true) as
select
  services.id,
  services.name::text as name,
  services.amount,
  services.currency,
  services.original_amount,
  services.due_day,
  services.mode::text as mode,
  services.is_active,
  services.notes
from public.services as services
where services.user_id = (select auth.uid());

-- Scanned receipts and their products.
create view agent.tickets with (security_invoker = true) as
select tickets.id, tickets.store_name, tickets.total_amount, tickets.ticket_date, tickets.notes
from public.tickets as tickets
where tickets.user_id = (select auth.uid());

create view agent.ticket_items with (security_invoker = true) as
select
  items.id,
  items.ticket_id,
  items.product_name,
  items.quantity,
  items.unit_price,
  items.total_price,
  items.category
from public.ticket_items as items
join public.tickets as tickets on tickets.id = items.ticket_id
where tickets.user_id = (select auth.uid());

-- Rates of other currencies, the same for everybody: pesos for one unit, by day and type.
create view agent.exchange_rates with (security_invoker = true) as
select rates.rate_date, rates.currency, rates.rate_type, rates.ars_per_unit
from public.exchange_rates as rates;

revoke all on all tables in schema agent from public, anon, authenticated, service_role;
grant select on all tables in schema agent to authenticated;

-- The role that runs the SQL of the agent. It logs in nowhere, belongs to no role and holds no
-- privilege: the query reads only the copies that agent_query grants it. Roles belong to the
-- whole cluster, so a reset of the database finds it already there.
do $$
begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'agent_sandbox') then
    create role agent_sandbox nologin noinherit;
  end if;
end;
$$;
do $$
begin
  if exists (
    select from pg_catalog.pg_roles
     where rolname = 'agent_sandbox'
       and (rolcanlogin or rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)
  ) or exists (select from pg_catalog.pg_auth_members where member = 'agent_sandbox'::regrole) then
    raise exception 'agent_sandbox must log in nowhere, hold no attribute and belong to no role';
  end if;
end;
$$;

-- Runs one SELECT of the agent over the copies of agent_query, as agent_sandbox. Postgres does
-- not let a SECURITY DEFINER function change the role or the session, not even for a moment,
-- so the query cannot become anybody else. At most `max_rows` + 1 rows come back.
create function agent.sandboxed(query text, max_rows integer)
returns jsonb
language plpgsql
stable
security definer
-- The copies are in pg_temp; nothing else is readable.
set search_path = pg_catalog, pg_temp
set timezone to 'America/Argentina/Buenos_Aires'
-- The guard parsed the SQL with backslashes as plain characters: so does the database.
set standard_conforming_strings to on
as $$
declare
  answer jsonb;
begin
  -- The line breaks keep a trailing -- comment of the query from hiding the rest.
  execute pg_catalog.format(
    'select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(found)), ''[]''::jsonb) from (select * from (%s%s%s) as asked limit %s) as found',
    E'\n', query, E'\n', max_rows + 1
  )
  into answer;
  return answer;
end;
$$;

-- agent_sandbox owns it, so it runs as agent_sandbox. Owning a function takes the right to
-- create in its schema, which agent_sandbox keeps only for this. Who may call it is set while
-- the role of the migration still acts as agent_sandbox: afterwards it cannot. A later
-- migration that replaces the function repeats these steps.
-- The role that runs this migration is named: GRANT ... TO CURRENT_USER took the local server
-- of Supabase down.
do $$
begin
  execute pg_catalog.format('grant agent_sandbox to %I', current_user);
  grant create on schema agent to agent_sandbox;
  alter function agent.sandboxed(text, integer) owner to agent_sandbox;
  revoke create on schema agent from agent_sandbox;
  revoke all on function agent.sandboxed(text, integer) from public, anon, authenticated, service_role;
  grant execute on function agent.sandboxed(text, integer) to authenticated;
  execute pg_catalog.format('revoke agent_sandbox from %I', current_user);
end;
$$;

-- One SELECT of the agent over the views above, for `person`, as rows of JSON. At most
-- `max_rows` + 1 rows come back, so the caller can tell that some did not fit.
create function public.agent_query(person uuid, query text, max_rows integer default 200)
returns jsonb
language plpgsql
-- It writes the copies, which are dropped at the end of the transaction.
volatile
security invoker
set search_path = pg_catalog
-- The days of the copies are read in the calendar of Argentina, as the app does.
set timezone to 'America/Argentina/Buenos_Aires'
as $$
declare
  claims text;
  view_name name;
  answer jsonb;
  finished boolean := false;
  changed boolean := false;
begin
  if person is null then
    raise exception 'agent_query needs a person' using errcode = '22023';
  end if;
  if max_rows is null or max_rows < 1 or max_rows > 500 then
    raise exception 'max_rows goes from 1 to 500' using errcode = '22023';
  end if;

  -- As the person, for the rest of this transaction: their policies, their auth.uid().
  claims := pg_catalog.json_build_object('sub', person, 'role', 'authenticated')::text;
  perform pg_catalog.set_config('request.jwt.claims', claims, true);
  perform pg_catalog.set_config('request.jwt.claim.sub', person::text, true);
  perform pg_catalog.set_config('role', 'authenticated', true);

  -- A copy of each view of the person, under the same name, that agent_sandbox may read.
  for view_name in
    select c.relname from pg_catalog.pg_class c
     where c.relnamespace = 'agent'::regnamespace and c.relkind = 'v'
  loop
    execute pg_catalog.format('create temporary table %I on commit drop as select * from agent.%I', view_name, view_name);
    execute pg_catalog.format('grant select on pg_temp.%I to agent_sandbox', view_name);
  end loop;

  -- From here on nothing can write, whatever the query calls: Postgres refuses to turn a
  -- transaction back to read-write once it has run a query.
  perform pg_catalog.set_config('transaction_read_only', 'on', true);

  -- The query runs in a block that is always undone once its answer is kept: every setting it
  -- changed, even for the whole session, goes back, and what it queued to notify is dropped.
  -- Otherwise a setting of the session would stay on the connection, which PostgREST hands to
  -- the next request, and that request would run as somebody else.
  begin
    answer := agent.sandboxed(query, max_rows);
    changed := current_user <> 'authenticated'
      or auth.uid() is distinct from person
      or pg_catalog.current_setting('request.jwt.claims', true) is distinct from claims;
    finished := true;
    raise exception 'agent_query: undo what the query changed';
  exception when others then
    if not finished then
      raise;
    end if;
  end;

  -- Advisory locks of the session do not go back with the block.
  perform pg_catalog.pg_advisory_unlock_all();

  if changed then
    raise exception 'agent_query: the query changed who runs it' using errcode = '42501';
  end if;

  return answer;
end;
$$;

revoke all on function public.agent_query(uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.agent_query(uuid, text, integer) to service_role;
