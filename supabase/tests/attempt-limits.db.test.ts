import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { withinLimit } from "@/lib/attempt-limits";
import { connectLocalDb } from "@/lib/testing/local-db";
import type { LocalDb } from "@/lib/testing/local-db";
import {
  createAdminClient,
  createAnonClient,
  createTestUser,
  deleteTestUser,
} from "@/lib/testing/supabase-local";
import type { TestUser } from "@/lib/testing/supabase-local";
import type { LocalStack } from "@/scripts/local-supabase";
import type { Database } from "@/types/database";

// Ported from AUREN's supabase/tests/attempts.db.test.ts, with the limit of the key checks of
// this app (lib/attempt-limits.ts) against the real function.

const DENIED = "42501";
const NO_SCHEMA = "PGRST106";
const FUNCTION = "public.take_attempt(text, integer, integer)";
const TABLE = "private.attempts";
/** Of lib/attempt-limits.ts. */
const KEY_CHECKS = 10;

let stack: LocalStack;
/** The server side of the app: the secret key. */
let server: SupabaseClient<Database>;
let visitor: SupabaseClient<Database>;
let alice: TestUser;
let bob: TestUser;
/** The local database, as `postgres`. */
let db: LocalDb;

beforeAll(async () => {
  stack = inject("localStack");
  server = createAdminClient(stack);
  visitor = createAnonClient(stack);
  alice = await createTestUser(stack);
  bob = await createTestUser(stack);
  db = connectLocalDb(stack.dbUrl);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await deleteTestUser(stack, alice);
  await deleteTestUser(stack, bob);
  await db.end();
});

async function take(key: string, limit: number, seconds = 60): Promise<boolean> {
  const { data, error } = await server.rpc("take_attempt", {
    attempt_key: key,
    max_attempts: limit,
    window_seconds: seconds,
  });
  if (error) throw error;
  return data === true;
}

async function rowsOf(statement: string): Promise<string[]> {
  return (await db.run(statement)).split(/\r?\n/).filter((line) => line !== "");
}

describe("take_attempt", () => {
  it("allows up to the limit and refuses what comes after", async () => {
    const key = randomUUID();
    const answers: boolean[] = [];
    for (let i = 0; i < 5; i += 1) answers.push(await take(key, 3));

    expect(answers).toEqual([true, true, true, false, false]);
  });

  it("counts every key apart", async () => {
    const [one, other] = [randomUUID(), randomUUID()];
    expect([await take(one, 1), await take(one, 1), await take(other, 1)]).toEqual([true, false, true]);
  });

  it("starts again when the window ends, and not before", async () => {
    const key = randomUUID();
    expect(await take(key, 1, 1)).toBe(true);
    expect(await take(key, 1, 1)).toBe(false);
    await wait(1_200);
    expect(await take(key, 1, 1)).toBe(true);
  });

  it("does not let someone who insists push their window forward", async () => {
    const key = randomUUID();
    await take(key, 1, 2);
    const started = Date.now();
    while (Date.now() - started < 1_500) await take(key, 1, 2);
    await wait(800);

    expect(await take(key, 1, 2)).toBe(true);
  });

  it("holds when many ask at once", async () => {
    const key = randomUUID();
    const answers = await Promise.all(Array.from({ length: 25 }, () => take(key, 10)));

    expect(answers.filter(Boolean)).toHaveLength(10);
  });

  it.each([
    ["a limit of none", { max_attempts: 0 }],
    ["a window of none", { window_seconds: 0 }],
    ["an empty key", { attempt_key: "" }],
    ["a key too long to be one", { attempt_key: "x".repeat(129) }],
    ["a limit that never ends", { max_attempts: 2_147_483_647 }],
    ["a window longer than a day", { window_seconds: 86_401 }],
  ])("refuses %s", async (_, change) => {
    const { error } = await server.rpc("take_attempt", {
      attempt_key: randomUUID(),
      max_attempts: 1,
      window_seconds: 60,
      ...change,
    });
    expect(error).not.toBeNull();
  });

  it.each(["attempt_key", "max_attempts", "window_seconds"])("refuses no %s", async (name) => {
    const body = { attempt_key: randomUUID(), max_attempts: 1, window_seconds: 60, [name]: null };
    const response = await fetch(`${stack.apiUrl}/rest/v1/rpc/take_attempt`, {
      method: "POST",
      headers: { apikey: stack.secretKey, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(response.ok).toBe(false);
  });

  it("is only for the server: not for a visitor nor for a person", async () => {
    for (const client of [visitor, alice.client]) {
      const { error } = await client.rpc("take_attempt", {
        attempt_key: randomUUID(),
        max_attempts: 1,
        window_seconds: 60,
      });
      expect(error?.code).toBe(DENIED);
    }
  });

  it("is granted to the server only, runs as its caller, and with an empty search_path", async () => {
    const may = (role: string): Promise<string> =>
      db.run(`select has_function_privilege('${role}', '${FUNCTION}', 'execute');`);
    expect(await Promise.all(["public", "anon", "authenticated", "service_role"].map(may))).toEqual([
      "f",
      "f",
      "f",
      "t",
    ]);
    expect(
      await db.run(
        `select prosecdef || ' ' || array_to_string(proconfig, ',') from pg_catalog.pg_proc where oid = '${FUNCTION}'::regprocedure;`,
      ),
    ).toBe('false search_path=""');
  });

  it("keeps the attempts where only the server reaches them, with RLS and no policy", async () => {
    const [rls, policies] = await rowsOf(
      `select relrowsecurity from pg_catalog.pg_class where oid = '${TABLE}'::regclass;
       select count(*) from pg_catalog.pg_policy where polrelid = '${TABLE}'::regclass;`,
    );
    expect([rls, policies]).toEqual(["t", "0"]);

    const grantees = await rowsOf(
      `select distinct grantee from information_schema.role_table_grants
       where table_schema = 'private' and table_name = 'attempts' and grantee <> 'postgres'
       union select distinct grantee from information_schema.column_privileges
       where table_schema = 'private' and table_name = 'attempts' and grantee <> 'postgres';`,
    );
    expect(grantees).toEqual(["service_role"]);

    for (const apikey of [stack.publishableKey, stack.secretKey]) {
      const response = await fetch(`${stack.apiUrl}/rest/v1/attempts`, {
        headers: { apikey, "accept-profile": "private" },
      });
      expect((await response.json()).code).toBe(NO_SCHEMA);
    }
  });
});

describe("the limit of the key checks", () => {
  it("allows each person 10 checks, and then refuses theirs only", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", stack.secretKey);
    const answers: boolean[] = [];
    for (let i = 0; i <= KEY_CHECKS; i += 1) answers.push(await withinLimit(server, "key_check", alice.id));

    expect(answers).toEqual([...Array<boolean>(KEY_CHECKS).fill(true), false]);
    expect(await withinLimit(server, "key_check", bob.id)).toBe(true);
  });

  it("stores nobody: neither the id of the person nor anything else of them", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", stack.secretKey);
    await withinLimit(server, "key_check", bob.id);

    const keys = await rowsOf(`select key from ${TABLE};`);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(key).not.toContain(alice.id);
      expect(key).not.toContain(bob.id);
    }
  });
});
