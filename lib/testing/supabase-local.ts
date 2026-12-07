import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LocalStack } from '@/scripts/local-supabase';
import type { Database } from '@/types/database';

// Helpers for integration tests. They only ever reach the local stack.

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } };

/** A client with the secret key: it bypasses row level security. */
export function createAdminClient(stack: LocalStack): SupabaseClient<Database> {
  return createClient<Database>(stack.apiUrl, stack.secretKey, NO_SESSION);
}

/** A signed-out client with the publishable key, as a visitor's browser has. */
export function createAnonClient(stack: LocalStack): SupabaseClient<Database> {
  return createClient<Database>(stack.apiUrl, stack.publishableKey, NO_SESSION);
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  client: SupabaseClient<Database>;
}

/** Creates a confirmed user and returns a client signed in as that user. */
export async function createTestUser(stack: LocalStack): Promise<TestUser> {
  const email = `test-${randomUUID()}@example.test`;
  const password = `Pw-${randomUUID()}`;

  const { data, error } = await createAdminClient(stack).auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;

  const client = createAnonClient(stack);
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;

  return { id: data.user.id, email, password, client };
}

export async function deleteTestUser(stack: LocalStack, user: TestUser): Promise<void> {
  const { error } = await createAdminClient(stack).auth.admin.deleteUser(user.id);
  if (error) throw error;
}
