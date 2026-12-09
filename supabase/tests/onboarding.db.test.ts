import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { onboardingHandlers, onboardingStepsOf } from '@/lib/onboarding/onboarding-route';
import { completeOnboarding, readOwnCompletion } from '@/lib/onboarding/onboarding-store';
import { ok } from '@/lib/result';
import {
  createAdminClient,
  createAnonClient,
  createTestUser,
  deleteTestUser,
} from '@/lib/testing/supabase-local';
import type { TestUser } from '@/lib/testing/supabase-local';
import type { LocalStack } from '@/scripts/local-supabase';
import type { Database } from '@/types/database';

// The date of the onboarding (S4) against the local stack: its owner reads it and nobody else
// does, no person writes it through the API, and the server's write keeps the first date.

const DENIED = '42501';
const FIRST = '2026-12-01T10:00:00.000Z';
const LATER = '2026-12-09T15:00:00.000Z';
const ROUTE = 'http://localhost/api/onboarding/complete';

type NewCredential = Database['public']['Tables']['user_ai_credentials']['Insert'];

let stack: LocalStack;
/** The server side of the app: the secret key, which skips row level security. */
let server: SupabaseClient<Database>;
/** Someone who has not signed in. */
let visitor: SupabaseClient<Database>;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  stack = inject('localStack');
  server = createAdminClient(stack);
  visitor = createAnonClient(stack);
  alice = await createTestUser(stack);
  bob = await createTestUser(stack);
});

// Deleting a user cascades to their settings and credentials.
afterAll(async () => {
  await deleteTestUser(stack, alice);
  await deleteTestUser(stack, bob);
});

beforeEach(async () => {
  for (const table of ['user_settings', 'user_ai_credentials'] as const) {
    const { error } = await server.from(table).delete().in('user_id', [alice.id, bob.id]);
    if (error) throw error;
  }
});

/** A timestamp as the database answers it, in the form the tests write it. */
function instant(value: string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

interface StoredSettings {
  completedAt: string | null;
  baseCurrency: string;
  rateType: string;
  reconversionStatus: string;
}

/** The row of a person, as the server sees it. Null: there is none. */
async function storedSettings(user: TestUser): Promise<StoredSettings | null> {
  const { data, error } = await server
    .from('user_settings')
    .select('onboarding_completed_at, base_currency, ars_rate_type, reconversion_status')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) throw error;
  return (
    data && {
      completedAt: instant(data.onboarding_completed_at),
      baseCurrency: data.base_currency,
      rateType: data.ars_rate_type,
      reconversionStatus: data.reconversion_status,
    }
  );
}

async function settingsRow(user: TestUser, completedAt: string | null): Promise<void> {
  const { error } = await server
    .from('user_settings')
    .insert({ user_id: user.id, ars_rate_type: 'blue', onboarding_completed_at: completedAt });
  if (error) throw error;
}

async function ownAi(user: TestUser, status: 'valid' | 'invalid'): Promise<void> {
  const credential: NewCredential = {
    user_id: user.id,
    provider: 'anthropic',
    model: 'a-model',
    key_ciphertext: 'v1.never-leaves-the-server',
    key_last4: 'a1b2',
    status,
    validated_at: FIRST,
  };
  const { error } = await server.from('user_ai_credentials').insert(credential);
  if (error) throw error;
}

describe('user_settings.onboarding_completed_at', () => {
  it('is read by its owner, on their own row only', async () => {
    await settingsRow(alice, FIRST);
    await settingsRow(bob, LATER);

    const own = await readOwnCompletion(alice.client);
    const others = await alice.client
      .from('user_settings')
      .select('onboarding_completed_at')
      .eq('user_id', bob.id);

    expect(own.ok && instant(own.value)).toBe(FIRST);
    expect(others).toMatchObject({ error: null, data: [] });
    const bobs = await readOwnCompletion(bob.client);
    expect(bobs.ok && instant(bobs.value)).toBe(LATER);
  });

  it('is pending for whoever has no row, or a row without a date', async () => {
    await settingsRow(bob, null);

    expect(await readOwnCompletion(alice.client)).toEqual(ok(null));
    expect(await readOwnCompletion(bob.client)).toEqual(ok(null));
  });

  it('is not read by someone who has not signed in', async () => {
    await settingsRow(alice, FIRST);

    const { data, error } = await visitor.from('user_settings').select('onboarding_completed_at');

    expect(error?.code).toBe(DENIED);
    expect(data).toBeNull();
  });

  it('is never written by a person through the API, on their own row or anyone else', async () => {
    await settingsRow(alice, null);
    await settingsRow(bob, null);

    const updates = await Promise.all(
      [alice, bob].map((owner) =>
        alice.client
          .from('user_settings')
          .update({ onboarding_completed_at: LATER })
          .eq('user_id', owner.id),
      ),
    );
    const upserted = await alice.client
      .from('user_settings')
      .upsert({ user_id: alice.id, onboarding_completed_at: LATER }, { onConflict: 'user_id' });

    for (const { error } of [...updates, upserted]) expect(error?.code).toBe(DENIED);
    expect((await storedSettings(alice))?.completedAt).toBeNull();
    expect((await storedSettings(bob))?.completedAt).toBeNull();
  });

  it('is never inserted by a person through the API, for themselves or anyone else', async () => {
    const inserts = await Promise.all(
      [alice, bob].map((owner) =>
        alice.client
          .from('user_settings')
          .insert({ user_id: owner.id, onboarding_completed_at: LATER }),
      ),
    );

    for (const { error } of inserts) expect(error?.code).toBe(DENIED);
    expect(await storedSettings(alice)).toBeNull();
    expect(await storedSettings(bob)).toBeNull();
  });

  it('still lets a person create their row and change its rate type, as the app does', async () => {
    const inserted = await alice.client
      .from('user_settings')
      .insert({ user_id: alice.id, ars_rate_type: 'bolsa' });
    const updated = await alice.client
      .from('user_settings')
      .update({ ars_rate_type: 'tarjeta', updated_at: LATER })
      .eq('user_id', alice.id);

    expect([inserted.error, updated.error]).toEqual([null, null]);
    expect(await storedSettings(alice)).toMatchObject({ rateType: 'tarjeta', completedAt: null });
  });
});

describe('completeOnboarding', () => {
  it('creates the missing row with the defaults of the table', async () => {
    expect(await completeOnboarding(server, alice.id, FIRST)).toEqual(ok('completed'));

    expect(await storedSettings(alice)).toEqual({
      completedAt: FIRST,
      baseCurrency: 'ARS',
      rateType: 'oficial',
      reconversionStatus: 'idle',
    });
    expect(await storedSettings(bob)).toBeNull();
  });

  it('dates a row that has none and leaves the rest of it', async () => {
    await settingsRow(alice, null);

    expect(await completeOnboarding(server, alice.id, FIRST)).toEqual(ok('completed'));

    expect(await storedSettings(alice)).toMatchObject({ completedAt: FIRST, rateType: 'blue' });
  });

  it('keeps the first date', async () => {
    await completeOnboarding(server, alice.id, FIRST);

    expect(await completeOnboarding(server, alice.id, LATER)).toEqual(ok('completed'));

    expect((await storedSettings(alice))?.completedAt).toBe(FIRST);
  });

  it('keeps one date when two completions race', async () => {
    const both = await Promise.all([
      completeOnboarding(server, alice.id, FIRST),
      completeOnboarding(server, alice.id, LATER),
    ]);

    expect(both).toEqual([ok('completed'), ok('completed')]);
    expect([FIRST, LATER]).toContain((await storedSettings(alice))?.completedAt);
  });
});

describe('the onboarding routes, with real clients', () => {
  function handlersAs(user: TestUser, now: string): ReturnType<typeof onboardingHandlers> {
    return onboardingHandlers(
      () => onboardingStepsOf({ person: user.client, server: () => server }),
      () => new Date(now),
    );
  }

  async function completeAs(user: TestUser, now: string): Promise<number> {
    const response = await handlersAs(user, now).complete(new NextRequest(ROUTE, { method: 'POST' }));
    return response.status;
  }

  async function statusOf(user: TestUser): Promise<object> {
    return (await handlersAs(user, LATER).GET()).json();
  }

  it('refuse a free person without a valid own AI, and write nothing', async () => {
    expect(await completeAs(alice, FIRST)).toBe(409);
    await ownAi(alice, 'invalid');
    expect(await completeAs(alice, FIRST)).toBe(409);

    expect(await storedSettings(alice)).toBeNull();
    expect(await statusOf(alice)).toEqual({ ok: true, value: { completed: false, aiIncluded: false } });
  });

  it('complete it for a free person with a valid key, and keep the first date', async () => {
    await ownAi(alice, 'valid');

    expect(await completeAs(alice, FIRST)).toBe(200);
    expect(await completeAs(alice, LATER)).toBe(200);

    expect((await storedSettings(alice))?.completedAt).toBe(FIRST);
    expect(await storedSettings(bob)).toBeNull();
    expect(await statusOf(alice)).toEqual({ ok: true, value: { completed: true, aiIncluded: false } });
  });

  it('complete it for a premium person without an own AI', async () => {
    const { error } = await server.auth.admin.updateUserById(bob.id, {
      app_metadata: { role: 'premium' },
    });
    if (error) throw error;

    expect(await completeAs(bob, FIRST)).toBe(200);

    expect((await storedSettings(bob))?.completedAt).toBe(FIRST);
    expect(await statusOf(bob)).toEqual({ ok: true, value: { completed: true, aiIncluded: true } });
  });
});
