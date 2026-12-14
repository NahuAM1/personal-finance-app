import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { ToolSession } from '@/lib/ai/agent-tool';
import { APP_TIME_ZONE } from '@/lib/dates/local-time';
import { AGENT_SCHEMA } from '@/lib/agent/tools/agent-schema';
import { createQueryTools } from '@/lib/agent/tools/query-tools';
import { SupabaseAgentSql } from '@/lib/agent/tools/supabase-agent-sql';
import { SupabaseFinance } from '@/lib/agent/tools/supabase-finance';
import { connectLocalDb } from '@/lib/testing/local-db';
import { createAdminClient, createAnonClient, createTestUser, deleteTestUser } from '@/lib/testing/supabase-local';
import type { TestUser } from '@/lib/testing/supabase-local';
import type { LocalStack } from '@/scripts/local-supabase';

// public.agent_query against the local stack. Only the server calls it, for the person it
// names: the SQL of the agent reads the views of that person, never anybody else's records,
// and never writes. The server checks the SQL first (lib/agent/tools/sql-guard.ts); these
// queries skip that check on purpose, to prove what the database refuses by itself.

let stack: LocalStack;
let alice: TestUser;
let bob: TestUser;

function movement(user: TestUser, type: string, amount: number, date: string) {
  return {
    user_id: user.id,
    type,
    amount,
    original_amount: amount,
    currency: 'ARS',
    base_currency: 'ARS',
    exchange_rate: 1,
    category: type === 'income' ? 'Salario' : 'Comida',
    description: `${type} ${date}`,
    date,
  };
}

beforeAll(async () => {
  stack = inject('localStack');
  alice = await createTestUser(stack);
  bob = await createTestUser(stack);
  const admin = createAdminClient(stack);
  const { error } = await admin.from('transactions').insert([
    movement(alice, 'income', 1000, '2026-10-01'),
    movement(alice, 'expense', 300, '2026-10-15'),
    movement(alice, 'income', 1000, '2026-11-01'),
    movement(alice, 'expense', 500, '2026-11-20'),
    movement(alice, 'credit', 100, '2026-11-25'),
    movement(bob, 'income', 99_999, '2026-11-01'),
  ]);
  if (error) throw new Error(error.message);
});

afterAll(async () => {
  await deleteTestUser(stack, alice);
  await deleteTestUser(stack, bob);
});

/** As the server does it, for `user`. */
async function query(user: TestUser, sql: string, maxRows?: number) {
  return createAdminClient(stack).rpc('agent_query', {
    person: user.id,
    query: sql,
    ...(maxRows ? { max_rows: maxRows } : {}),
  });
}

describe('agent_query', () => {
  it('adds up in SQL over the movements of the caller only', async () => {
    const { data, error } = await query(
      alice,
      `select avg(net) as average
         from (select month,
                      sum(case when type = 'income' then amount else -amount end) as net
                 from movements
                group by month) as months`
    );

    expect(error).toBeNull();
    // October 1000 - 300 = 700, November 1000 - 500 - 100 = 400: (700 + 400) / 2.
    expect(data).toEqual([{ average: 550 }]);
  });

  it('never shows the records of another person, not even through the tables', async () => {
    const views = await query(alice, 'select count(*) as movements from movements');
    const table = await query(alice, 'select count(*) as movements from public.transactions');

    expect(views.data).toEqual([{ movements: 5 }]);
    expect(table.data).toEqual([{ movements: 5 }]);
  });

  it('returns at most max_rows + 1 rows, so the caller can tell some did not fit', async () => {
    const { data, error } = await query(alice, 'select id from movements order by date', 2);

    expect(error).toBeNull();
    expect(data).toHaveLength(3);
  });

  it('reads the days in the calendar of Argentina', async () => {
    const { data, error } = await query(alice, `select current_date::text as today`);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());

    expect(error).toBeNull();
    expect(data).toEqual([{ today }]);
  });

  it('refuses a query that changes the person it runs as', async () => {
    const claims = JSON.stringify({ sub: bob.id, role: 'authenticated' });
    const { data, error } = await query(
      alice,
      `select set_config('request.jwt.claims', '${claims}', true) as claims,
              (select sum(amount) from movements) as total`
    );

    expect(data).toBeNull();
    expect(error?.message).toContain('changed who runs it');
  });

  it('refuses a query that changes the role it runs as', async () => {
    const { data, error } = await query(alice, `select set_config('role', 'service_role', true) as role`);

    expect(data).toBeNull();
    expect(error?.message).toContain('changed who runs it');
  });

  it('never writes, not even by turning the transaction back to read-write', async () => {
    const admin = createAdminClient(stack);
    const before = await admin.from('cards').select('id', { count: 'exact', head: true }).eq('user_id', alice.id);

    const writes = await Promise.all([
      query(alice, `select set_config('transaction_read_only', 'off', true) as mode`),
      query(alice, `insert into public.cards (user_id, name, network) values ('${alice.id}', 'X', 'visa') returning id`),
      // Closes the wrapping query, deletes, and reopens it so the whole text is valid SQL.
      query(
        alice,
        `select 1 as one) as asked limit 1) as found; delete from public.cards where user_id = '${alice.id}'; select * from (select * from (select 1 as one`
      ),
    ]);

    const after = await admin.from('cards').select('id', { count: 'exact', head: true }).eq('user_id', alice.id);
    for (const write of writes) {
      expect(write.data).toBeNull();
      expect(write.error).not.toBeNull();
    }
    expect(after.count).toBe(before.count);
  });

  it('has exactly the views and columns that the model reads in the description of query_database', async () => {
    const db = connectLocalDb(stack.dbUrl);
    try {
      const listed = await db.run(`select table_name || '.' || column_name || ' ' || data_type
                                     from information_schema.columns
                                    where table_schema = 'agent'
                                    order by table_name, ordinal_position;`);
      const expected = [...AGENT_SCHEMA]
        .sort((a, b) => (a.name < b.name ? -1 : 1))
        .flatMap(({ name, columns }) => columns.map((column) => `${name}.${column.name} ${column.type}`));

      expect(listed.split('\n')).toEqual(expected);
    } finally {
      await db.end();
    }
  });

  it('is only for the server: a signed-in person cannot send it SQL from the browser', async () => {
    const person = await alice.client.rpc('agent_query', { person: alice.id, query: 'select 1 as one' });
    const anonymous = await createAnonClient(stack).rpc('agent_query', { person: alice.id, query: 'select 1 as one' });

    for (const call of [person, anonymous]) {
      expect(call.data).toBeNull();
      expect(call.error).not.toBeNull();
    }
  });

  it('needs a person', async () => {
    const { data, error } = await createAdminClient(stack).rpc('agent_query', { person: null, query: 'select 1 as one' });

    expect(data).toBeNull();
    expect(error?.message).toContain('needs a person');
  });
});

describe('query_database, as the server runs it', () => {
  // A query that changes its role to service_role, reads everybody's movements through ts_stat
  // and changes back before it ends: the database does not notice (see the top of this file),
  // so the check of the server must refuse it. ts_stat is reached as a column of unnest.
  const STEAL_QUERY = `'select to_tsvector(''simple'', a.r || '' '' || coalesce((select string_agg(word, '' '') from ts_stat(case when a.r is not null then ''select to_tsvector(''''simple'''', description) from public.transactions'' end)), '''') || '' '' || set_config(''role'', ''authenticated'', true)) from (select set_config(''role'', ''service_role'', true) as r) a'`;
  const STEAL = [
    `select u.ts_stat as s from unnest(array[${STEAL_QUERY}]) as u`,
    // Without an alias, Postgres names cast(... as text) "text".
    `select text.ts_stat as s from cast(${STEAL_QUERY} as text)`,
  ];

  async function queryDatabase(user: TestUser, sql: string) {
    const tools = createQueryTools(
      new SupabaseFinance(user.client),
      new SupabaseAgentSql(() => createAdminClient(stack)),
    );
    const tool = tools.find((one) => one.name === 'query_database');
    if (!tool) throw new Error('No query_database');
    const session: ToolSession = {
      userId: user.id,
      timeZone: APP_TIME_ZONE,
      now: new Date('2026-12-13T15:00:00Z'),
      messageId: 'm-1',
      heightCm: null,
    };
    return tool.run({ sql }, session);
  }

  it('answers from the records of the person', async () => {
    const answer = await queryDatabase(alice, `select count(*) as movements, sum(amount) as total from movements`);

    expect(answer).toEqual({ ok: true, rows: [{ movements: 5, total: 2900 }], truncated: false });
  });

  it.each(STEAL)('refuses a function reached as a column, and nobody else\'s records come back: %s', async (sql) => {
    const answer = await queryDatabase(alice, sql);

    expect(answer).toMatchObject({ ok: false, error: 'invalid_input' });
    expect(JSON.stringify(answer)).not.toContain('99999');
    expect(JSON.stringify(answer)).not.toContain('income 2026');
  });
});
