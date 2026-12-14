import { describe, expect, it } from "vitest";
import { AGENT_VIEWS, checkAgentSql } from "./sql-guard";

// The first check of the SQL of the agent, before it reaches the database: one SELECT over the
// views of the person, with allowlisted functions, operators and types only.

async function accepted(sql: string): Promise<string> {
  const checked = await checkAgentSql(sql);
  if (!checked.ok) throw new Error(`Refused: ${checked.error.message}`);
  return checked.value;
}

async function refusal(sql: string): Promise<string> {
  const checked = await checkAgentSql(sql);
  if (checked.ok) throw new Error(`Accepted: ${sql}`);
  expect(checked.error.code).toBe("invalid_input");
  return checked.error.message;
}

describe("checkAgentSql accepts", () => {
  it("the average of the monthly difference between income and spending", async () => {
    const sql = `
      with months as (
        select month,
               sum(amount) filter (where type = 'income') as earned,
               sum(amount) filter (where type in ('expense', 'credit')) as spent
          from movements
         where date between date '2025-12-01' and date '2026-11-30'
         group by month
      )
      select round(avg(coalesce(earned, 0) - coalesce(spent, 0)), 2) as average_net, count(*) as months
        from months`;

    expect(await accepted(sql)).toBe(sql.trim());
  });

  it("the liquid balance at a day, with subqueries, case and casts", async () => {
    const sql = `
      select b.total - coalesce(i.invested, 0) - coalesce(g.saved, 0) as liquid
        from (select sum(case when type = 'income' then amount else -amount end) as total
                from movements where date <= '2026-11-13'::date) as b
       cross join (select sum(amount) as invested from investments
                    where start_date <= '2026-11-13'
                      and (not is_liquidated or liquidation_date > '2026-11-13')) as i
       cross join (select sum(current_amount) as saved from savings_goals where created_on <= '2026-11-13') as g`;

    await accepted(sql);
  });

  it("windows, series of months and date functions", async () => {
    await accepted(`
      select gs::date as month_start,
             extract(month from gs) as month_number,
             to_char(gs, 'YYYY-MM') as month,
             lag(gs) over (order by gs) as previous,
             date_trunc('month', date '2026-12-13') as this_month
        from generate_series(date '2026-01-01', date '2026-12-01', interval '1 month') as gs
       left join movements m on m.month = to_char(gs, 'YYYY-MM')
       where m.description ilike '%café%' or m.id is null
       order by gs desc
       limit 12`);
  });

  it("joins of card purchases with their installments and cards", async () => {
    await accepted(`
      select c.name, p.description, count(i.*) filter (where not i.paid) as left_to_pay
        from card_purchases p
        join card_installments i on i.purchase_id = p.id
        left join cards c on c.id = p.card_id
       group by c.name, p.description
      having count(*) > 0`);
  });

  it("the columns of a function in FROM, by its own value or by the names of its alias", async () => {
    await accepted(`select g from generate_series(1, 3) g`);
    await accepted(`select g.n, g.n * 2 as twice from generate_series(1, 3) as g(n)`);
    await accepted(`select u.word, u.position from unnest(array['a', 'b']) with ordinality as u(word, position)`);
    await accepted(`select m.amount from movements m`);
  });

  it("only the statement: without a trailing semicolon, counting accents right", async () => {
    expect(await accepted("select * from movements where description = 'Café con Añá';  ")).toBe(
      "select * from movements where description = 'Café con Añá'",
    );
  });
});

describe("checkAgentSql refuses", () => {
  it("anything that is not one SELECT", async () => {
    await refusal(`insert into movements (amount) values (1)`);
    await refusal(`update movements set amount = 0`);
    await refusal(`delete from movements`);
    await refusal(`drop table movements`);
    await refusal(`select 1; select 2`);
    expect(await refusal(`with gone as (delete from movements returning *) select * from gone`)).toContain("SELECT");
  });

  it("tables and catalogs outside the views of the person", async () => {
    expect(await refusal(`select * from public.transactions`)).toContain("movements");
    await refusal(`select * from transactions`);
    await refusal(`select * from auth.users`);
    await refusal(`select * from pg_roles`);
    await refusal(`select * from pg_catalog.pg_settings`);
    await refusal(`select * from agent.nope`);
    // The query reads copies of the views, which have no schema.
    expect(await refusal(`select count(*) as n from agent.movements`)).toContain("sin esquema");
    await refusal(`table public.cards`);
  });

  it("a common table named like a catalog, which an outer scope would read from pg_catalog", async () => {
    await refusal(`select * from (with pg_settings as (select 1) select * from pg_settings) a, pg_settings`);
  });

  it("functions that change the session, sleep or reach outside", async () => {
    expect(await refusal(`select set_config('role', 'service_role', true)`)).toContain("set_config");
    await refusal(`select current_setting('request.jwt.claims')`);
    await refusal(`select pg_sleep(10)`);
    await refusal(`select * from movements where pg_catalog.set_config('request.jwt.claims', '{}', true) is not null`);
    await refusal(`select * from dblink('host=x', 'select 1') as t(a int)`);
    await refusal(`select lo_import('/etc/passwd')`);
    await refusal(`select * from movements m where m.amount > (select count(*) from pg_stat_activity)`);
    // Padding builds a string of any size in one call.
    await refusal(`select length(lpad('x', 50000000)) as size`);
  });

  it("a function reached as a column of a function in FROM, which Postgres calls with its value", async () => {
    // u.current_setting is current_setting(u) when u has no such column: no FuncCall in the parse.
    expect(await refusal(`select u.current_setting from unnest(array['x']) as u`)).toContain("u.current_setting");
    await refusal(`select g.pg_sleep from generate_series(1,1) as g`);
    await refusal(`select u.ts_stat from unnest(array['select 1']) as u`);
    await refusal(`select g.pg_get_functiondef from generate_series(1,1) as g`);
    await refusal(`select g.pg_advisory_lock from generate_series(1,1) as g`);
    await refusal(`with c as (select 'x'::text as k) select x.current_setting from c, unnest(array[c.k]) as x`);
    await refusal(`select unnest.current_setting from unnest(array['x'])`);
    await refusal(`select x.current_setting from rows from (unnest(array['x'])) as x`);
    await refusal(`select m.amount from movements m, lateral unnest(array['x']) as u(v) where u.current_setting is not null`);
    // The same alias as a view in one scope and a function in another is refused too.
    await refusal(`select (select g.current_setting from unnest(array['x']) as g) from movements g`);
    // (value).function is the same call.
    await refusal(`select ('x'::text).current_setting`);
  });

  it("a function in FROM without an alias, or anything in FROM that is not a function call", async () => {
    // Without an alias, Postgres names cast(... as text) "text" and coalesce(...) "coalesce".
    expect(await refusal(`select text.current_setting as s from cast('app.settings.jwt_secret' as text)`)).toContain("alias");
    await refusal(`select "varchar".current_setting as s from cast('app.settings.jwt_secret' as varchar)`);
    await refusal(`select coalesce.current_setting as s from coalesce('app.settings.jwt_secret'::text)`);
    await refusal(`select "nullif".current_setting as s from nullif('app.settings.jwt_secret'::text, '')`);
    await refusal(`select "greatest".current_setting as s from greatest('app.settings.jwt_secret'::text)`);
    await refusal(`select text.current_setting as s from rows from (cast('app.settings.jwt_secret' as text))`);
    await refusal(`select text.current_setting as s from movements m, lateral cast('app.settings.jwt_secret' as text)`);
    await refusal(`with c as (select text.current_setting as s from cast('x' as text)) select s from c`);
    await refusal(`select q.s from (select text.ts_stat as s from cast('select 1' as text)) as q`);
    // Aliased, they are still not function calls.
    await refusal(`select t.current_setting as s from cast('x' as text) as t`);
    await refusal(`select g from generate_series(1, 3)`);
  });

  it("today from the clock of the database: the days come from <now>, written out", async () => {
    expect(await refusal(`select * from movements where date = current_date`)).toContain("<now>");
    await refusal(`select now() as today`);
    await refusal(`select localtimestamp as today`);
  });

  it("locks, SELECT INTO, casts to system types and schema-qualified operators", async () => {
    await refusal(`select * from movements for update`);
    await refusal(`select * into stolen from movements`);
    await refusal(`select 'pg_roles'::regclass`);
    await refusal(`select 1 operator(pg_catalog.+) 1`);
    await refusal(`select * from movements tablesample system (10)`);
    await refusal(`select * from movements where id operator(public.=) any (select id from movements)`);
    await refusal(`select * from movements order by amount using operator(public.<)`);
    await accepted(`select * from movements where id = any (select id from movements) order by amount desc`);
  });

  it("text that is not SQL, or too long, with the reason", async () => {
    expect(await refusal(`selec amount from movements`)).toContain("syntax");
    await refusal(``);
    await refusal(`select ${"1 + ".repeat(2_000)}1`);
  });
});

describe("AGENT_VIEWS", () => {
  it("names the views of the schema agent that the database creates", () => {
    expect([...AGENT_VIEWS].sort()).toEqual(
      [
        "card_installments",
        "card_purchases",
        "cards",
        "exchange_rates",
        "investments",
        "loan_payments",
        "loans",
        "movements",
        "savings_goals",
        "services",
        "ticket_items",
        "tickets",
      ].sort(),
    );
  });
});
