import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

// Ported from AUREN's supabase/tests/onboarding-data.db.test.ts ("user_ai_credentials").

type CredentialsTable = Database['public']['Tables']['user_ai_credentials'];
type Credential = CredentialsTable['Row'];
type NewCredential = CredentialsTable['Insert'];
type CredentialChange = CredentialsTable['Update'];

const DENIED = '42501';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const PAST = '2020-01-01T00:00:00+00:00';
const CIPHERTEXT = 'v1.never-leaves-the-server';
const READABLE = 'provider, model, base_url, key_last4, status, validated_at';

let stack: LocalStack;
/** The server side of the app: the secret key, which skips row level security. */
let server: SupabaseClient<Database>;
/** Someone who has not signed in. */
let visitor: SupabaseClient<Database>;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  stack = readLocalStack();
  server = createAdminClient(stack);
  visitor = createAnonClient(stack);
  alice = await createTestUser(stack);
  bob = await createTestUser(stack);
});

// Deleting a user cascades to their credentials.
afterAll(async () => {
  await deleteTestUser(stack, alice);
  await deleteTestUser(stack, bob);
});

function credential(user: TestUser, changes: Partial<NewCredential> = {}): NewCredential {
  return {
    user_id: user.id,
    provider: 'anthropic',
    model: 'a-model',
    key_ciphertext: CIPHERTEXT,
    key_last4: 'a1b2',
    status: 'valid',
    validated_at: PAST,
    ...changes,
  };
}

async function storedCredentials(userId: string): Promise<Credential[]> {
  const { data, error } = await server
    .from('user_ai_credentials')
    .select('*')
    .eq('user_id', userId);
  if (error) throw error;
  return data;
}

interface RestCall {
  path: string;
  method?: string;
  headers?: { [name: string]: string };
  body?: string;
}

interface RestAnswer {
  ok: boolean;
  body: string;
}

/** A request with this person's session that the typed client cannot express. */
async function callApi(user: TestUser, call: RestCall): Promise<RestAnswer> {
  const { data } = await user.client.auth.getSession();
  const response = await fetch(`${stack.apiUrl}${call.path}`, {
    method: call.method ?? 'GET',
    headers: {
      apikey: stack.publishableKey,
      Authorization: `Bearer ${data.session?.access_token ?? ''}`,
      'Content-Type': 'application/json',
      ...call.headers,
    },
    body: call.body ?? null,
  });
  return { ok: response.ok, body: await response.text() };
}

describe('user_ai_credentials', () => {
  beforeEach(async () => {
    await server.from('user_ai_credentials').delete().in('user_id', [alice.id, bob.id]);
    const { error } = await server
      .from('user_ai_credentials')
      .insert([credential(alice), credential(bob, { key_last4: 'b0b0' })]);
    if (error) throw error;
  });

  it('show their owner everything but the key', async () => {
    const { data, error } = await alice.client.from('user_ai_credentials').select(READABLE);

    expect(error).toBeNull();
    expect(data).toEqual([
      {
        provider: 'anthropic',
        model: 'a-model',
        base_url: null,
        key_last4: 'a1b2',
        status: 'valid',
        validated_at: PAST,
      },
    ]);
  });

  it.each([
    ['', DENIED],
    ['select=*', DENIED],
    ['select=key_ciphertext', DENIED],
    ['select=provider,key_ciphertext', DENIED],
    ['select=harmless:key_ciphertext', DENIED],
    ['select=key_ciphertext::text', DENIED],
    ['select=provider&key_ciphertext=like.v1*', DENIED],
    ['select=provider&or=(key_ciphertext.gt.a,provider.eq.x)', DENIED],
    ['select=provider&order=key_ciphertext', DENIED],
    // Aggregates are off in the Data API.
    ['select=key_ciphertext.max()', 'PGRST123'],
  ])('never show the ciphertext through ?%s', async (query, code) => {
    const answer = await callApi(alice, { path: `/rest/v1/user_ai_credentials?${query}` });

    expect(answer.ok).toBe(false);
    expect(answer.body).toContain(`"code":"${code}"`);
    expect(answer.body).not.toContain(CIPHERTEXT);
  });

  it.each(['expense_plans', 'user_settings'])('are not embedded in %s', async (table) => {
    const answer = await callApi(alice, {
      path: `/rest/v1/${table}?select=*,user_ai_credentials(key_ciphertext)`,
    });

    expect(answer.ok).toBe(false);
    expect(answer.body).not.toContain(CIPHERTEXT);
  });

  it('are not reached through another schema or GraphQL', async () => {
    const otherSchema = await callApi(alice, {
      path: '/rest/v1/user_ai_credentials',
      headers: { 'Accept-Profile': 'private' },
    });
    expect(otherSchema.ok).toBe(false);
    expect(otherSchema.body).not.toContain(CIPHERTEXT);

    const query = '{ userAiCredentialsCollection { edges { node { keyCiphertext } } } }';
    const graphql = await callApi(alice, {
      path: '/graphql/v1',
      method: 'POST',
      body: JSON.stringify({ query }),
    });
    expect(graphql.body).not.toContain(CIPHERTEXT);
  });

  it('are not written by their owner, in any column', async () => {
    const before = await storedCredentials(alice.id);
    const changes: CredentialChange[] = [
      { user_id: bob.id },
      { provider: 'openai' },
      { model: 'other' },
      { base_url: 'https://evil.example' },
      { key_ciphertext: 'other' },
      { key_last4: '0000' },
      { status: 'invalid' },
      { validated_at: new Date().toISOString() },
      { created_at: PAST },
      { updated_at: PAST },
    ];
    for (const change of changes) {
      const { error } = await alice.client
        .from('user_ai_credentials')
        .update(change)
        .eq('provider', 'anthropic');
      expect(error?.code).toBe(DENIED);
    }
    const upserted = await alice.client
      .from('user_ai_credentials')
      .upsert(credential(alice, { status: 'invalid' }), { onConflict: 'user_id' });
    const deleted = await alice.client
      .from('user_ai_credentials')
      .delete()
      .eq('provider', 'anthropic');

    expect(upserted.error?.code).toBe(DENIED);
    expect(deleted.error?.code).toBe(DENIED);
    expect(await storedCredentials(alice.id)).toEqual(before);
  });

  it('are not created by a person, for themselves or for someone else', async () => {
    await server.from('user_ai_credentials').delete().in('user_id', [alice.id, bob.id]);

    for (const owner of [alice, bob]) {
      const { error } = await alice.client.from('user_ai_credentials').insert(credential(owner));
      expect(error?.code).toBe(DENIED);
      expect(await storedCredentials(owner.id)).toEqual([]);
    }
  });

  it('are neither read, changed nor deleted by anyone else', async () => {
    const seenByAlice = await alice.client.from('user_ai_credentials').select('key_last4');
    const seenByBob = await bob.client.from('user_ai_credentials').select('key_last4');
    expect(seenByAlice.error).toBeNull();
    expect(seenByAlice.data).toEqual([{ key_last4: 'a1b2' }]);
    expect(seenByBob.error).toBeNull();
    expect(seenByBob.data).toEqual([{ key_last4: 'b0b0' }]);

    const aliceBefore = await storedCredentials(alice.id);
    const bobBefore = await storedCredentials(bob.id);
    for (const [client, target] of [
      [alice.client, 'b0b0'],
      [bob.client, 'a1b2'],
    ] as const) {
      const changed = await client
        .from('user_ai_credentials')
        .update({ status: 'invalid' })
        .eq('key_last4', target);
      const deleted = await client.from('user_ai_credentials').delete().eq('key_last4', target);
      expect(changed.error?.code).toBe(DENIED);
      expect(deleted.error?.code).toBe(DENIED);
    }
    expect(await storedCredentials(alice.id)).toEqual(aliceBefore);
    expect(await storedCredentials(bob.id)).toEqual(bobBefore);
  });

  it('show nothing to a person without a key', async () => {
    await server.from('user_ai_credentials').delete().eq('user_id', bob.id);

    const { data, error } = await bob.client.from('user_ai_credentials').select(READABLE);

    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it('are closed to signed-out visitors', async () => {
    await server.from('user_ai_credentials').delete().eq('user_id', bob.id);
    const before = await storedCredentials(alice.id);
    const read = await visitor.from('user_ai_credentials').select('provider');
    const attempts = [
      read,
      await visitor.from('user_ai_credentials').insert(credential(bob)),
      await visitor.from('user_ai_credentials').update({ status: 'invalid' }).eq('status', 'valid'),
      await visitor.from('user_ai_credentials').delete().eq('status', 'valid'),
    ];

    expect(read.data).toBeNull();
    expect(new Set(attempts.map(({ error }) => error?.code))).toEqual(new Set([DENIED]));
    expect(await storedCredentials(alice.id)).toEqual(before);
    expect(await storedCredentials(bob.id)).toEqual([]);
  });

  it('exist once per person', async () => {
    const { error } = await server
      .from('user_ai_credentials')
      .insert(credential(alice, { provider: 'openai' }));

    expect(error?.code).toBe(UNIQUE_VIOLATION);
    expect(await storedCredentials(alice.id)).toMatchObject([{ provider: 'anthropic' }]);
  });

  const accepted: CredentialChange[] = [
    { provider: 'anthropic' },
    { provider: 'openai' },
    { provider: 'google' },
    { provider: 'deepseek' },
    { provider: 'openai_compatible', base_url: 'https://api.example.com/v1' },
    { status: 'valid' },
    { status: 'invalid' },
    { key_last4: 'wxyz' },
  ];
  it.each(accepted)('accept %j from the server', async (change) => {
    const { error } = await server
      .from('user_ai_credentials')
      .update(change)
      .eq('user_id', alice.id);

    expect(error).toBeNull();
    expect(await storedCredentials(alice.id)).toMatchObject([change]);
  });

  const rejected: CredentialChange[] = [
    { provider: 'other', base_url: 'https://api.example.com/v1' },
    { provider: 'openai_compatible' },
    { provider: 'openai_compatible', base_url: '' },
    { provider: 'openai_compatible', base_url: 'https://' },
    { provider: 'openai_compatible', base_url: 'http://api.example.com/v1' },
    { provider: 'openai_compatible', base_url: 'ftp://api.example.com' },
    { provider: 'openai_compatible', base_url: ' https://api.example.com' },
    { provider: 'openai_compatible', base_url: 'https://api.example.com/a b' },
    { provider: 'openai_compatible', base_url: 'https://api.example.com\n' },
    { provider: 'anthropic', base_url: 'https://api.example.com/v1' },
    { status: 'pending' },
    { key_last4: 'xyz' },
    { key_last4: 'vwxyz' },
  ];
  it.each(rejected)('reject %j from the server', async (change) => {
    const before = await storedCredentials(alice.id);
    const { error } = await server
      .from('user_ai_credentials')
      .update(change)
      .eq('user_id', alice.id);

    expect(error?.code).toBe(CHECK_VIOLATION);
    expect(await storedCredentials(alice.id)).toEqual(before);
  });

  it('limit the length of the model, the encrypted key and the URL', async () => {
    const custom = (length: number): CredentialChange => ({
      provider: 'openai_compatible',
      base_url: 'https://'.padEnd(length, 'x'),
    });
    const fits: CredentialChange[] = [
      { model: 'x' },
      { model: 'x'.repeat(200) },
      { key_ciphertext: 'x' },
      { key_ciphertext: 'x'.repeat(4096) },
      custom(2048),
    ];
    const doesNotFit: CredentialChange[] = [
      { model: '' },
      { model: 'x'.repeat(201) },
      { key_ciphertext: '' },
      { key_ciphertext: 'x'.repeat(4097) },
      custom(2049),
    ];
    for (const change of fits) {
      const { error } = await server
        .from('user_ai_credentials')
        .update(change)
        .eq('user_id', alice.id);
      expect(error).toBeNull();
      expect(await storedCredentials(alice.id)).toMatchObject([change]);
    }
    const before = await storedCredentials(alice.id);
    for (const change of doesNotFit) {
      const { error } = await server
        .from('user_ai_credentials')
        .update(change)
        .eq('user_id', alice.id);
      expect(error?.code).toBe(CHECK_VIOLATION);
    }
    expect(await storedCredentials(alice.id)).toEqual(before);
  });

  it('keep updated_at current', async () => {
    const [before] = await storedCredentials(alice.id);
    await server.from('user_ai_credentials').update({ status: 'invalid' }).eq('user_id', alice.id);
    const [after] = await storedCredentials(alice.id);

    expect(Date.parse(after?.updated_at ?? '')).toBeGreaterThan(
      Date.parse(before?.updated_at ?? ''),
    );
    expect(after?.created_at).toBe(before?.created_at);
  });
});

describe('deleting a user', () => {
  it('deletes their credentials, and nobody else', async () => {
    const leaver = await createTestUser(stack);
    for (const user of [leaver, bob]) {
      const { error } = await server
        .from('user_ai_credentials')
        .upsert(credential(user, { provider: 'openai', model: 'm', key_ciphertext: 'c' }));
      expect(error).toBeNull();
    }

    await deleteTestUser(stack, leaver);

    expect(await storedCredentials(leaver.id)).toEqual([]);
    expect(await storedCredentials(bob.id)).toHaveLength(1);
  });
});
