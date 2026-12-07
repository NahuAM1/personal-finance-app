import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createAdminClient,
  createAnonClient,
  createTestUser,
  deleteTestUser,
} from '@/lib/testing/supabase-local';
import type { TestUser } from '@/lib/testing/supabase-local';
import { readLocalStack } from '@/scripts/local-supabase';
import type { LocalStack } from '@/scripts/local-supabase';
import type { Database } from '@/types/database';

type ExpensePlan = Database['public']['Tables']['expense_plans']['Row'];

let stack: LocalStack;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  stack = readLocalStack();
  alice = await createTestUser(stack);
  bob = await createTestUser(stack);
});

// Deleting a user cascades to their expense plans.
afterAll(async () => {
  await deleteTestUser(stack, alice);
  await deleteTestUser(stack, bob);
});

async function createPlan(owner: TestUser, name: string): Promise<ExpensePlan> {
  const { data, error } = await owner.client
    .from('expense_plans')
    .insert({
      user_id: owner.id,
      name,
      target_amount: 1000,
      deadline: '2027-12-31',
      category: 'Viajes',
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** Reads a plan with the secret key, past row level security. */
async function readPlanAsAdmin(id: string): Promise<ExpensePlan | null> {
  const { data, error } = await createAdminClient(stack)
    .from('expense_plans')
    .select()
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

describe('expense_plans row level security', () => {
  it('shows a user only their own expense plans', async () => {
    const alicePlan = await createPlan(alice, 'Alice trip');
    const bobPlan = await createPlan(bob, 'Bob trip');

    const { data, error } = await bob.client
      .from('expense_plans')
      .select('id, user_id')
      .in('id', [alicePlan.id, bobPlan.id]);

    expect(error).toBeNull();
    expect(data).toEqual([{ id: bobPlan.id, user_id: bob.id }]);
  });

  it("does not let a user update or delete another user's plan", async () => {
    const plan = await createPlan(alice, 'Alice car');

    const updated = await bob.client
      .from('expense_plans')
      .update({ name: 'Hacked' })
      .eq('id', plan.id)
      .select('id');
    const deleted = await bob.client.from('expense_plans').delete().eq('id', plan.id).select('id');

    expect(updated.error).toBeNull();
    expect(updated.data).toEqual([]);
    expect(deleted.error).toBeNull();
    expect(deleted.data).toEqual([]);
    expect(await readPlanAsAdmin(plan.id)).toMatchObject({ user_id: alice.id, name: 'Alice car' });
  });

  it('does not let a user move their plan to another user', async () => {
    const plan = await createPlan(alice, 'Alice house');

    // No .select(): RETURNING would let the SELECT policy refuse it first, and this
    // test is about the update's WITH CHECK.
    const { error } = await alice.client
      .from('expense_plans')
      .update({ user_id: bob.id })
      .eq('id', plan.id);

    expect(error?.code).toBe('42501');
    expect(await readPlanAsAdmin(plan.id)).toMatchObject({ user_id: alice.id });
  });

  it('hides every expense plan from signed-out visitors', async () => {
    await createPlan(alice, 'Alice savings');

    const { data, error } = await createAnonClient(stack).from('expense_plans').select('id');

    expect(data).toBeNull();
    expect(error?.code).toBe('42501');
  });

  it('lets a user create, read, update and delete their own plan', async () => {
    const plan = await createPlan(alice, 'Alice laptop');
    expect(plan).toMatchObject({ user_id: alice.id, name: 'Alice laptop', category: 'Viajes' });

    const read = await alice.client.from('expense_plans').select('id, name').eq('id', plan.id);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([{ id: plan.id, name: 'Alice laptop' }]);

    const updated = await alice.client
      .from('expense_plans')
      .update({ name: 'Alice new laptop' })
      .eq('id', plan.id)
      .select('id, name');
    expect(updated.error).toBeNull();
    expect(updated.data).toEqual([{ id: plan.id, name: 'Alice new laptop' }]);

    const deleted = await alice.client.from('expense_plans').delete().eq('id', plan.id).select('id');
    expect(deleted.error).toBeNull();
    expect(deleted.data).toEqual([{ id: plan.id }]);
    expect(await readPlanAsAdmin(plan.id)).toBeNull();
  });
});
