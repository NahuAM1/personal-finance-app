import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { completeOnboarding } from '@/lib/onboarding/onboarding-store';
import { createAdminClient, createTestUser, deleteTestUser } from '@/lib/testing/supabase-local';
import type { TestUser } from '@/lib/testing/supabase-local';
import { middleware } from '@/middleware';
import type { LocalStack } from '@/scripts/local-supabase';
import type { Database } from '@/types/database';

// The real middleware.ts, in this process, against the local stack: a browser's session cookie
// goes in, and what comes out is what the browser would get. lib/onboarding/onboarding-gate.test.ts
// decides each case without a network; this proves the wiring: the session, the read of the
// person's own row with their token, and the refreshed cookies on a redirect.

const APP = 'http://localhost:3000';
const COOKIE_PREFIX = 'base64-';
const FIRST = '2026-12-01T10:00:00.000Z';

let stack: LocalStack;
let server: SupabaseClient<Database>;
/** Signed in, onboarding pending: no row in user_settings. */
let pending: TestUser;
/** Signed in, onboarding completed. */
let completed: TestUser;

beforeAll(async () => {
  stack = inject('localStack');
  // What the middleware reads to reach Supabase, as `next dev` would give it.
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', stack.apiUrl);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', stack.publishableKey);
  server = createAdminClient(stack);
  pending = await createTestUser(stack);
  completed = await createTestUser(stack);
  const done = await completeOnboarding(server, completed.id, FIRST);
  if (!done.ok) throw new Error('could not complete the onboarding of the test user');
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await deleteTestUser(stack, pending);
  await deleteTestUser(stack, completed);
});

interface Cookie {
  name: string;
  value: string;
}

/** The session of a stored cookie, as @supabase/ssr writes it. */
interface StoredSession {
  access_token: string;
  refresh_token: string;
  expires_at: number;
}

/** The cookies that signing in through @supabase/ssr leaves in a browser. */
async function signedInCookies(user: TestUser): Promise<Cookie[]> {
  const jar = new Map<string, string>();
  const client = createServerClient<Database>(stack.apiUrl, stack.publishableKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => {
        for (const { name, value } of cookies) {
          if (value === '') jar.delete(name);
          else jar.set(name, value);
        }
      },
    },
  });
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error) throw error;
  return [...jar].map(([name, value]) => ({ name, value }));
}

function isSessionCookie(name: string): boolean {
  return /^sb-.+-auth-token(\.\d+)?$/.test(name);
}

/** The session that the session cookies hold, joined from their chunks. */
function sessionOf(cookies: readonly Cookie[]): StoredSession {
  const chunks = cookies
    .filter(({ name, value }) => isSessionCookie(name) && value !== '')
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  const joined = chunks.map(({ value }) => value).join('');
  if (!joined.startsWith(COOKIE_PREFIX)) throw new Error('not a session cookie of @supabase/ssr');
  return JSON.parse(Buffer.from(joined.slice(COOKIE_PREFIX.length), 'base64url').toString('utf8'));
}

/** The cookies again, with the session changed, in one cookie: what the middleware reads joins chunks. */
function withSession(cookies: readonly Cookie[], change: Partial<StoredSession>): Cookie[] {
  const session = { ...sessionOf(cookies), ...change };
  const name = cookies.find(({ name: each }) => isSessionCookie(each))?.name.replace(/\.\d+$/, '') ?? '';
  const value = `${COOKIE_PREFIX}${Buffer.from(JSON.stringify(session), 'utf8').toString('base64url')}`;
  return [...cookies.filter(({ name: each }) => !isSessionCookie(each)), { name, value }];
}

async function visit(path: string, cookies: readonly Cookie[]): Promise<Response> {
  const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
  return middleware(new NextRequest(`${APP}${path}`, { headers: { cookie } }));
}

/** Whether the middleware let the request go on to the page. */
function passed(response: Response): boolean {
  return response.headers.get('x-middleware-next') === '1' && response.headers.get('location') === null;
}

function setCookies(response: Response): Cookie[] {
  return response.headers.getSetCookie().map((line) => {
    const [pair = ''] = line.split(';');
    const at = pair.indexOf('=');
    return { name: pair.slice(0, at), value: decodeURIComponent(pair.slice(at + 1)) };
  });
}

describe('middleware, with a real session against the local stack', () => {
  it('sends a pending person from / to /onboarding, with the refreshed session on the redirect', async () => {
    const cookies = await signedInCookies(pending);
    const before = sessionOf(cookies);
    // The access token has run out: the middleware refreshes the session before it reads.
    const expired = withSession(cookies, { expires_at: Math.floor(Date.now() / 1000) - 60 });

    const response = await visit('/', expired);

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`${APP}/onboarding`);
    const after = sessionOf(setCookies(response));
    expect(after.access_token).not.toBe(before.access_token);
    expect(after.refresh_token).not.toBe(before.refresh_token);
    expect(after.expires_at).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  it('lets a pending person see /onboarding', async () => {
    expect(passed(await visit('/onboarding', await signedInCookies(pending)))).toBe(true);
  });

  it('sends a person who completed it from /onboarding to /', async () => {
    const response = await visit('/onboarding', await signedInCookies(completed));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`${APP}/`);
  });

  it('lets a person who completed it see /', async () => {
    expect(passed(await visit('/', await signedInCookies(completed)))).toBe(true);
  });

  it('lets the request through when the database rejects the token, and the page decides', async () => {
    const cookies = await signedInCookies(pending);
    const { access_token: token } = sessionOf(cookies);
    const forged = `${token.slice(0, -6)}${token.slice(-6) === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA'}`;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await visit('/', withSession(cookies, { access_token: forged }));

    expect(passed(response)).toBe(true);
    // It did read, as the person, and the database said no: the gate let the person through.
    expect(logged).toHaveBeenCalledWith('Onboarding: the database did not do it', {
      operation: 'read the onboarding',
      code: expect.any(String),
    });
    logged.mockRestore();
  });

  it('never moves who has not signed in', async () => {
    expect(passed(await visit('/', []))).toBe(true);
    expect(passed(await visit('/onboarding', []))).toBe(true);
  });
});
