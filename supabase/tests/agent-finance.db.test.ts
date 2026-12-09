import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { ToolSession } from '@/lib/ai/agent-tool';
import type { JsonObject, JsonValue } from '@/lib/ai/chat-message';
import { ChangeLog } from '@/lib/agent/tools/change-log';
import type { Change } from '@/lib/agent/tools/finance-ports';
import { createGoalTools } from '@/lib/agent/tools/goal-tools';
import { APP_TIME_ZONE } from '@/lib/agent/tools/local-time';
import type { RateSource } from '@/lib/agent/tools/money';
import { createMovementTools } from '@/lib/agent/tools/movement-tools';
import { SupabaseFinance } from '@/lib/agent/tools/supabase-finance';
import { undoChanges } from '@/lib/agent/tools/undo';
import type { UndoReport } from '@/lib/agent/tools/undo';
import { ok } from '@/lib/result';
import { createAdminClient, createTestUser, deleteTestUser } from '@/lib/testing/supabase-local';
import type { TestUser } from '@/lib/testing/supabase-local';
import type { LocalStack } from '@/scripts/local-supabase';
import type { Database } from '@/types/database';

// The tools of the agent and "Deshacer" against the local stack, each person through their
// own client: what the tools write is theirs, undo reverts only it, and never over what
// changed after the turn.

type Tables = Database['public']['Tables'];
type TransactionRow = Tables['transactions']['Row'];
type GoalRow = Tables['expense_plans']['Row'];
type Deleted = Extract<Change, { kind: 'movement_deleted' }>;

// Noon of December 7 in Buenos Aires.
const NOW = new Date('2026-12-07T15:00:00Z');
const RATES: RateSource = { rate: async (from) => ok(from === 'USD' ? 1_000 : 1) };

let stack: LocalStack;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  stack = inject('localStack');
  alice = await createTestUser(stack);
  bob = await createTestUser(stack);
});

// Deleting a user cascades to their records.
afterAll(async () => {
  await deleteTestUser(stack, alice);
  await deleteTestUser(stack, bob);
});

interface Agent {
  finance: SupabaseFinance;
  log: ChangeLog;
  run: (name: string, input: JsonValue) => Promise<JsonObject>;
}

/** The tools of one turn of a person, on their own client. */
function agentOf(person: TestUser): Agent {
  const finance = new SupabaseFinance(person.client);
  const log = new ChangeLog();
  const deps = { finance, rates: RATES, log };
  const tools = [...createMovementTools(deps), ...createGoalTools(deps)];
  const session: ToolSession = { userId: person.id, timeZone: APP_TIME_ZONE, now: NOW, messageId: 'm-1', heightCm: null };
  const run = async (name: string, input: JsonValue): Promise<JsonObject> => {
    const tool = tools.find((one) => one.name === name);
    if (!tool) throw new Error(`No tool ${name}`);
    return tool.run(input, session);
  };
  return { finance, log, run };
}

async function undo(person: TestUser, changes: readonly Change[]): Promise<UndoReport> {
  const done = await undoChanges(new SupabaseFinance(person.client), person.id, changes);
  if (!done.ok) throw new Error(done.error.code);
  return done.value;
}

/** Past row level security. */
async function movement(id: string): Promise<TransactionRow | null> {
  const { data, error } = await createAdminClient(stack).from('transactions').select().eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

async function goal(id: string): Promise<GoalRow | null> {
  const { data, error } = await createAdminClient(stack).from('expense_plans').select().eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

async function count(table: 'credit_purchases' | 'investments', id: string): Promise<number> {
  const { count: found, error } = await createAdminClient(stack)
    .from(table)
    .select('id', { count: 'exact', head: true })
    .eq('id', id);
  if (error) throw error;
  return found ?? 0;
}

async function installmentsOf(purchaseId: string): Promise<number> {
  const { count: found, error } = await createAdminClient(stack)
    .from('credit_installments')
    .select('id', { count: 'exact', head: true })
    .eq('credit_purchase_id', purchaseId);
  if (error) throw error;
  return found ?? 0;
}

function idOf(output: JsonObject, key: string): string {
  const record = output[key];
  if (typeof record !== 'object' || record === null || Array.isArray(record) || typeof record.id !== 'string') {
    throw new Error(`No ${key} in the output`);
  }
  return record.id;
}

async function seedGoal(person: TestUser, currentAmount: number): Promise<string> {
  const { data, error } = await person.client
    .from('expense_plans')
    .insert({ user_id: person.id, name: 'Auto', target_amount: 10_000, current_amount: currentAmount, deadline: '2027-12-31', category: 'Auto' })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

describe('the writing tools on the database', () => {
  it('save a movement in another currency as the person’s, and undo removes it', async () => {
    const agent = agentOf(alice);

    const output = await agent.run('add_movement', {
      type: 'expense',
      amount: 10,
      currency: 'USD',
      category: 'Compras',
      description: 'Libro',
      date: 'yesterday',
    });

    const id = idOf(output, 'movement');
    expect(await movement(id)).toMatchObject({
      user_id: alice.id,
      amount: 10_000,
      original_amount: 10,
      currency: 'USD',
      exchange_rate: 1_000,
      base_currency: 'ARS',
      date: '2026-12-06',
    });
    expect(await undo(alice, agent.log.changes())).toEqual({ reverted: agent.log.changes(), refused: [], failed: [] });
    expect(await movement(id)).toBeNull();
  });

  it('save a card purchase with its installments, and undo removes all of them', async () => {
    const agent = agentOf(alice);

    const output = await agent.run('add_card_purchase', {
      total_amount: 90_000,
      installments: 3,
      category: 'Hogar',
      description: 'Silla',
    });

    const id = idOf(output, 'purchase');
    expect(await installmentsOf(id)).toBe(3);
    await undo(alice, agent.log.changes());
    expect(await count('credit_purchases', id)).toBe(0);
    expect(await installmentsOf(id)).toBe(0);
  });

  it('change and delete movements, and undo puts back what there was', async () => {
    const agent = agentOf(alice);
    const lunch = idOf(await agent.run('add_movement', { type: 'expense', amount: 2_000, category: 'Salidas', description: 'Almuerzo', date: '2026-12-05' }), 'movement');
    const taxi = idOf(await agent.run('add_movement', { type: 'expense', amount: 900, category: 'Transporte', description: 'Taxi', date: '2026-12-06' }), 'movement');
    const before = await movement(taxi);
    const turn = agentOf(alice);

    await turn.run('update_movement', { movement_id: lunch, amount: 2_500, description: 'Almuerzo con Ana' });
    await turn.run('delete_movement', { movement_id: taxi });
    expect(await movement(taxi)).toBeNull();

    expect((await undo(alice, turn.log.changes())).reverted).toHaveLength(2);
    expect(await movement(lunch)).toMatchObject({ amount: 2_000, original_amount: 2_000, description: 'Almuerzo' });
    expect(await movement(taxi)).toMatchObject({ id: taxi, user_id: alice.id, amount: 900, created_at: before?.created_at });
  });

  it('create a goal and an investment, and undo removes them as the app does', async () => {
    const agent = agentOf(alice);
    const trip = idOf(await agent.run('create_savings_goal', { name: 'Viaje', target_amount: 5_000, category: 'Entretenimiento' }), 'goal');
    const term = idOf(await agent.run('add_investment', { type: 'plazo_fijo', amount: 50_000, description: 'Plazo fijo' }), 'investment');

    await undo(alice, agent.log.changes());

    expect(await goal(trip)).toMatchObject({ deleted_at: expect.any(String) });
    expect(await count('investments', term)).toBe(0);
  });
});

describe('undo after the person changed things', () => {
  it('takes away only what the turn deposited, and keeps the later deposits', async () => {
    const car = await seedGoal(alice, 0);
    const turn = agentOf(alice);
    await turn.run('deposit_to_savings_goal', { goal_id: car, amount: 1_000 });
    // Later, in the app.
    await alice.client.from('expense_plans').update({ current_amount: 1_100 }).eq('id', car);
    await alice.client.from('expense_plans').update({ current_amount: 1_600 }).eq('id', car);

    const undone = await undo(alice, turn.log.changes());

    expect(undone.reverted).toEqual(turn.log.changes());
    expect(await goal(car)).toMatchObject({ current_amount: 600 });
  });

  it('refuses to put back a movement that the person changed after the turn', async () => {
    const setup = agentOf(alice);
    const bread = idOf(await setup.run('add_movement', { type: 'expense', amount: 1_000, category: 'Compras', description: 'Pan', date: '2026-12-05' }), 'movement');
    const turn = agentOf(alice);
    await turn.run('update_movement', { movement_id: bread, amount: 2_000 });
    // Later, in the app.
    await alice.client
      .from('transactions')
      .update({ amount: 3_000, original_amount: 3_000, description: 'Pan y facturas' })
      .eq('id', bread);

    const undone = await undo(alice, turn.log.changes());

    expect(undone.refused).toEqual([
      { change: turn.log.changes()[0], reason: 'Cambió después: no se deshizo para no pisar lo nuevo.' },
    ]);
    expect(await movement(bread)).toMatchObject({ amount: 3_000, description: 'Pan y facturas' });
  });
});

describe('somebody else', () => {
  it('cannot undo what the tools wrote for a person, forged or not', async () => {
    const car = await seedGoal(alice, 0);
    const turn = agentOf(alice);
    const added = idOf(await turn.run('add_movement', { type: 'expense', amount: 700, category: 'Salidas', description: 'Café', date: 'today' }), 'movement');
    const kept = idOf(await turn.run('add_movement', { type: 'expense', amount: 1_000, category: 'Compras', description: 'Pan', date: '2026-12-05' }), 'movement');
    const gone = idOf(await turn.run('add_movement', { type: 'expense', amount: 300, category: 'Compras', description: 'Agua', date: '2026-12-05' }), 'movement');
    await turn.run('update_movement', { movement_id: kept, amount: 2_000 });
    await turn.run('delete_movement', { movement_id: gone });
    await turn.run('deposit_to_savings_goal', { goal_id: car, amount: 400 });
    const changes = turn.log.changes();

    const deleted = changes.find((change): change is Deleted => change.kind === 'movement_deleted');
    if (!deleted) throw new Error('No deletion');

    const replayed = await undo(bob, changes);
    // The deletion as if it were Bob's, over an id of Alice that exists.
    const forged = await undo(bob, [{ ...deleted, id: kept, owner: bob.id }]);
    // Alice's records, as if a turn of Bob had created or deposited them.
    const tampered = await undo(bob, [
      { kind: 'created', table: 'transactions', id: kept },
      { kind: 'goal_deposited', table: 'expense_plans', id: car, amount: 1 },
    ]);
    expect(tampered.reverted).toEqual([]);

    expect(replayed.reverted).toEqual([]);
    expect(replayed.refused).toHaveLength(changes.length);
    expect(forged.reverted).toEqual([]);
    expect(await movement(added)).toMatchObject({ user_id: alice.id });
    expect(await movement(kept)).toMatchObject({ user_id: alice.id, amount: 2_000 });
    expect(await movement(gone)).toBeNull();
    expect(await goal(car)).toMatchObject({ current_amount: 400 });
  });

  it('cannot change, delete or deposit to what is of a person through the tools', async () => {
    const car = await seedGoal(alice, 0);
    const mine = idOf(await agentOf(alice).run('add_movement', { type: 'expense', amount: 500, category: 'Salidas', description: 'Helado', date: 'today' }), 'movement');
    const intruder = agentOf(bob);

    expect(await intruder.run('update_movement', { movement_id: mine, amount: 1 })).toMatchObject({ ok: false, error: 'not_found' });
    expect(await intruder.run('delete_movement', { movement_id: mine })).toMatchObject({ ok: false, error: 'not_found' });
    expect(await intruder.run('deposit_to_savings_goal', { goal_id: car, amount: 1 })).toMatchObject({ ok: false, error: 'not_found' });
    expect(intruder.log.changes()).toEqual([]);
    expect(await movement(mine)).toMatchObject({ amount: 500 });
    expect(await goal(car)).toMatchObject({ current_amount: 0 });
  });
});
