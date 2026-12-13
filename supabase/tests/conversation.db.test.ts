import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { ToolSession } from '@/lib/ai/agent-tool';
import type { JsonObject, JsonValue } from '@/lib/ai/chat-message';
import type { LlmPort } from '@/lib/ai/llm-port';
import type { StoredKey } from '@/lib/ai/stored-key';
import { callsTool, scriptedLlm, writes } from '@/lib/ai/testing/scripted-llm';
import type { ScriptedAnswer, ScriptedLlm } from '@/lib/ai/testing/scripted-llm';
import { SupabaseConversation } from '@/lib/agent/conversation/supabase-conversation';
import type { ConversationClients } from '@/lib/agent/conversation/supabase-conversation';
import { runStoredTurn } from '@/lib/agent/conversation/stored-turn';
import type { StoredTurnDeps } from '@/lib/agent/conversation/stored-turn';
import { beginTurn, stopTurn } from '@/lib/agent/conversation/turn-lock';
import type { HeldTurn } from '@/lib/agent/conversation/turn-lock';
import { undoTurn } from '@/lib/agent/conversation/undo-turn';
import { ChangeLog } from '@/lib/agent/tools/change-log';
import type { Change, FinanceStore, TotalsQuery } from '@/lib/agent/tools/finance-ports';
import { InMemoryFinance } from '@/lib/agent/tools/in-memory-finance';
import { APP_TIME_ZONE, localDateTimeOf, monthOf } from '@/lib/agent/tools/local-time';
import { createMarketData } from '@/lib/agent/tools/market-data';
import type { RateSource } from '@/lib/agent/tools/money';
import { createMovementTools } from '@/lib/agent/tools/movement-tools';
import { SupabaseAgentSql } from '@/lib/agent/tools/supabase-agent-sql';
import { SupabaseFinance } from '@/lib/agent/tools/supabase-finance';
import { SupabaseMemory } from '@/lib/agent/tools/supabase-memory';
import type { TurnInput } from '@/lib/agent/turn/chat-turn';
import type { NewMessage } from '@/lib/agent/turn/conversation-ports';
import { CONTEXT_TOKENS, tokensOfMessages } from '@/lib/agent/turn/token-budget';
import { err, ok } from '@/lib/result';
import { connectLocalDb } from '@/lib/testing/local-db';
import type { LocalDb } from '@/lib/testing/local-db';
import { createAdminClient, createAnonClient, createTestUser, deleteTestUser } from '@/lib/testing/supabase-local';
import type { TestUser } from '@/lib/testing/supabase-local';
import type { LocalStack } from '@/scripts/local-supabase';
import type { Database } from '@/types/database';

// The conversation of the agent against the local stack: messages and facts that only their
// owner reads, one turn at a time per person, the history that a turn reads, "Deshacer" from
// the stored message, and the totals of a month added up by the database.

const KEY = ['sk', 'ant', 'their', 'own', 'key', '0123456789'].join('-');
const OWN: StoredKey = {
  connection: { provider: 'anthropic', model: 'claude-haiku-5-5', apiKey: KEY, baseUrl: null },
  validatedAt: '2026-12-01T10:00:00+00:00',
};
const RATES: RateSource = { rate: async (from) => ok(from === 'USD' ? 1_000 : 1) };
/** 23:30 of December 31 in Buenos Aires, already January 1 in UTC. */
const LATE = new Date('2027-01-01T02:30:00Z');

let stack: LocalStack;
let db: LocalDb;
let alice: TestUser;
let bob: TestUser;
const others: TestUser[] = [];

beforeAll(async () => {
  stack = inject('localStack');
  db = connectLocalDb(stack.dbUrl);
  alice = await createTestUser(stack);
  bob = await createTestUser(stack);
});

// Deleting a user cascades to their messages, facts and turns.
afterAll(async () => {
  for (const user of [alice, bob, ...others]) await deleteTestUser(stack, user);
  await db.end();
});

/** Another person, with nothing of the others. */
async function freshUser(): Promise<TestUser> {
  const user = await createTestUser(stack);
  others.push(user);
  return user;
}

function clientsOf(person: TestUser): ConversationClients {
  return { person: person.client, server: createAdminClient(stack) };
}

function said(person: TestUser, text: string): TurnInput {
  return {
    person: { userId: person.id, role: 'free', displayName: null },
    text,
    signal: new AbortController().signal,
    emit: () => {},
  };
}

function turnDeps(person: TestUser, llm: Pick<LlmPort, 'streamChat'>): StoredTurnDeps {
  return {
    clients: clientsOf(person),
    llm,
    finance: new SupabaseFinance(person.client),
    rates: RATES,
    sql: new SupabaseAgentSql(() => createAdminClient(stack)),
    market: createMarketData(async () => new Response('[]')),
    search: async () => ok([]),
    findAi: async () => ok({ paidBy: 'person', own: OWN }),
    markKeyRejected: async () => {},
  };
}

interface Turned {
  scripted: ScriptedLlm;
  outcome: Awaited<ReturnType<typeof runStoredTurn>>;
}

async function turn(person: TestUser, text: string, ...answers: ScriptedAnswer[]): Promise<Turned> {
  const scripted = scriptedLlm(...answers);
  const outcome = await runStoredTurn(turnDeps(person, scripted.llm), said(person, text));
  return { scripted, outcome };
}

const coffee = { type: 'expense', amount: 2_500, category: 'Salidas', description: 'Café', date: 'today' };
const bread = { type: 'expense', amount: 1_000, category: 'Compras', description: 'Pan', date: 'today' };

interface Kept {
  role: string;
  status: string;
  changes: JsonValue;
  undone_at: string | null;
}

/** Past row level security. */
async function storedMessage(id: string): Promise<Kept | null> {
  const { data, error } = await createAdminClient(stack)
    .from('messages')
    .select('role, status, changes, undone_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function movementExists(id: string): Promise<boolean> {
  const { count, error } = await createAdminClient(stack)
    .from('transactions')
    .select('id', { count: 'exact', head: true })
    .eq('id', id);
  if (error) throw error;
  return (count ?? 0) > 0;
}

function createdIds(changes: readonly Change[]): string[] {
  return changes.flatMap((change) => (change.kind === 'created' ? [change.id] : []));
}

/** The answers of a person, past row level security, in order. */
async function answersOf(person: TestUser): Promise<(Kept & { id: string })[]> {
  const { data, error } = await createAdminClient(stack)
    .from('messages')
    .select('id, role, status, changes, undone_at')
    .eq('user_id', person.id)
    .eq('role', 'assistant')
    .order('position');
  if (error) throw error;
  return data;
}

async function heldTurn(person: TestUser): Promise<HeldTurn> {
  const held = await beginTurn(clientsOf(person), person.id, randomUUID());
  if (!held.ok) throw new Error(held.error.code);
  return held.value;
}

/** What the person of the session adds up of a month, as the postgres role, past every policy. */
async function countedFor(person: TestUser, from: string, to: string): Promise<string> {
  const claims = JSON.stringify({ sub: person.id, role: 'authenticated' });
  return db.run(`begin;
    set local request.jwt.claims = '${claims}';
    select public.month_totals('${from}', '${to}') ->> 'count';
    rollback;`);
}

/** Movements of one person, straight to the table. */
async function seedMovements(person: TestUser, count: number, date: string): Promise<void> {
  const rows: Database['public']['Tables']['transactions']['Insert'][] = Array.from({ length: count }, (_, index) => ({
    user_id: person.id,
    type: 'expense',
    amount: 1.01,
    original_amount: 1.01,
    currency: 'ARS',
    exchange_rate: 1,
    base_currency: 'ARS',
    category: 'Compras',
    description: `Compra ${index}`,
    date,
  }));
  const { error } = await createAdminClient(stack).from('transactions').insert(rows);
  if (error) throw error;
}

describe('the messages of a person', () => {
  let answerId = '';

  beforeAll(async () => {
    const { outcome } = await turn(alice, 'hola', writes('¡Hola!'));
    if (!outcome.ok) throw new Error(outcome.error.code);
    answerId = outcome.value.assistantMessageId;
  });

  it('are read by their owner, and by nobody else', async () => {
    const own = await alice.client.from('messages').select('id').eq('id', answerId);
    const stranger = await bob.client.from('messages').select('id').eq('id', answerId);
    const visitor = await createAnonClient(stack).from('messages').select('id').eq('id', answerId);

    expect(own.data).toEqual([{ id: answerId }]);
    expect(stranger.data).toEqual([]);
    expect(visitor.data ?? []).toEqual([]);
  });

  it('cannot be written, changed nor deleted by somebody else', async () => {
    const written = await bob.client
      .from('messages')
      .insert({ user_id: alice.id, role: 'assistant', parts: [], status: 'complete' });
    const marked = await bob.client.from('messages').update({ undone_at: new Date().toISOString() }).eq('id', answerId).select('id');
    const deleted = await bob.client.from('messages').delete().eq('id', answerId).select('id');
    const visitor = await createAnonClient(stack).from('messages').delete().eq('id', answerId).select('id');

    expect(written.error?.code).toBe('42501');
    expect(marked.data ?? []).toEqual([]);
    expect(deleted.data ?? []).toEqual([]);
    expect(visitor.data ?? []).toEqual([]);
    expect(await storedMessage(answerId)).toMatchObject({ role: 'assistant', undone_at: null });
  });

  it('are written by the server only: their owner cannot add one nor change what it says or undoes', async () => {
    const added = await alice.client
      .from('messages')
      .insert({ user_id: alice.id, role: 'assistant', parts: [], status: 'complete' });
    const parts = await alice.client.from('messages').update({ parts: [] }).eq('id', answerId);
    const changes = await alice.client.from('messages').update({ changes: [] }).eq('id', answerId);

    expect(added.error?.code).toBe('42501');
    expect(parts.error?.code).toBe('42501');
    expect(changes.error?.code).toBe('42501');
  });

  it('are undone once: their owner cannot take the mark back', async () => {
    const marked = await alice.client.from('messages').update({ undone_at: '2000-01-01T00:00:00Z' }).eq('id', answerId).select('undone_at');
    const back = await alice.client.from('messages').update({ undone_at: null }).eq('id', answerId).select('id');

    // The database sets when, not who asks.
    expect(Date.parse(marked.data?.[0]?.undone_at ?? '')).toBeGreaterThan(Date.parse('2026-01-01'));
    expect(back.error?.code).toBe('23514');
    expect((await storedMessage(answerId))?.undone_at).not.toBeNull();
  });

  it('can be deleted by their owner', async () => {
    const deleted = await alice.client.from('messages').delete().eq('id', answerId).select('id');

    expect(deleted.data).toEqual([{ id: answerId }]);
    expect(await storedMessage(answerId)).toBeNull();
  });
});

describe('the facts of a person', () => {
  let factId = '';

  beforeAll(async () => {
    const { data, error } = await alice.client
      .from('user_facts')
      .insert({ kind: 'preference', content: 'Le gusta que le hablen de vos' })
      .select('id')
      .single();
    if (error) throw error;
    factId = data.id;
  });

  it('are read by their owner, and by nobody else', async () => {
    const own = await alice.client.from('user_facts').select('id, source').eq('id', factId);
    const stranger = await bob.client.from('user_facts').select('id').eq('id', factId);
    const visitor = await createAnonClient(stack).from('user_facts').select('id').eq('id', factId);

    expect(own.data).toEqual([{ id: factId, source: 'onboarding' }]);
    expect(stranger.data).toEqual([]);
    expect(visitor.data ?? []).toEqual([]);
  });

  it('cannot be written, changed nor deleted by somebody else', async () => {
    const written = await bob.client.from('user_facts').insert({ user_id: alice.id, kind: 'other', content: 'Debe plata' });
    const changed = await bob.client.from('user_facts').update({ content: 'Debe plata' }).eq('id', factId).select('id');
    const deleted = await bob.client.from('user_facts').delete().eq('id', factId).select('id');
    const visitor = await createAnonClient(stack).from('user_facts').insert({ kind: 'other', content: 'x' });

    expect(written.error?.code).toBe('42501');
    expect(changed.data ?? []).toEqual([]);
    expect(deleted.data ?? []).toEqual([]);
    expect(visitor.error?.code).toBe('42501');
    const { data } = await createAdminClient(stack).from('user_facts').select('content').eq('id', factId).single();
    expect(data?.content).toBe('Le gusta que le hablen de vos');
  });

  it('that the AI learned are written by the server only', async () => {
    const learned = await alice.client
      .from('user_facts')
      .insert({ kind: 'income', content: 'Cobra el 5', source: 'conversation' });
    const moved = await alice.client.from('user_facts').update({ user_id: bob.id }).eq('id', factId);

    expect(learned.error?.code).toBe('42501');
    expect(moved.error?.code).toBe('42501');
  });

  it('are added by the conversation and read back, up to fifty', async () => {
    const person = await freshUser();
    const memory = new SupabaseMemory(clientsOf(person));

    const added = await memory.addFact(person.id, { kind: 'income', content: 'Cobra el sueldo el 5 de cada mes' });
    expect(added).toEqual(ok({ id: expect.any(String), kind: 'income', content: 'Cobra el sueldo el 5 de cada mes' }));
    const rows = Array.from({ length: 49 }, (_, index) => ({ user_id: person.id, kind: 'other', content: `Dato ${index}` }));
    const { error } = await createAdminClient(stack).from('user_facts').insert(rows);
    if (error) throw error;

    expect(await memory.addFact(person.id, { kind: 'other', content: 'Uno más' })).toEqual(err({ code: 'limit_reached' }));
    const listed = await memory.listFacts(person.id);
    expect(listed.ok && listed.value).toHaveLength(50);
    expect(listed.ok && listed.value[0]).toMatchObject({ kind: 'income', content: 'Cobra el sueldo el 5 de cada mes' });
    expect(await new SupabaseMemory(clientsOf(bob)).listFacts(person.id)).toEqual(ok([]));
  });

  it('stay at fifty when many are added at the same time', async () => {
    const person = await freshUser();
    const memory = new SupabaseMemory(clientsOf(person));
    const rows = Array.from({ length: 40 }, (_, index) => ({ user_id: person.id, kind: 'other', content: `Dato ${index}` }));
    const { error } = await createAdminClient(stack).from('user_facts').insert(rows);
    if (error) throw error;

    const added = await Promise.all(
      Array.from({ length: 20 }, (_, index) => memory.addFact(person.id, { kind: 'other', content: `Nuevo ${index}` })),
    );

    expect(added.filter(({ ok: saved }) => saved)).toHaveLength(10);
    expect(added.filter((one) => !one.ok && one.error.code === 'limit_reached')).toHaveLength(10);
    const { count } = await createAdminClient(stack)
      .from('user_facts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', person.id);
    expect(count).toBe(50);
  });

  it('say when they changed, with a function that no API role can call', async () => {
    const person = await freshUser();
    const { data: fact, error } = await person.client
      .from('user_facts')
      .insert({ kind: 'preference', content: 'Prefiere respuestas cortas' })
      .select('id, updated_at')
      .single();
    if (error) throw error;

    const { data: changed } = await person.client
      .from('user_facts')
      .update({ content: 'Prefiere respuestas muy cortas' })
      .eq('id', fact.id)
      .select('updated_at')
      .single();
    const trigger = await db.run(`select p.oid::regprocedure::text, pg_catalog.array_to_string(p.proconfig, ',')
      from pg_catalog.pg_trigger t join pg_catalog.pg_proc p on p.oid = t.tgfoid
      where t.tgrelid = 'public.user_facts'::regclass and t.tgname = 'user_facts_set_updated_at';`);
    const callers = await db.run(`select pg_catalog.has_function_privilege(role, 'private.set_updated_at()', 'execute')
      from unnest(array['anon', 'authenticated', 'service_role']) as role;`);

    expect(Date.parse(changed?.updated_at ?? '')).toBeGreaterThan(Date.parse(fact.updated_at));
    expect(trigger).toBe('private.set_updated_at()|search_path=""');
    expect(callers).toBe('f\nf\nf');
  });
});

describe('one turn at a time', () => {
  it('lets only one of several servers begin a turn of a person, and others go on', async () => {
    const person = await freshUser();
    const clients = clientsOf(person);

    const begun = await Promise.all(Array.from({ length: 5 }, () => beginTurn(clients, person.id, randomUUID())));
    const other = await beginTurn(clientsOf(bob), bob.id, randomUUID());

    expect(begun.filter(({ ok: started }) => started)).toHaveLength(1);
    expect(begun.filter((one) => !one.ok && one.error.code === 'turn_in_progress')).toHaveLength(4);
    expect(other.ok).toBe(true);
    for (const one of [...begun, other]) if (one.ok) await one.value.end();
    expect((await beginTurn(clients, person.id, randomUUID())).ok).toBe(true);
  });

  it('refuses a second turn while the first one runs, before anything is stored', async () => {
    const person = await freshUser();
    const { promise: gate, resolve: open } = Promise.withResolvers<void>();
    const { promise: asked, resolve: wasAsked } = Promise.withResolvers<void>();
    const slow: Pick<LlmPort, 'streamChat'> = {
      async streamChat() {
        wasAsked();
        await gate;
        return writes('Hola');
      },
    };

    const first = runStoredTurn(turnDeps(person, slow), said(person, 'hola'));
    await asked;
    const second = await turn(person, 'chau', writes('never asked'));
    open();
    const done = await first;

    expect(second.outcome).toEqual(err({ code: 'turn_in_progress', changes: [] }));
    expect(second.scripted.asked).toHaveLength(0);
    expect(done.ok).toBe(true);
    const { data } = await createAdminClient(stack).from('messages').select('role').eq('user_id', person.id);
    expect(data).toHaveLength(2);
    expect((await turn(person, 'chau', writes('Chau'))).outcome.ok).toBe(true);
  });

  it('is lost once its time is over and another one began: what it says then is refused', async () => {
    const person = await freshUser();
    const clients = clientsOf(person);
    const conversation = new SupabaseConversation(clients);
    const old = await beginTurn(clients, person.id, randomUUID());
    if (!old.ok) throw new Error('No turn');
    await db.run(`update private.chat_turns set expires_at = now() - interval '1 second' where user_id = '${person.id}';`);

    const next = await beginTurn(clients, person.id, randomUUID());
    const late = await conversation.saveInTurn(person.id, old.value.id, {
      id: randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text: 'tarde' }],
      status: 'complete',
      changes: [],
    });

    expect(next.ok).toBe(true);
    expect(await old.value.keep()).toBe('lost');
    expect(late).toEqual(err({ code: 'unavailable' }));
  });

  it('is begun, kept, ended, stopped and stored by the server only', async () => {
    const calls: [string, JsonObject][] = [
      ['begin_chat_turn', { person: alice.id, message: randomUUID(), turn: randomUUID(), lease_seconds: 30 }],
      ['keep_chat_turn', { person: alice.id, turn: randomUUID(), lease_seconds: 30 }],
      ['end_chat_turn', { person: alice.id, turn: randomUUID() }],
      ['stop_chat_turn', { person: alice.id, message: randomUUID() }],
      ['running_chat_turn', { person: alice.id }],
      [
        'save_chat_message',
        {
          person: alice.id,
          turn: randomUUID(),
          message: randomUUID(),
          message_role: 'user',
          message_parts: [],
          message_status: 'complete',
          message_changes: [],
        },
      ],
    ];

    for (const client of [alice.client, createAnonClient(stack)]) {
      for (const [name, args] of calls) {
        const { error } = await client.rpc(name, args);
        expect(error?.code, name).toBe('42501');
      }
    }
  });

  it('stops when the person asks for it', async () => {
    const person = await freshUser();
    const messageId = randomUUID();
    const held = await beginTurn(clientsOf(person), person.id, messageId);
    if (!held.ok) throw new Error('No turn');

    expect(await stopTurn(clientsOf(person), person.id, messageId)).toEqual(ok(true));
    expect(await held.value.keep()).toBe('stop');
    await held.value.end();
    expect(await stopTurn(clientsOf(person), person.id, messageId)).toEqual(ok(false));
  });
});

describe('what a turn stores', () => {
  it('never takes the place of what a person said, nor of an answer that ended', async () => {
    const person = await freshUser();
    const conversation = new SupabaseConversation(clientsOf(person));
    const held = await heldTurn(person);
    const mine: NewMessage = { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'hola' }], status: 'complete', changes: [] };
    const ended: NewMessage = { id: randomUUID(), role: 'assistant', parts: [{ type: 'text', text: '¡Hola!' }], status: 'interrupted', changes: [] };
    for (const message of [mine, ended]) {
      if (!(await conversation.saveInTurn(person.id, held.id, message)).ok) throw new Error('Not saved');
    }
    const other: NewMessage['parts'] = [{ type: 'text', text: 'otra cosa' }];

    const overwritten = [
      await conversation.saveInTurn(person.id, held.id, { ...mine, parts: other }),
      await conversation.saveInTurn(person.id, held.id, { ...mine, role: 'assistant', parts: other, status: 'writing' }),
      await conversation.saveInTurn(person.id, held.id, { ...ended, parts: other, status: 'complete' }),
      await conversation.saveInTurn(person.id, held.id, { ...ended, parts: other, status: 'writing' }),
    ];
    await held.end();

    expect(overwritten).toEqual(Array.from({ length: 4 }, () => err({ code: 'unavailable' })));
    const { data } = await createAdminClient(stack).from('messages').select('role, status, parts').eq('user_id', person.id).order('position');
    expect(data).toEqual([
      { role: 'user', status: 'complete', parts: mine.parts },
      { role: 'assistant', status: 'interrupted', parts: ended.parts },
    ]);
  });

  it('refuses any change to an answer once it is undone', async () => {
    const person = await freshUser();
    const conversation = new SupabaseConversation(clientsOf(person));
    const held = await heldTurn(person);
    const answer: NewMessage = { id: randomUUID(), role: 'assistant', parts: [{ type: 'text', text: 'Se cortó' }], status: 'interrupted', changes: [] };
    if (!(await conversation.saveInTurn(person.id, held.id, answer)).ok) throw new Error('Not saved');
    expect(await undoTurn(person.client, answer.id)).toEqual(ok({ reverted: [], refused: [] }));

    const again = await conversation.saveInTurn(person.id, held.id, { ...answer, status: 'complete' });
    const forced = db.run(`update public.messages set status = 'complete' where id = '${answer.id}';`);

    await expect(forced).rejects.toThrow(/an undone answer does not change/);
    expect(again).toEqual(err({ code: 'undone' }));
    expect(await storedMessage(answer.id)).toMatchObject({ status: 'interrupted', undone_at: expect.any(String) });
    await held.end();
  });
});

describe('the history of a turn', () => {
  it('stores what the person said with the id of its use, and its answer after it', async () => {
    const person = await freshUser();

    const { outcome } = await turn(person, 'hola', writes('¡Hola!'));

    if (!outcome.ok) throw new Error(outcome.error.code);
    const { useId, userMessageId, assistantMessageId } = outcome.value;
    expect(userMessageId).toBe(useId);
    const { data } = await createAdminClient(stack)
      .from('messages')
      .select('id, role, status')
      .eq('user_id', person.id)
      .order('position');
    expect(data).toEqual([
      { id: useId, role: 'user', status: 'complete' },
      { id: assistantMessageId, role: 'assistant', status: 'complete' },
    ]);
    const usage = await createAdminClient(stack).from('ai_usage').select('purpose, paid_by').eq('user_id', person.id);
    expect(usage.data).toEqual([{ purpose: 'chat', paid_by: 'person' }]);
  });

  it('is read oldest first, the newest that fit, and only the person’s', async () => {
    const person = await freshUser();
    const clients = clientsOf(person);
    const conversation = new SupabaseConversation(clients);
    const held = await beginTurn(clients, person.id, randomUUID());
    if (!held.ok) throw new Error('No turn');
    const long = 'x'.repeat(3_000);
    for (let index = 0; index < 40; index += 1) {
      for (const role of ['user', 'assistant'] as const) {
        const text = role === 'user' ? `pregunta ${index} ${long}` : `respuesta ${index}`;
        const saved = await conversation.saveInTurn(person.id, held.value.id, {
          id: randomUUID(),
          role,
          parts: [{ type: 'text', text }],
          status: 'complete',
          changes: [],
        });
        if (!saved.ok) throw new Error('Not saved');
      }
    }
    await held.value.end();

    const last = await conversation.listSince(person.id, new Date(Date.now() - 60 * 60_000), 6);
    const foreign = await new SupabaseConversation(clientsOf(bob)).listSince(person.id, new Date(0), 10);
    const { scripted } = await turn(person, 'última', writes('Listo'));

    const texts = last.ok ? last.value.map(({ parts }) => (parts[0]?.type === 'text' ? parts[0].text.slice(0, 13) : '')) : [];
    expect(texts).toEqual(['pregunta 37 x', 'respuesta 37', 'pregunta 38 x', 'respuesta 38', 'pregunta 39 x', 'respuesta 39']);
    expect(foreign).toEqual(ok([]));
    const sent = JSON.stringify(scripted.asked[0]?.request.messages ?? []);
    const asked = [...sent.matchAll(/pregunta (\d+)/g)].map(([, index]) => Number(index));
    expect(asked.length).toBeGreaterThan(3);
    expect(asked.length).toBeLessThan(40);
    expect(asked).toEqual(asked.toSorted((a, b) => a - b));
    expect(asked.at(-1)).toBe(39);
    expect(sent.endsWith('última"}]}]')).toBe(true);
    expect(tokensOfMessages(scripted.asked[0]?.request.messages ?? [])).toBeLessThanOrEqual(CONTEXT_TOKENS);
  });
});

describe('undo from the stored message', () => {
  it('reverts what the tools of a turn wrote, once, and only for their owner', async () => {
    const { outcome } = await turn(alice, 'me tomé un café de 2500', callsTool('add_movement', coffee), writes('Anoté el café.'));
    if (!outcome.ok) throw new Error(outcome.error.code);
    const { assistantMessageId: answer, changes } = outcome.value;
    const [movement = ''] = createdIds(changes);

    expect((await storedMessage(answer))?.changes).toEqual(changes);
    expect(await undoTurn(bob.client, answer)).toEqual(err({ code: 'not_found' }));
    expect(await movementExists(movement)).toBe(true);

    expect(await undoTurn(alice.client, answer)).toEqual(ok({ reverted: changes, refused: [] }));
    expect(await movementExists(movement)).toBe(false);
    expect(await undoTurn(alice.client, answer)).toEqual(err({ code: 'already_undone' }));
    expect(await undoTurn(alice.client, outcome.value.userMessageId)).toEqual(err({ code: 'not_found' }));
    expect(await undoTurn(alice.client, 'not-an-id')).toEqual(err({ code: 'not_found' }));
  });

  it('says that it could not finish, with what it reverted and what it did not', async () => {
    const { outcome } = await turn(
      alice,
      'café y pan',
      callsTool('add_movement', coffee),
      callsTool('add_movement', bread),
      writes('Anoté los dos.'),
    );
    if (!outcome.ok) throw new Error(outcome.error.code);
    const { assistantMessageId: answer, changes } = outcome.value;
    const [first, second] = changes;
    const [coffeeId = '', breadId = ''] = createdIds(changes);
    const real = new SupabaseFinance(alice.client);
    // The database stops answering after the newest change is reverted. What is undone is read
    // back from the stored answer, so it is told apart by its id.
    const breaking: Pick<FinanceStore, 'revert'> = {
      revert: async (userId, change) =>
        change.id === second?.id ? real.revert(userId, change) : err({ code: 'unavailable' }),
    };

    const undone = await undoTurn(alice.client, answer, breaking);

    expect(undone).toEqual(
      err({
        code: 'incomplete',
        message: 'No se pudo terminar de deshacer: se deshizo 1 de 2 cambios. Lo que no se deshizo sigue guardado.',
        reverted: [second],
        refused: [],
        failed: [first],
      }),
    );
    expect(await movementExists(breadId)).toBe(false);
    expect(await movementExists(coffeeId)).toBe(true);
    expect(await undoTurn(alice.client, answer)).toEqual(err({ code: 'already_undone' }));
  });

  it('waits until the turn ends to undo an answer that is still being written, and then undoes all of it', async () => {
    const person = await freshUser();
    const { promise: gate, resolve: open } = Promise.withResolvers<void>();
    const { promise: waiting, resolve: isWaiting } = Promise.withResolvers<void>();
    const script = [callsTool('add_movement', coffee), callsTool('add_movement', bread), writes('Anoté los dos.')];
    // The coffee is written; the turn waits before it writes the bread.
    const gated: Pick<LlmPort, 'streamChat'> = {
      async streamChat() {
        const answer = script.shift() ?? writes('never asked');
        if (script.length === 1) {
          isWaiting();
          await gate;
        }
        return answer;
      },
    };

    const running = runStoredTurn(turnDeps(person, gated), said(person, 'café y pan'));
    await waiting;
    const [live] = await answersOf(person);
    const early = await undoTurn(person.client, live?.id ?? '');
    const marked = await person.client.from('messages').update({ undone_at: new Date().toISOString() }).eq('id', live?.id ?? '').select('id');
    open();
    const done = await running;

    expect(live).toMatchObject({ status: 'writing', undone_at: null });
    expect(early).toEqual(err({ code: 'turn_in_progress' }));
    expect(marked.error?.code).toBe('23514');
    if (!done.ok) throw new Error(done.error.code);
    const { changes, assistantMessageId: answer } = done.value;
    const [coffeeId = '', breadId = ''] = createdIds(changes);
    expect(answer).toBe(live?.id);
    expect(changes).toHaveLength(2);
    expect(await movementExists(coffeeId)).toBe(true);
    expect(await storedMessage(answer)).toMatchObject({ status: 'complete', undone_at: null, changes });

    expect(await undoTurn(person.client, answer)).toEqual(ok({ reverted: changes.toReversed(), refused: [] }));
    expect(await movementExists(coffeeId)).toBe(false);
    expect(await movementExists(breadId)).toBe(false);
    expect(await undoTurn(person.client, answer)).toEqual(err({ code: 'already_undone' }));
  });

  it('undoes an answer that its turn left unfinished once that turn is over', async () => {
    const person = await freshUser();
    const conversation = new SupabaseConversation(clientsOf(person));
    const writing = async (held: HeldTurn): Promise<string> => {
      const id = randomUUID();
      const saved = await conversation.saveInTurn(person.id, held.id, { id, role: 'assistant', parts: [], status: 'writing', changes: [] });
      if (!saved.ok) throw new Error('Not saved');
      return id;
    };
    const ended = await heldTurn(person);
    const left = await writing(ended);
    const whileHeld = await undoTurn(person.client, left);
    await ended.end();
    // A server that died: its time is over, and the next turn begins.
    const crashed = await heldTurn(person);
    const lost = await writing(crashed);
    await db.run(`update private.chat_turns set expires_at = now() - interval '1 second' where user_id = '${person.id}';`);
    const next = await heldTurn(person);

    expect(whileHeld).toEqual(err({ code: 'turn_in_progress' }));
    expect((await answersOf(person)).map(({ status }) => status)).toEqual(['interrupted', 'interrupted']);
    expect(await undoTurn(person.client, left)).toEqual(ok({ reverted: [], refused: [] }));
    expect(await undoTurn(person.client, lost)).toEqual(ok({ reverted: [], refused: [] }));
    await next.end();
  });

  it('takes a deposit out of a goal once, however many ask at the same time', async () => {
    const person = await freshUser();
    const { data: goal, error } = await person.client
      .from('expense_plans')
      .insert({ user_id: person.id, name: 'Auto', target_amount: 10_000, current_amount: 100, deadline: '2027-12-31', category: 'Auto' })
      .select('id')
      .single();
    if (error) throw error;
    const saved = async (): Promise<number | null> => {
      const { data } = await createAdminClient(stack).from('expense_plans').select('current_amount').eq('id', goal.id).single();
      return data?.current_amount ?? null;
    };
    const { outcome } = await turn(person, 'guardé 400 para el auto', callsTool('deposit_to_savings_goal', { goal_id: goal.id, amount: 400 }), writes('Listo.'));
    if (!outcome.ok) throw new Error(outcome.error.code);
    const deposited = await saved();

    const undone = await Promise.all(Array.from({ length: 6 }, () => undoTurn(person.client, outcome.value.assistantMessageId)));

    expect(deposited).toBe(500);
    expect(undone.filter(({ ok: reverted }) => reverted)).toHaveLength(1);
    expect(undone.filter((one) => !one.ok && one.error.code === 'already_undone')).toHaveLength(5);
    expect(await saved()).toBe(100);
  });
});

describe('the totals of a month, added up by the database', () => {
  async function record(finance: FinanceStore, userId: string, inputs: JsonObject[]): Promise<void> {
    const tools = createMovementTools({ finance, rates: RATES, log: new ChangeLog() });
    const session: ToolSession = { userId, timeZone: APP_TIME_ZONE, now: LATE, messageId: 'm-1', heightCm: null };
    const add = tools.find(({ name }) => name === 'add_movement');
    for (const input of inputs) {
      const output = await add?.run(input, session);
      if (output?.ok !== true) throw new Error('Not recorded');
    }
  }

  const movements: JsonObject[] = [
    // At 23:30 of the last day of December in Buenos Aires.
    coffee,
    { type: 'expense', amount: 10, currency: 'USD', category: 'Compras', description: 'Libro', date: '2026-12-15' },
    { type: 'income', amount: 500_000, category: 'Salario', description: 'Sueldo', date: '2026-12-01' },
    { type: 'expense', amount: 1_500.1, category: 'Salidas', description: 'Almuerzo', date: '2026-12-02' },
    { type: 'expense', amount: 0.2, category: 'Salidas', description: 'Caramelo', date: '2026-12-03' },
    { type: 'expense', amount: 999, category: 'Salidas', description: 'Cena', date: '2026-11-30' },
  ];

  it('are those that the app adds up in memory, in the month of Argentina', async () => {
    const person = await freshUser();
    const inDatabase = new SupabaseFinance(person.client);
    const inMemory = new InMemoryFinance();
    await record(inDatabase, person.id, movements);
    await record(inMemory, person.id, movements);
    await record(new SupabaseFinance(bob.client), bob.id, [{ ...coffee, amount: 7_777 }]);
    const december = monthOf(localDateTimeOf(LATE).date);
    const none = { type: null, category: null, text: null };
    const queries: TotalsQuery[] = [
      { ...december, ...none },
      { from: '2026-11-01', to: '2026-12-31', ...none },
      { ...december, ...none, type: 'expense' },
      { ...december, ...none, category: 'Salidas' },
      { ...december, ...none, text: 'CAF' },
      { from: '2027-01-01', to: '2027-01-31', ...none },
    ];

    for (const query of queries) {
      expect(await inDatabase.totals(person.id, query)).toEqual(await inMemory.totals(person.id, query));
    }
    const month = await inDatabase.totals(person.id, { ...december, ...none });
    expect(december).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(month.ok && month.value).toMatchObject({
      count: 5,
      byCategory: expect.arrayContaining([{ type: 'expense', category: 'Salidas', total: 4_000.3 }]),
      byCurrency: expect.arrayContaining([{ type: 'expense', currency: 'USD', total: 10 }]),
    });
  });

  it('are only of whoever asks', async () => {
    const query: TotalsQuery = { from: '2026-12-01', to: '2026-12-31', type: null, category: null, text: null };
    const stranger = await bob.client.rpc('month_totals', {
      period_from: query.from,
      period_to: query.to,
      movement_type: null,
      movement_category: null,
      description_text: null,
    });
    const visitor = await createAnonClient(stack).rpc('month_totals', {
      period_from: query.from,
      period_to: query.to,
      movement_type: null,
      movement_category: null,
      description_text: null,
    });

    expect(stranger.data).toMatchObject({ count: 1 });
    expect(visitor.error?.code).toBe('42501');
  });

  it('are of the person of the session even where the policies do not apply, and of nobody for the server', async () => {
    const owner = await freshUser();
    const stranger = await freshUser();
    await seedMovements(owner, 3, '2030-04-10');

    const server = await createAdminClient(stack).rpc('month_totals', {
      period_from: '2030-04-01',
      period_to: '2030-04-30',
      movement_type: null,
      movement_category: null,
      description_text: null,
    });

    // The postgres role skips the policies of `transactions`: only the function's filter is left.
    expect(await db.run('select rolbypassrls from pg_catalog.pg_roles where rolname = current_user;')).toBe('t');
    expect(await countedFor(owner, '2030-04-01', '2030-04-30')).toBe('3');
    expect(await countedFor(stranger, '2030-04-01', '2030-04-30')).toBe('0');
    expect(server.error?.code).toBe('42501');
  });

  it('add up more movements than the API answers at once', async () => {
    const person = await freshUser();
    await seedMovements(person, 1_205, '2030-05-20');

    const totals = await new SupabaseFinance(person.client).totals(person.id, {
      from: '2030-05-01',
      to: '2030-05-31',
      type: null,
      category: null,
      text: null,
    });

    expect(totals).toEqual(
      ok({
        from: '2030-05-01',
        to: '2030-05-31',
        count: 1_205,
        byType: [{ type: 'expense', total: 1_217.05 }],
        byCurrency: [{ type: 'expense', currency: 'ARS', total: 1_217.05 }],
        byCategory: [{ type: 'expense', category: 'Compras', total: 1_217.05 }],
        byMonth: [{ month: '2030-05', type: 'expense', total: 1_217.05 }],
      }),
    );
  });
});
