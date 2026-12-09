import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { z } from "zod";
import type { AppAi } from "@/lib/ai/app-ai";
import { createAppAiUses, reservationMicros } from "@/lib/ai/app-ai-use";
import type { AppAiUse } from "@/lib/ai/app-ai-use";
import type { JsonValue } from "@/lib/ai/chat-message";
import type { ChatStep, ChatStepFailure, LlmUsage } from "@/lib/ai/llm-port";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import { connectLocalDb, localDbUrlAs } from "@/lib/testing/local-db";
import type { LocalDb, LocalSession } from "@/lib/testing/local-db";
import {
  createAdminClient,
  createAnonClient,
  createTestUser,
  deleteTestUser,
} from "@/lib/testing/supabase-local";
import type { TestUser } from "@/lib/testing/supabase-local";
import type { LocalStack } from "@/scripts/local-supabase";
import type { Database } from "@/types/database";

// Ported from AUREN's supabase/tests/auren-ai.db.test.ts. Not ported, with what they test:
// the time zone of each profile (this app counts the days of Argentina), the summaries,
// reviews and focus of AUREN (this app has only the chat), and the ids of its messages
// (the `messages` table comes with T8).

type UsageInsert = Database["public"]["Tables"]["ai_usage"]["Insert"];

const DENIED = "42501";
const INVALID_PARAMETER = "22023";
const CHECK_VIOLATION = "23514";
const NOT_NULL_VIOLATION = "23502";
const NO_SCHEMA = "PGRST106";

const PER_DAY = 100;
const RESERVE = 1_000;
const MONTH_LIMIT = 1_000_000_000;
/** The largest amount: a million dollars. */
const MOST = 1_000_000_000_000;
/** Where the days of this app are counted. */
const APP_ZONE = "America/Argentina/Buenos_Aires";

/** The uses of the app's AI besides the chat. */
const FEATURES = ["receipt_scan", "dictation", "shopping_recommendations"] as const;

/** The tables of a person. */
const PERSONAL = ["private.app_ai_days", "private.app_ai_messages"];
/** The ones with nobody in them. */
const IMPERSONAL = ["private.app_ai_months", "private.app_ai_reservations"];
const TABLES = [...PERSONAL, ...IMPERSONAL];

let stack: LocalStack;
/** The server side of the app: the secret key, which skips RLS. */
let server: SupabaseClient<Database>;
let visitor: SupabaseClient<Database>;
let alice: TestUser;
let bob: TestUser;
/** People of one test, who never sign in: the sign-ins of the local stack are limited. */
const people = new Set<string>();

/** The local database, as `postgres`: one connection for the whole file. */
let db: LocalDb;
/**
 * As who may change what the planner believes. This stack asks it for the password of
 * every local Supabase stack, which is not a secret.
 */
let owner: LocalDb;

/** What no API role can ask, straight to the local database. */
function sql(statements: string): Promise<string> {
  return db.run(statements);
}

async function rowsOf(statement: string): Promise<string[]> {
  return (await sql(statement)).split(/\r?\n/).filter((line) => line !== "");
}

/** After it, the next claim of a session is one of those that clean up. */
const CLEANS_NEXT = `do $$ begin
  for n in 0..100000 loop
    perform pg_catalog.setseed(n / 100000.0);
    if pg_catalog.random() < 0.01 then
      perform pg_catalog.setseed(n / 100000.0);
      return;
    end if;
  end loop;
end $$;`;

/** And after this one it is not: it is left to chance otherwise, once in a hundred. */
const KEEPS_NEXT = "do $$ begin perform pg_catalog.setseed(0.5); end $$;";

const transactions = new Set<LocalSession>();

interface OpenTransaction {
  /** The first that it answers. */
  answer: Promise<string>;
  /** What it answers next. */
  ask: (statements: string) => Promise<string>;
  /** Ends it, with what is left to do. */
  finish: (statements: string) => Promise<void>;
}

/** What a session answers, or the error that it answers instead. */
function said(answer: Promise<string>): Promise<string> {
  return answer.catch((error: Error) => `error: ${error.message}`);
}

/** A transaction that stays open, as one of somebody else, on a connection of its own. */
function open(statements: string): OpenTransaction {
  const session = db.reserve().then((reserved) => {
    transactions.add(reserved);
    return reserved;
  });
  return {
    answer: said(session.then((reserved) => reserved.run(`begin; ${statements}`))),
    ask: (more): Promise<string> => said(session.then((reserved) => reserved.run(more))),
    finish: async (last): Promise<void> => {
      const reserved = await session;
      await reserved.run(last);
      reserved.release();
      transactions.delete(reserved);
    },
  };
}

/** How often, and for how long, the database is asked who waits for a lock. */
const LOOK_EVERY_MS = 20;
const LOOK_FOR_MS = 10_000;
/** The statements already found waiting in this test, which are not news. */
const foundWaiting = new Set<string>();

/**
 * What a promise answers, if it is not waiting for somebody else: "still waiting" as soon as
 * a statement that was not waiting before waits for a lock.
 */
async function atOnce(answer: Promise<string>): Promise<string> {
  const until = Date.now() + LOOK_FOR_MS;
  while (Date.now() < until) {
    const answered = await Promise.race([answer, wait(LOOK_EVERY_MS, null)]);
    if (answered !== null) return answered;
    const waiting = (await db.lockWaits()).filter((one) => !foundWaiting.has(one));
    if (waiting.length > 0) {
      for (const one of waiting) foundWaiting.add(one);
      return "still waiting";
    }
  }
  return `neither answered nor waited for a lock in ${LOOK_FOR_MS} ms`;
}

async function changeAccount(userId: string, change: string): Promise<void> {
  await sql(`update auth.users set ${change} where id = '${userId}';`);
}

beforeAll(async () => {
  stack = inject("localStack");
  db = connectLocalDb(stack.dbUrl);
  owner = connectLocalDb(localDbUrlAs(stack.dbUrl, "supabase_admin"));
  server = createAdminClient(stack);
  visitor = createAnonClient(stack);
  alice = await createTestUser(stack);
  bob = await createTestUser(stack);
  for (const user of [alice, bob]) {
    await changeAccount(user.id, `raw_app_meta_data = raw_app_meta_data || '{"role": "premium"}'`);
  }
});

afterAll(async () => {
  for (const user of [alice, bob]) await deleteTestUser(stack, user);
});

// The month is one row of everybody: what a claim answers depends on all that there is in
// it, and it is the one of the clock of the database. Each test needs one that nobody used,
// so they cannot have only their own. What others left is put back at the end, and nobody
// else can use the AI of the app of this database meanwhile: neither the app, nor another
// run of these.
let leftByOthers: [string, string][] = [];

beforeAll(async () => {
  leftByOthers = await Promise.all(
    IMPERSONAL.map(async (table): Promise<[string, string]> => [
      table,
      await sql(`select coalesce(json_agg(kept), '[]') from ${table} as kept;`),
    ]),
  );
});

afterAll(async () => {
  await emptyMonths();
  for (const [table, kept] of leftByOthers) {
    await sql(`insert into ${table} select * from json_populate_recordset(null::${table}, '${kept}');`);
  }
  await Promise.all([db.end(), owner.end()]);
});

async function emptyMonths(): Promise<void> {
  await sql("delete from private.app_ai_reservations; delete from private.app_ai_months;");
}

beforeEach(emptyMonths);

// Whatever a test that failed left open holds locks of the whole stack.
afterEach(async () => {
  for (const session of transactions) {
    await db.terminate(session.pid);
    session.release();
  }
  transactions.clear();
  foundWaiting.clear();
  for (const id of people) await server.auth.admin.deleteUser(id);
  people.clear();
});

async function newPerson(role: string | null = "premium"): Promise<string> {
  const { data, error } = await server.auth.admin.createUser({
    email: `test-${randomUUID()}@example.test`,
    email_confirm: true,
    app_metadata: role === null ? {} : { role },
  });
  if (error) throw error;
  const { id } = data.user;
  people.add(id);
  return id;
}

async function remove(userId: string): Promise<void> {
  const { error } = await server.auth.admin.deleteUser(userId);
  if (error) throw error;
  people.delete(userId);
}

const claimSchema = z.object({ answer: z.string(), token: z.string().nullable() });

type Claim = z.infer<typeof claimSchema>;

interface ClaimOptions {
  use?: string;
  kind?: string;
  perDay?: number;
  monthLimit?: number;
  reserve?: number;
}

async function claim(
  person: string,
  {
    use = randomUUID(),
    kind = "chat",
    perDay = PER_DAY,
    monthLimit = MONTH_LIMIT,
    reserve = RESERVE,
  }: ClaimOptions = {},
): Promise<Claim> {
  const { data, error } = await server
    .rpc("claim_app_ai", {
      person,
      use_id: use,
      use_kind: kind,
      messages_per_day: perDay,
      month_limit_micros: monthLimit,
      reserve_micros: reserve,
    })
    .single();
  if (error) throw error;
  return claimSchema.parse(data);
}

async function answerTo(person: string, options: ClaimOptions = {}): Promise<string> {
  return (await claim(person, options)).answer;
}

/** The right to settle a use that was granted. */
async function granted(person: string, options: ClaimOptions = {}): Promise<string> {
  const { answer, token } = await claim(person, options);
  if (answer !== "granted" || token === null) throw new Error(`It was not granted: ${answer}`);
  return token;
}

/** Null: nobody knows what it cost. */
async function settle(token: string, cost: number | null): Promise<boolean> {
  const { data, error } = await server.rpc("settle_app_ai", {
    claim: token,
    ...(cost === null ? {} : { cost_micros: cost }),
  });
  if (error) throw error;
  return z.boolean().parse(data);
}

function tally(answers: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const answer of answers) counts.set(answer, (counts.get(answer) ?? 0) + 1);
  return counts;
}

/** The month of the app: what is reserved, and what was spent. */
async function month(): Promise<{ reserved: number; spent: number }> {
  const [reserved = 0, spent = 0] = (
    await sql(
      "select coalesce(sum(reserved_micros), 0) || ' ' || coalesce(sum(spent_micros), 0) from private.app_ai_months;",
    )
  )
    .split(" ")
    .map(Number);
  return { reserved, spent };
}

/** The messages of a person that counted, per date. */
function daysOf(person: string): Promise<string[]> {
  return rowsOf(
    `select local_date || ' ' || messages from private.app_ai_days where user_id = '${person}' order by 1;`,
  );
}

/** All the dates of a person together. */
async function countOf(person: string): Promise<number> {
  return Number(
    await sql(`select coalesce(sum(messages), 0) from private.app_ai_days where user_id = '${person}';`),
  );
}

/** Time goes by for a person: what was today is yesterday. */
async function nextDay(person: string): Promise<void> {
  await sql(`update private.app_ai_days set local_date = local_date - 1 where user_id = '${person}';`);
}

/** What day it is in a zone, without asking the database. */
function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
}

interface RestAnswer {
  code: string;
}

/** The code of an error of the API. */
function codeOf(body: JsonValue): string {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return "";
  const code = body["code"];
  return typeof code === "string" ? code : "";
}

/** A request to the API, for what the types do not have. */
async function rest(
  path: string,
  headers: { [name: string]: string },
  body: JsonValue = null,
): Promise<RestAnswer> {
  const response = await fetch(`${stack.apiUrl}/rest/v1/${path}`, {
    method: body === null ? "GET" : "POST",
    headers: { "content-type": "application/json", ...headers },
    body: body === null ? null : JSON.stringify(body),
  });
  const text = await response.text();
  if (response.ok) return { code: "ok" };
  return { code: codeOf(text === "" ? null : JSON.parse(text)) };
}

function claimBody(person: string, change: { [name: string]: JsonValue } = {}): JsonValue {
  return {
    person,
    use_id: randomUUID(),
    use_kind: "chat",
    messages_per_day: PER_DAY,
    month_limit_micros: MONTH_LIMIT,
    reserve_micros: RESERVE,
    ...change,
  };
}

/** What a role is answered by the database, or why not. */
function as(
  role: "anon" | "authenticated" | "service_role",
  userId: string,
  statement: string,
): Promise<string> {
  const claims = JSON.stringify({ sub: userId, role });
  return sql(`begin;
    do $$ begin perform set_config('request.jwt.claims', '${claims}', true); end $$;
    set local role ${role};
    ${statement}
    commit;`);
}

describe("the role of an account", () => {
  // The same field that the app reads, as `user.app_metadata.role`.
  function roleOf(person: string): Promise<string> {
    return as("service_role", person, `select private.account_role('${person}');`);
  }

  it.each([
    ["free", "'{\"role\": \"free\"}'", "free"],
    ["premium", "'{\"role\": \"premium\"}'", "premium"],
    ["admin", "'{\"role\": \"admin\"}'", "admin"],
    ["missing", "'{\"provider\": \"email\"}'", "free"],
    ["null", "'{\"role\": null}'", "free"],
    ["unknown", "'{\"role\": \"owner\"}'", "free"],
    ["in capitals", "'{\"role\": \"Admin\"}'", "free"],
    ["with a space", "'{\"role\": \"premium \"}'", "free"],
    ["a list", "'{\"role\": [\"admin\"]}'", "free"],
    ["one inside another", "'{\"role\": {\"role\": \"admin\"}}'", "free"],
    ["of nothing at all", "null", "free"],
  ])("%s", async (_, metadata, expected) => {
    const person = await newPerson(null);
    await changeAccount(person, `raw_app_meta_data = ${metadata}`);

    expect(await roleOf(person)).toBe(expected);
    expect(await answerTo(person)).toBe(expected === "free" ? "not_allowed" : "granted");
  });

  it("is never what a person wrote about themselves", async () => {
    const person = await newPerson(null);
    await changeAccount(person, `raw_user_meta_data = '{"role": "admin"}'`);

    expect(await roleOf(person)).toBe("free");
    expect(await answerTo(person)).toBe("not_allowed");
  });

  it("is free for an account that does not exist", async () => {
    expect(await roleOf(randomUUID())).toBe("free");
  });

  it("is the one of now", async () => {
    const person = await newPerson("free");
    expect(await answerTo(person)).toBe("not_allowed");
    await changeAccount(person, `raw_app_meta_data = raw_app_meta_data || '{"role": "premium"}'`);
    expect(await answerTo(person)).toBe("granted");
    await changeAccount(person, `raw_app_meta_data = raw_app_meta_data - 'role'`);
    expect(await answerTo(person)).toBe("not_allowed");
  });
});

describe("ai_usage", () => {
  function usage(userId: string, change: Partial<UsageInsert> = {}): UsageInsert {
    return {
      user_id: userId,
      provider: "google",
      model: "gemini-test",
      purpose: "chat",
      outcome: "success",
      ...change,
    };
  }

  async function payersOf(userId: string): Promise<string[]> {
    const { data, error } = await server.from("ai_usage").select("paid_by").eq("user_id", userId);
    if (error) throw error;
    return data.map(({ paid_by: payer }: { paid_by: string }) => payer);
  }

  it("is paid by the person, for a server that does not say who", async () => {
    const person = await newPerson();
    const { error } = await server.from("ai_usage").insert(usage(person));

    expect(error).toBeNull();
    expect(await payersOf(person)).toEqual(["person"]);
  });

  it.each(["person", "app"])("can be paid by %s", async (payer) => {
    const person = await newPerson();
    const { error } = await server.from("ai_usage").insert(usage(person, { paid_by: payer }));

    expect(error).toBeNull();
    expect(await payersOf(person)).toEqual([payer]);
  });

  it.each([
    ["somebody else", "auren", CHECK_VIOLATION],
    ["nobody", "", CHECK_VIOLATION],
    ["null", null, NOT_NULL_VIOLATION],
  ])("cannot be paid by %s", async (_, payer, code) => {
    const person = await newPerson();
    const { secretKey: apikey } = stack;

    expect(await rest("ai_usage", { apikey }, { ...usage(person), paid_by: payer })).toEqual({ code });
    expect(await payersOf(person)).toEqual([]);
  });

  it.each(["chat", "key_check", "eval", ...FEATURES])("is for a %s", async (purpose) => {
    const person = await newPerson();
    const { error } = await server.from("ai_usage").insert(usage(person, { purpose }));
    expect(error).toBeNull();
  });

  it.each(["daily_summary", "weekly_review", "anything"])("is not for a %s", async (purpose) => {
    const person = await newPerson();
    const { error } = await server.from("ai_usage").insert(usage(person, { purpose }));
    expect(error?.code).toBe(CHECK_VIOLATION);
  });

  it("does not change, and is read by its owner only", async () => {
    await server.from("ai_usage").insert(usage(alice.id, { paid_by: "app" }));
    const update = await server.from("ai_usage").update({ paid_by: "person" }).eq("user_id", alice.id);
    expect(update.error?.code).toBe(DENIED);
    const deletion = await server.from("ai_usage").delete().eq("user_id", alice.id);
    expect(deletion.error?.code).toBe(DENIED);
    const own = await alice.client.from("ai_usage").update({ paid_by: "person" }).eq("user_id", alice.id);
    expect(own.error?.code).toBe(DENIED);

    const { data: mine } = await alice.client.from("ai_usage").select("paid_by");
    expect(mine).toEqual([{ paid_by: "app" }]);
    for (const client of [bob.client, visitor]) {
      const { data } = await client.from("ai_usage").select("paid_by").eq("user_id", alice.id);
      expect(data ?? []).toEqual([]);
    }
  });

  it("is written by the server only", async () => {
    const before = await payersOf(alice.id);
    for (const client of [alice.client, visitor]) {
      const { error } = await client.from("ai_usage").insert(usage(alice.id));
      expect(error?.code).toBe(DENIED);
    }
    expect(await payersOf(alice.id)).toEqual(before);
  });

  it("has RLS, and the grants of its owner and of the server only", async () => {
    expect(await sql("select relrowsecurity from pg_catalog.pg_class where oid = 'public.ai_usage'::regclass;")).toBe("t");
    expect(
      await rowsOf(
        `select grantee || ' ' || privilege_type from information_schema.role_table_grants
         where table_schema = 'public' and table_name = 'ai_usage' and grantee <> 'postgres'
         order by 1;`,
      ),
    ).toEqual(["authenticated SELECT", "service_role INSERT", "service_role SELECT"]);
  });
});

describe("claim_app_ai: who may", () => {
  it("premium and admin may, and free may not", async () => {
    for (const role of ["premium", "admin"]) {
      expect(await claim(await newPerson(role))).toEqual({
        answer: "granted",
        token: expect.stringMatching(/^[0-9a-f-]{36}$/),
      });
    }
    const before = await month();
    for (const role of ["free", null]) {
      const person = await newPerson(role);
      expect(await claim(person)).toEqual({ answer: "not_allowed", token: null });
      expect(await countOf(person)).toBe(0);
    }
    expect(await month()).toEqual(before);
  });

  it.each(["premium", "admin"])("not a disabled account, until it is enabled again (%s)", async (role) => {
    const person = await newPerson(role);
    await changeAccount(person, "banned_until = now() + interval '1 day'");
    expect(await claim(person)).toEqual({ answer: "not_allowed", token: null });
    expect([await countOf(person), await month()]).toEqual([0, { reserved: 0, spent: 0 }]);

    await changeAccount(person, "banned_until = now() - interval '1 second'");
    expect(await answerTo(person)).toBe("granted");
  });

  it("not an account that is gone", async () => {
    const marked = await newPerson("admin");
    await changeAccount(marked, "deleted_at = now()");
    const deleted = await newPerson("admin");
    await remove(deleted);

    for (const person of [marked, deleted, randomUUID()]) {
      expect(await claim(person)).toEqual({ answer: "not_allowed", token: null });
    }
    expect(await month()).toEqual({ reserved: 0, spent: 0 });
    await changeAccount(marked, "deleted_at = null");
  });

  it("not an account that is being deleted, which holds up nobody else", async () => {
    const leaving = await newPerson();
    const other = await newPerson();
    // They used it today: its rows exist already.
    await granted(leaving);
    const before = await month();
    const deletion = open(`delete from auth.users where id = '${leaving}' returning 'deleted';`);
    expect(await deletion.answer).toBe("deleted");

    const asked = answerTo(leaving);
    expect(await atOnce(asked)).toBe("still waiting");
    expect(await atOnce(answerTo(other))).toBe("granted");
    await deletion.finish("commit;");
    people.delete(leaving);

    expect(await asked).toBe("not_allowed");
    expect(await month()).toEqual({ ...before, reserved: before.reserved + RESERVE });
  });

  it("holds their account until it ends, when it was first", async () => {
    const person = await newPerson();
    const claiming = open(
      `set local role service_role; select answer from public.claim_app_ai('${person}', '${randomUUID()}', 'chat', 5, ${MONTH_LIMIT}, ${RESERVE});`,
    );
    expect(await claiming.answer).toBe("granted");
    const deletion = remove(person).then(() => "deleted");
    expect(await atOnce(deletion)).toBe("still waiting");
    await claiming.finish("commit;");

    expect(await deletion).toBe("deleted");
    expect(await countOf(person)).toBe(0);
    expect(await month()).toEqual({ reserved: RESERVE, spent: 0 });
  });

  it.each<[string, { [name: string]: JsonValue }]>([
    ["no person", { person: null }],
    ["no id", { use_id: null }],
    ["no kind", { use_kind: null }],
    ["a kind that is not one", { use_kind: "summary" }],
    ["no messages in a day", { messages_per_day: 0 }],
    ["less than no messages", { messages_per_day: -1 }],
    ["too many messages", { messages_per_day: 10_001 }],
    ["nobody's limit of the day", { messages_per_day: null }],
    ["no limit of the month", { month_limit_micros: null }],
    ["nothing to spend in a month", { month_limit_micros: 0 }],
    ["less than nothing in a month", { month_limit_micros: -1 }],
    ["a month without end", { month_limit_micros: MOST + 1 }],
    ["no reservation", { reserve_micros: null }],
    ["a reservation of nothing", { reserve_micros: 0 }],
    ["a reservation of less than nothing", { reserve_micros: -1 }],
    ["a reservation without end", { reserve_micros: MOST + 1 }],
  ])("refuses a caller with %s", async (_, change) => {
    const person = await newPerson();
    const { secretKey: apikey } = stack;

    expect(await rest("rpc/claim_app_ai", { apikey }, claimBody(person, change))).toEqual({
      code: INVALID_PARAMETER,
    });
    expect([await countOf(person), await month()]).toEqual([0, { reserved: 0, spent: 0 }]);
  });
});

describe("claim_app_ai: the day", () => {
  it("has so many messages, and then no more", async () => {
    const person = await newPerson();
    const answers = [];
    for (let n = 0; n < 5; n += 1) answers.push(await claim(person, { perDay: 3 }));

    expect(answers.map(({ answer }) => answer)).toEqual([
      "granted",
      "granted",
      "granted",
      "daily_limit",
      "daily_limit",
    ]);
    expect(answers[4]).toEqual({ answer: "daily_limit", token: null });
    expect(await daysOf(person)).toEqual([`${todayIn(APP_ZONE)} 3`]);
    // What was refused reserved nothing.
    expect(await month()).toEqual({ reserved: 3 * RESERVE, spent: 0 });
  });

  it("has none of them to spare when many come at once", async () => {
    const person = await newPerson();
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => answerTo(person, { perDay: 5 })),
    );

    expect(tally(answers)).toEqual(new Map([["granted", 5], ["daily_limit", 15]]));
    expect(await countOf(person)).toBe(5);
    expect(await month()).toEqual({ reserved: 5 * RESERVE, spent: 0 });
  });

  it.each([
    ["commit", "daily_limit"],
    ["rollback", "granted"],
  ])("waits for a message that is on its way, which ends in %s", async (end, expected) => {
    const person = await newPerson();
    const first = open(
      `set local role service_role; select answer from public.claim_app_ai('${person}', '${randomUUID()}', 'chat', 1, ${MONTH_LIMIT}, ${RESERVE});`,
    );
    expect(await first.answer).toBe("granted");
    const second = answerTo(person, { perDay: 1 });
    expect(await atOnce(second)).toBe("still waiting");
    await first.finish(`${end};`);

    expect(await second).toBe(expected);
    expect(await countOf(person)).toBe(1);
  });

  it("has no limit for an admin, whatever the caller says, and counts all the same", async () => {
    const person = await newPerson("admin");
    const { secretKey: apikey } = stack;
    for (let n = 0; n < 3; n += 1) expect(await answerTo(person, { perDay: 1 })).toBe("granted");
    expect(
      await rest("rpc/claim_app_ai", { apikey }, claimBody(person, { messages_per_day: null })),
    ).toEqual({ code: "ok" });
    expect(await countOf(person)).toBe(4);

    // Whoever stops being one has used what they used.
    await changeAccount(person, `raw_app_meta_data = raw_app_meta_data || '{"role": "premium"}'`);
    expect(await answerTo(person, { perDay: 4 })).toBe("daily_limit");
    expect(await answerTo(person, { perDay: 5 })).toBe("granted");
  });

  it("is of each person, also with the same id", async () => {
    const use = randomUUID();
    const [one, other] = [await newPerson(), await newPerson()];
    for (const person of [one, other]) {
      expect(await answerTo(person, { use, perDay: 1 })).toBe("granted");
      expect(await answerTo(person, { perDay: 1 })).toBe("daily_limit");
      expect(await countOf(person)).toBe(1);
    }
  });

  it("starts again with the next date", async () => {
    const person = await newPerson();
    expect(await answerTo(person, { perDay: 1 })).toBe("granted");
    expect(await answerTo(person, { perDay: 1 })).toBe("daily_limit");
    await nextDay(person);
    expect(await answerTo(person, { perDay: 1 })).toBe("granted");
    expect(await daysOf(person)).toHaveLength(2);
  });

  it("is the date of Argentina, for everybody", async () => {
    const person = await newPerson();
    await granted(person);
    expect(await daysOf(person)).toEqual([`${todayIn(APP_ZONE)} 1`]);
    expect(await sql("select pg_catalog.timezone('America/Argentina/Buenos_Aires', pg_catalog.now())::date;")).toBe(
      todayIn(APP_ZONE),
    );
  });
});

describe("claim_app_ai: the features besides the chat", () => {
  it.each(FEATURES)("%s is claimed, counted in the day of the person, and settled", async (kind) => {
    const person = await newPerson();
    const token = await granted(person, { kind });

    expect(await daysOf(person)).toEqual([`${todayIn(APP_ZONE)} 1`]);
    expect(await rowsOf("select kind from private.app_ai_reservations;")).toEqual([kind]);
    expect(await month()).toEqual({ reserved: RESERVE, spent: 0 });
    expect(await settle(token, 300)).toBe(true);
    expect(await month()).toEqual({ reserved: 0, spent: 300 });
    expect(await settle(token, 300)).toBe(false);
  });

  it("counts every use in the same day of the person as the chat", async () => {
    const person = await newPerson();
    const kinds = ["chat", ...FEATURES];
    for (const kind of kinds) expect(await answerTo(person, { kind, perDay: kinds.length })).toBe("granted");
    for (const kind of kinds) {
      expect(await claim(person, { kind, perDay: kinds.length })).toEqual({ answer: "daily_limit", token: null });
    }
    expect(await daysOf(person)).toEqual([`${todayIn(APP_ZONE)} ${kinds.length}`]);
    expect(await month()).toEqual({ reserved: kinds.length * RESERVE, spent: 0 });
  });

  it.each([
    ["commit", "daily_limit"],
    ["rollback", "granted"],
  ])("waits for a use of another feature that is on its way, which ends in %s", async (end, expected) => {
    const person = await newPerson();
    const first = open(
      `set local role service_role; select answer from public.claim_app_ai('${person}', '${randomUUID()}', 'receipt_scan', 1, ${MONTH_LIMIT}, ${RESERVE});`,
    );
    expect(await first.answer).toBe("granted");
    const second = answerTo(person, { kind: "dictation", perDay: 1 });
    expect(await atOnce(second)).toBe("still waiting");
    await first.finish(`${end};`);

    expect(await second).toBe(expected);
    expect(await countOf(person)).toBe(1);
  });

  it("has none of them to spare when many scans come at once", async () => {
    const person = await newPerson();
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => answerTo(person, { kind: "receipt_scan", perDay: 5 })),
    );

    expect(tally(answers)).toEqual(new Map([["granted", 5], ["daily_limit", 15]]));
    expect(await countOf(person)).toBe(5);
    expect(await month()).toEqual({ reserved: 5 * RESERVE, spent: 0 });
  });

  it.each(FEATURES)("%s is not for a free plan, and counts nothing", async (kind) => {
    const person = await newPerson("free");
    expect(await claim(person, { kind })).toEqual({ answer: "not_allowed", token: null });
    expect([await countOf(person), await month()]).toEqual([0, { reserved: 0, spent: 0 }]);
  });

  it.each(FEATURES)("%s has no daily limit for an admin, and counts all the same", async (kind) => {
    const person = await newPerson("admin");
    for (let n = 0; n < 3; n += 1) expect(await answerTo(person, { kind, perDay: 1 })).toBe("granted");
    expect(await countOf(person)).toBe(3);
  });

  it.each(["summary", "daily_summary", "Dictation", "receipt", "key_check"])(
    "still refuses a kind that is not one: %s",
    async (kind) => {
      const person = await newPerson();
      const { secretKey: apikey } = stack;
      expect(await rest("rpc/claim_app_ai", { apikey }, claimBody(person, { use_kind: kind }))).toEqual({
        code: INVALID_PARAMETER,
      });
      expect([await countOf(person), await month()]).toEqual([0, { reserved: 0, spent: 0 }]);
    },
  );

  it("keeps no reservation of a kind that is not one", async () => {
    const inserted = await said(
      sql("insert into private.app_ai_reservations (month, kind, micros) values ('2026-12-01', 'summary', 1);"),
    );
    expect(inserted).toMatch(/app_ai_reservations_kind_check/);
    for (const kind of ["chat", ...FEATURES]) {
      expect(
        await sql(`begin;
          insert into private.app_ai_reservations (month, kind, micros) values ('2026-12-01', '${kind}', 1);
          select 'kept';
          rollback;`),
      ).toBe("kept");
    }
  });
});

describe("claim_app_ai: the same message again", () => {
  it("counts once up to three attempts, and each time after that", async () => {
    const person = await newPerson();
    const use = randomUUID();
    const counts = [];
    for (let n = 0; n < 6; n += 1) {
      await granted(person, { use });
      counts.push(await countOf(person));
    }

    expect(counts).toEqual([1, 1, 1, 2, 3, 4]);
    // Every one of them may cost something.
    expect(await month()).toEqual({ reserved: 6 * RESERVE, spent: 0 });
  });

  it("can be tried with the day over, and not a fourth time", async () => {
    const person = await newPerson();
    const use = randomUUID();
    const tries = [];
    for (let n = 0; n < 5; n += 1) tries.push(await answerTo(person, { use, perDay: 1 }));
    expect(tries).toEqual(["granted", "granted", "granted", "daily_limit", "daily_limit"]);
    expect(await answerTo(person, { perDay: 1 })).toBe("daily_limit");

    // What was refused was not an attempt: this is the fourth one.
    expect(await answerTo(person, { use, perDay: 2 })).toBe("granted");
    expect(await countOf(person)).toBe(2);
    expect(await answerTo(person, { use, perDay: 2 })).toBe("daily_limit");
  });

  it("counts the first time that it is granted, however often it was refused", async () => {
    const person = await newPerson();
    const use = randomUUID();
    await granted(person, { perDay: 1 });
    for (let n = 0; n < 3; n += 1) expect(await answerTo(person, { use, perDay: 1 })).toBe("daily_limit");
    await nextDay(person);
    expect(await answerTo(person, { use, perDay: 1 })).toBe("granted");
    expect(await answerTo(person, { perDay: 1 })).toBe("daily_limit");
    expect(await daysOf(person)).toEqual(expect.arrayContaining([`${todayIn(APP_ZONE)} 1`]));
  });

  it("keeps its attempts on another date, and counts in that one", async () => {
    const person = await newPerson();
    const use = randomUUID();
    await granted(person, { use, perDay: 1 });
    await nextDay(person);
    for (let n = 0; n < 2; n += 1) await granted(person, { use, perDay: 1 });
    expect(await daysOf(person)).toHaveLength(1);
    await granted(person, { use, perDay: 1 });
    expect(await daysOf(person)).toEqual(expect.arrayContaining([`${todayIn(APP_ZONE)} 1`]));
    expect(await daysOf(person)).toHaveLength(2);
  });

  it("is counted right when it comes many times at once", async () => {
    const person = await newPerson();
    const use = randomUUID();
    const all = await Promise.all(Array.from({ length: 8 }, () => answerTo(person, { use })));
    expect(tally(all)).toEqual(new Map([["granted", 8]]));
    expect(await countOf(person)).toBe(6);

    const limited = await newPerson();
    const some = await Promise.all(
      Array.from({ length: 8 }, () => answerTo(limited, { use, perDay: 1 })),
    );
    expect(tally(some)).toEqual(new Map([["granted", 3], ["daily_limit", 5]]));
    expect(await countOf(limited)).toBe(1);
  });

  it("is of one person only", async () => {
    const use = randomUUID();
    const [one, other] = [await newPerson(), await newPerson()];
    for (let n = 0; n < 4; n += 1) await granted(one, { use });
    await granted(other, { use });
    expect([await countOf(one), await countOf(other)]).toEqual([2, 1]);
  });
});

describe("claim_app_ai: the month", () => {
  it("is reserved up to its limit, to the last millionth, and not more", async () => {
    const person = await newPerson();
    const options = { monthLimit: 3 * RESERVE };
    for (let n = 0; n < 3; n += 1) await granted(person, options);
    expect(await claim(person, { ...options, reserve: 1 })).toEqual({
      answer: "month_limit",
      token: null,
    });
    expect(await answerTo(person, { monthLimit: 3 * RESERVE + 1, reserve: 2 })).toBe("month_limit");
    expect(await answerTo(person, { monthLimit: 3 * RESERVE + 1, reserve: 1 })).toBe("granted");
    expect(await month()).toEqual({ reserved: 3 * RESERVE + 1, spent: 0 });
  });

  it("is of everybody, admin included", async () => {
    const options = { monthLimit: RESERVE };
    await granted(await newPerson(), options);
    for (const role of ["premium", "admin"]) {
      expect(await answerTo(await newPerson(role), options)).toBe("month_limit");
    }
    expect(await month()).toEqual({ reserved: RESERVE, spent: 0 });
  });

  it("does not begin with what does not fit in it", async () => {
    const person = await newPerson();
    expect(await answerTo(person, { monthLimit: RESERVE - 1 })).toBe("month_limit");
    expect(await month()).toEqual({ reserved: 0, spent: 0 });
    expect(await answerTo(person, { monthLimit: RESERVE })).toBe("granted");
  });

  it("holds the largest amounts", async () => {
    const person = await newPerson();
    const token = await granted(person, { monthLimit: MOST, reserve: MOST });
    expect(await answerTo(person, { monthLimit: MOST, reserve: 1 })).toBe("month_limit");
    expect(await settle(token, MOST)).toBe(true);
    expect(await month()).toEqual({ reserved: 0, spent: MOST });
  });

  it.each([
    ["of a month that nobody used yet", 0],
    ["of a month with something in it", 1],
  ])("has nothing to spare %s when many people come at once", async (_, before) => {
    const all = [await newPerson(), await newPerson("admin"), await newPerson(), await newPerson()];
    const [someone = ""] = all;
    for (let n = 0; n < before; n += 1) await granted(someone);
    const options = { monthLimit: 6 * RESERVE };
    const claims = all.flatMap((person) => [person, person, person, person]);

    const answers = await Promise.all(claims.map((person) => answerTo(person, options)));
    expect(tally(answers)).toEqual(new Map([["granted", 6 - before], ["month_limit", 10 + before]]));
    expect(await month()).toEqual({ reserved: 6 * RESERVE, spent: 0 });
  });

  it.each([
    ["commit", "month_limit"],
    ["rollback", "granted"],
  ])("waits for what is on its way, which ends in %s", async (end, expected) => {
    const [one, other] = [await newPerson(), await newPerson()];
    const first = open(
      `set local role service_role; select answer from public.claim_app_ai('${one}', '${randomUUID()}', 'chat', 5, ${RESERVE}, ${RESERVE});`,
    );
    expect(await first.answer).toBe("granted");
    const second = answerTo(other, { monthLimit: RESERVE });
    expect(await atOnce(second)).toBe("still waiting");
    await first.finish(`${end};`);

    expect(await second).toBe(expected);
    expect(await month()).toEqual({ reserved: RESERVE, spent: 0 });
  });

  it("takes nothing from the day of whoever it refuses, nor an attempt", async () => {
    const person = await newPerson();
    const use = randomUUID();
    for (let n = 0; n < 4; n += 1) {
      expect(await answerTo(person, { use, monthLimit: RESERVE - 1 })).toBe("month_limit");
    }
    expect(await countOf(person)).toBe(0);
    for (let n = 0; n < 3; n += 1) await granted(person, { use });
    expect(await countOf(person)).toBe(1);
  });

  it("is the one of UTC, and leaves the others alone", async () => {
    const person = await newPerson();
    await granted(person, { monthLimit: RESERVE });
    expect(await rowsOf("select month from private.app_ai_months;")).toEqual([
      `${todayIn("UTC").slice(0, 7)}-01`,
    ]);
    expect(await answerTo(person, { monthLimit: RESERVE })).toBe("month_limit");

    await sql("update private.app_ai_months set month = month - interval '1 month';");
    expect(await answerTo(person, { monthLimit: RESERVE })).toBe("granted");
    expect(await month()).toEqual({ reserved: 2 * RESERVE, spent: 0 });
  });
});

describe("settle_app_ai", () => {
  it.each([
    ["less than it could", 250, { reserved: 0, spent: 250 }],
    ["nothing", 0, { reserved: 0, spent: 0 }],
    ["all that it could", RESERVE, { reserved: 0, spent: RESERVE }],
    ["more than it could", 4 * RESERVE, { reserved: 0, spent: 4 * RESERVE }],
    ["nobody knows what", null, { reserved: RESERVE, spent: 0 }],
  ])("a use that cost %s, once", async (_, cost, expected) => {
    const person = await newPerson();
    const token = await granted(person);
    expect(await month()).toEqual({ reserved: RESERVE, spent: 0 });

    expect(await settle(token, cost)).toBe(true);
    expect(await month()).toEqual(expected);
    for (const again of [cost, 0, 1, 9 * RESERVE, null]) {
      expect(await settle(token, again)).toBe(false);
      expect(await month()).toEqual(expected);
    }
  });

  it("once when many come at once", async () => {
    const person = await newPerson();
    await granted(person);
    const token = await granted(person);
    const answers = await Promise.all(Array.from({ length: 12 }, (_, n) => settle(token, 100 + n)));

    expect(answers.filter(Boolean)).toHaveLength(1);
    const { reserved, spent } = await month();
    expect(reserved).toBe(RESERVE);
    expect(spent).toBeGreaterThanOrEqual(100);
    expect(spent).toBeLessThan(112);
  });

  it("only the use that it names", async () => {
    const use = randomUUID();
    const [one, other] = [await newPerson(), await newPerson()];
    const first = await granted(one, { use });
    const retry = await granted(one, { use, reserve: 20 });
    const theirs = await granted(other, { use, reserve: 300 });
    expect(new Set([first, retry, theirs]).size).toBe(3);

    expect(await settle(retry, 5)).toBe(true);
    expect(await month()).toEqual({ reserved: RESERVE + 300, spent: 5 });
    expect(await settle(theirs, 7)).toBe(true);
    expect(await month()).toEqual({ reserved: RESERVE, spent: 12 });
    expect(await settle(first, null)).toBe(true);
    expect(await month()).toEqual({ reserved: RESERVE, spent: 12 });
    for (const unknown of [use, one, randomUUID()]) expect(await settle(unknown, 0)).toBe(false);
    expect(await month()).toEqual({ reserved: RESERVE, spent: 12 });
  });

  it.each([
    ["lower", 400, "granted"],
    ["higher", 1_700, "month_limit"],
    ["unknown", null, "month_limit"],
  ])("leaves room in the month with a cost that is %s: %s, %s", async (_, cost, expected) => {
    const person = await newPerson();
    const options = { monthLimit: 2 * RESERVE, reserve: RESERVE };
    const token = await granted(person, options);
    await granted(person, { ...options, reserve: 600 });
    expect(await answerTo(person, options)).toBe("month_limit");
    expect(await settle(token, cost)).toBe(true);
    expect(await answerTo(person, options)).toBe(expected);
  });

  it("not what a server that died left: it stays counted", async () => {
    const person = await newPerson();
    await granted(person, { monthLimit: RESERVE });
    await sql("update private.app_ai_reservations set created_at = now() - interval '50 days';");
    expect(await answerTo(person, { monthLimit: RESERVE })).toBe("month_limit");
    expect(await month()).toEqual({ reserved: RESERVE, spent: 0 });
  });

  it("in the month in which it was claimed", async () => {
    const person = await newPerson();
    const token = await granted(person);
    await sql(`update private.app_ai_months set month = month - interval '1 month';
      update private.app_ai_reservations set month = month - interval '1 month';`);
    await granted(person, { reserve: 30 });

    expect(await settle(token, 250)).toBe(true);
    expect(
      await rowsOf("select reserved_micros || ' ' || spent_micros from private.app_ai_months order by month;"),
    ).toEqual(["0 250", "30 0"]);
  });

  it.each([
    ["less than nothing", -1],
    ["more than there is", MOST + 1],
  ])("refuses a cost of %s, and can be settled after", async (_, cost) => {
    const token = await granted(await newPerson());
    const { error } = await server.rpc("settle_app_ai", { claim: token, cost_micros: cost });
    expect(error?.code).toBe(INVALID_PARAMETER);
    expect(await month()).toEqual({ reserved: RESERVE, spent: 0 });
    expect(await settle(token, 1)).toBe(true);
  });

  it("settles nothing without a token", async () => {
    await granted(await newPerson());
    const { secretKey: apikey } = stack;
    expect(await rest("rpc/settle_app_ai", { apikey }, { claim: null, cost_micros: 0 })).toEqual({
      code: "ok",
    });
    expect(await month()).toEqual({ reserved: RESERVE, spent: 0 });
  });
});

describe("the server of the app", () => {
  const APP: AppAi = {
    // The default of this app. A price that gives no whole micros: 0.3 and 2.5.
    connection: {
      provider: "google",
      model: "gemini-3.5-flash-lite",
      apiKey: ["the", "key", "of", "the", "app"].join("-"),
      baseUrl: null,
    },
    dailyMessages: 2,
    monthlyLimitMicros: 10_000_000,
  };
  const RESERVED = reservationMicros(APP.connection, "chat");

  async function use(person: string, useId: string = randomUUID(), app = APP): Promise<AppAiUse> {
    const claimed = await createAppAiUses(server, app).claim({ userId: person, useId, kind: "chat" });
    if (!claimed.ok) throw new Error(claimed.error.code);
    return claimed.value;
  }

  /** A call that took so much. Null: it was stopped. */
  async function call(one: AppAiUse, usage: LlmUsage | null): Promise<void> {
    const answer: Result<ChatStep, ChatStepFailure> = usage
      ? ok({ parts: [], finish: "complete", usage })
      : err({ code: "aborted", parts: [], usage: null });
    const port = one.through({ streamChat: async () => answer });
    const request = { system: "", tools: [], messages: [] };
    await port.streamChat(one.connection, request, new AbortController().signal, () => {});
  }

  beforeEach(() => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    return (): void => {
      // What is not settled is logged.
      expect(logged).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    };
  });

  it("reserves the most that a use may cost, and moves it to what it cost, in whole micros", async () => {
    const one = await use(await newPerson());
    expect(await month()).toEqual({ reserved: RESERVED, spent: 0 });

    await call(one, { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 });
    await call(one, { inputTokens: 101, outputTokens: 7, cachedInputTokens: 0 });
    await one.settle();
    // 2.8 and 47.8.
    expect(await month()).toEqual({ reserved: 0, spent: 3 + 48 });
    await one.settle();
    expect(await month()).toEqual({ reserved: 0, spent: 3 + 48 });
  });

  it("gives it all back when nothing was sent, and all but the most of a call that was stopped", async () => {
    const person = await newPerson();
    await (await use(person)).settle();
    expect(await month()).toEqual({ reserved: 0, spent: 0 });

    const stopped = await use(person);
    await call(stopped, { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 });
    await call(stopped, null);
    await stopped.settle();
    // 2.8, and then 4 bytes with 8,000 tokens of room at 0.3, and 8,192 at 2.5.
    expect(await month()).toEqual({ reserved: 0, spent: 3 + 22_882 });
    expect(await rowsOf("select token from private.app_ai_reservations;")).toEqual([]);
  });

  it("cannot close the month of everybody with answers that are stopped", async () => {
    const admin = await newPerson("admin");
    // Three of them reserved at once do not fit in it.
    const app = { ...APP, monthlyLimitMicros: 3 * RESERVED - 1 };
    for (let n = 0; n < 6; n += 1) {
      const one = await use(admin, randomUUID(), app);
      await call(one, null);
      await one.settle();
    }
    expect(await month()).toEqual({ reserved: 0, spent: 6 * 22_882 });
  });

  it.each([
    ["google", "gemini-3.5-flash-lite"],
    ["anthropic", "claude-haiku-5-5"],
  ] as const)("never spends more than was reserved, with every call at its longest: %s", async (provider, model) => {
    const app = { ...APP, connection: { ...APP.connection, provider, model } };
    const one = await use(await newPerson(), randomUUID(), app);
    const longest = { inputTokens: 100_000, outputTokens: 8_192, cachedInputTokens: 0 };
    for (let n = 0; n < 8; n += 1) await call(one, longest);
    await one.settle();
    expect(await month()).toEqual({ reserved: 0, spent: reservationMicros(app.connection, "chat") });
  });

  it("is told of the day, of the month and of the plan", async () => {
    const claimAs = async (person: string, app = APP): Promise<string> => {
      const claimed = await createAppAiUses(server, app).claim({
        userId: person,
        useId: randomUUID(),
        kind: "chat",
      });
      return claimed.ok ? "granted" : claimed.error.code;
    };
    const premium = await newPerson();
    expect([await claimAs(premium), await claimAs(premium)]).toEqual(["granted", "granted"]);
    expect(await claimAs(premium)).toBe("daily_limit");
    // The same number is sent for who has no limit.
    const admin = await newPerson("admin");
    expect([await claimAs(admin), await claimAs(admin), await claimAs(admin)]).toEqual(
      Array(3).fill("granted"),
    );
    expect(await claimAs(await newPerson("free"))).toBe("not_allowed");
    vi.mocked(console.error).mockClear();

    expect(await claimAs(admin, { ...APP, monthlyLimitMicros: RESERVED })).toBe("month_limit");
    expect(console.error).toHaveBeenCalledOnce();
    vi.mocked(console.error).mockClear();
  });

  it.each(FEATURES)("reserves for a %s its own most, less than a turn of the chat", async (kind) => {
    const person = await newPerson();
    const claimed = await createAppAiUses(server, APP).claim({ userId: person, useId: randomUUID(), kind });
    if (!claimed.ok) throw new Error(claimed.error.code);
    const reserved = reservationMicros(APP.connection, kind);

    expect(reserved).toBeLessThan(RESERVED);
    expect(await month()).toEqual({ reserved, spent: 0 });
    expect(await rowsOf("select kind || ' ' || micros from private.app_ai_reservations;")).toEqual([
      `${kind} ${reserved}`,
    ]);
    await call(claimed.value, { inputTokens: 101, outputTokens: 7, cachedInputTokens: 0 });
    await claimed.value.settle();
    expect(await month()).toEqual({ reserved: 0, spent: 48 });
    expect(await daysOf(person)).toEqual([`${todayIn(APP_ZONE)} 1`]);
  });

  it("is refused when the database does not know what is asked", async () => {
    const claimed = await createAppAiUses(server, { ...APP, dailyMessages: 0 }).claim({
      userId: await newPerson(),
      useId: randomUUID(),
      kind: "chat",
    });
    expect(claimed).toEqual(err({ code: "unavailable" }));
    expect(await month()).toEqual({ reserved: 0, spent: 0 });
    vi.mocked(console.error).mockClear();
  });
});

describe("an account that is deleted", () => {
  it("leaves the month as it was, and nothing of the person", async () => {
    const person = await newPerson();
    const pending = await granted(person);
    const done = await granted(person);
    expect(await settle(done, 300)).toBe(true);
    const before = await month();
    expect(before).toEqual({ reserved: RESERVE, spent: 300 });

    await remove(person);
    expect(await month()).toEqual(before);
    for (const table of TABLES) {
      expect([table, await rowsOf(`select t from ${table} as t where t::text ilike '%${person}%';`)]).toEqual([
        table,
        [],
      ]);
    }
    for (const table of PERSONAL) {
      expect(await sql(`select count(*) from ${table} where user_id = '${person}';`)).toBe("0");
    }

    // What it was in the middle of was paid all the same.
    expect(await settle(pending, 5 * RESERVE)).toBe(true);
    expect(await month()).toEqual({ reserved: 0, spent: 300 + 5 * RESERVE });
  });
});

describe("what is old", () => {
  it("goes away, and the rest stays, as the month does", async () => {
    const person = await newPerson();
    const [old, recent] = [randomUUID(), randomUUID()];
    await granted(person, { use: old });
    await sql(`update private.app_ai_days set local_date = local_date - 61 where user_id = '${person}';
      update private.app_ai_messages set claimed_at = now() - interval '61 days' where user_id = '${person}';
      update private.app_ai_reservations set created_at = now() - interval '61 days';`);
    const token = await granted(person, { use: recent });
    await nextDay(person);
    const before = await month();

    await as("service_role", person, "do $$ begin perform private.drop_old_app_ai(); end $$;");
    expect(await daysOf(person)).toHaveLength(1);
    expect(
      await rowsOf(`select message_id from private.app_ai_messages where user_id = '${person}';`),
    ).toEqual([recent]);
    expect(await rowsOf("select token from private.app_ai_reservations;")).toEqual([token]);
    expect(await month()).toEqual(before);
  });

  it.each([
    ["nothing", "reltuples = 0, relpages = 1"],
    ["too much", "reltuples = 2000000, relpages = 1"],
    ["what nobody looked at", "reltuples = -1, relpages = 0"],
  ])("goes away at once when the planner believes that there is %s", async (_, believed) => {
    const person = await newPerson();
    const tables = ["app_ai_days", "app_ai_messages", "app_ai_reservations"];
    const [count, rollback] = (
      await owner.run(`begin;
        insert into private.app_ai_days (user_id, local_date)
          select '${person}', current_date - 61 - n from generate_series(1, 20000) as n;
        insert into private.app_ai_messages (user_id, message_id, claimed_at)
          select '${person}', gen_random_uuid(), now() - interval '61 days' from generate_series(1, 20000);
        insert into private.app_ai_reservations (month, kind, micros, created_at)
          select '2026-01-01', 'chat', 1, now() - interval '61 days' from generate_series(1, 20000);
        update pg_catalog.pg_class set ${believed}
          where relnamespace = 'private'::regnamespace and relname in ('${tables.join("', '")}');
        set local statement_timeout = '1s';
        do $$ begin perform private.drop_old_app_ai(); end $$;
        select ${tables.map((table) => `(select count(*) from private.${table})`).join(" || ' ' || ")};
        rollback;
        select 'rolled back ' || count(*) from private.app_ai_days where user_id = '${person}';`)
    ).split(/\r?\n/);
    // A thousand of each, and not one more.
    expect(count).toBe("19000 19000 19000");
    expect(rollback).toBe("rolled back 0");
  });

  it("is cleaned without a person waiting for themselves", async () => {
    const person = await newPerson();
    const old = randomUUID();
    await granted(person, { use: old });
    await sql(`update private.app_ai_messages set claimed_at = now() - interval '61 days' where user_id = '${person}';`);
    const asking = (use: string): string =>
      `set local role service_role; select answer from public.claim_app_ai('${person}', '${use}', 'chat', ${PER_DAY}, ${MONTH_LIMIT}, ${RESERVE});`;

    // What a message of the person does first, and the one that is old is tried again.
    const retry = open(
      `select 'locked' from pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('claim_app_ai ${person}', 0));`,
    );
    expect(await retry.answer).toBe("locked");
    // Another message of theirs, which is one of those that clean up.
    const cleans = open(`${CLEANS_NEXT} ${asking(randomUUID())}`);
    expect(await atOnce(cleans.answer)).toBe("still waiting");

    expect(await retry.ask(`${KEEPS_NEXT} ${asking(old)}`)).toBe("granted");
    await retry.finish("commit;");
    expect(await cleans.answer).toBe("granted");
    await cleans.finish("commit;");
    expect(await sql(`select attempts from private.app_ai_messages where message_id = '${old}';`)).toBe("2");
  });
});

describe("who may do it", () => {
  const PUBLIC_FUNCTIONS = [
    "public.claim_app_ai(uuid, uuid, text, integer, bigint, bigint)",
    "public.settle_app_ai(uuid, bigint)",
  ];
  const PRIVATE_FUNCTIONS = [
    "private.account_role(uuid)",
    "private.is_active_account(uuid)",
    "private.hold_account(uuid)",
    "private.drop_old_app_ai()",
  ];
  const id = "00000000-0000-4000-8000-000000000000";
  const bodies: [string, JsonValue][] = [
    ["claim_app_ai", claimBody(id)],
    ["settle_app_ai", { claim: id, cost_micros: 1 }],
  ];

  it.each(bodies)("only the server runs %s", async (name, body) => {
    const { data } = await alice.client.auth.getSession();
    const token = data.session?.access_token ?? "";
    const { publishableKey: apikey, secretKey } = stack;

    expect(await rest(`rpc/${name}`, { apikey }, body)).toEqual({ code: DENIED });
    expect(
      await rest(`rpc/${name}`, { apikey, authorization: `Bearer ${token}` }, body),
    ).toEqual({ code: DENIED });
    expect(await rest(`rpc/${name}`, { apikey: secretKey }, body)).toEqual({ code: "ok" });
  });

  it.each([...PUBLIC_FUNCTIONS, ...PRIVATE_FUNCTIONS])("%s is granted to the server only", async (name) => {
    const may = (role: string): Promise<string> =>
      sql(`select has_function_privilege('${role}', '${name}', 'execute');`);
    expect(await Promise.all(["anon", "authenticated", "service_role"].map(may))).toEqual(["f", "f", "t"]);
  });

  it.each(PUBLIC_FUNCTIONS)("%s runs as its caller, with an empty search_path", async (name) => {
    expect(
      await sql(
        `select prosecdef || ' ' || array_to_string(proconfig, ',') from pg_catalog.pg_proc where oid = '${name}'::regprocedure;`,
      ),
    ).toBe('false search_path=""');
  });

  it("the schema private is used by the server only", async () => {
    const may = (role: string): Promise<string> => sql(`select has_schema_privilege('${role}', 'private', 'usage');`);
    expect(await Promise.all(["anon", "authenticated", "service_role"].map(may))).toEqual(["f", "f", "t"]);
  });

  it.each(PRIVATE_FUNCTIONS)("%s is not in the API", async (name) => {
    const { secretKey: apikey } = stack;
    const path = `rpc/${name.replace(/^private\.|\(.*$/g, "")}`;
    expect((await rest(path, { apikey }, { person: id })).code).toMatch(/^PGRST202$/);
    expect(
      await rest(path, { apikey, "content-profile": "private" }, { person: id }),
    ).toEqual({ code: NO_SCHEMA });
  });

  it.each(TABLES)("%s has RLS, no policy, and no grant but those of the server", async (table) => {
    const [rls, policies] = await rowsOf(
      `select relrowsecurity from pg_catalog.pg_class where oid = '${table}'::regclass;
       select count(*) from pg_catalog.pg_policy where polrelid = '${table}'::regclass;`,
    );
    expect([rls, policies]).toEqual(["t", "0"]);

    const grantees = await rowsOf(
      `select distinct grantee from information_schema.role_table_grants
       where table_schema || '.' || table_name = '${table}' and grantee <> 'postgres'
       union select distinct grantee from information_schema.column_privileges
       where table_schema || '.' || table_name = '${table}' and grantee <> 'postgres';`,
    );
    expect(grantees).toEqual(["service_role"]);

    const name = table.replace("private.", "");
    for (const apikey of [stack.publishableKey, stack.secretKey]) {
      expect(await rest(name, { apikey, "accept-profile": "private" })).toEqual({ code: NO_SCHEMA });
    }
  });

  it.each(IMPERSONAL)("%s has no column for a person", async (table) => {
    expect(
      await rowsOf(
        `select conname from pg_catalog.pg_constraint where conrelid = '${table}'::regclass and contype = 'f';`,
      ),
    ).toEqual([]);
    expect(
      await rowsOf(
        `select attname from pg_catalog.pg_attribute where attrelid = '${table}'::regclass and attname in ('user_id', 'person', 'use_id', 'message_id');`,
      ),
    ).toEqual([]);
  });

  it("the server cannot delete a month", async () => {
    expect(
      await sql("select has_table_privilege('service_role', 'private.app_ai_months', 'delete, truncate');"),
    ).toBe("f");
  });

  it("nobody reads nor changes what is of another person, nor what is theirs, nor claims", async () => {
    for (const { id: person } of [alice, bob]) await granted(person);
    const rows = (): Promise<string[][]> =>
      Promise.all(TABLES.map((table) => rowsOf(`select t from ${table} as t order by t::text;`)));
    const before = await rows();
    expect(before.every((table) => table.length > 0)).toBe(true);

    const refused = async (role: "anon" | "authenticated", userId: string, statement: string): Promise<boolean> => {
      try {
        await as(role, userId, statement);
        return false;
      } catch (error) {
        return String(error).includes("permission denied");
      }
    };
    const changes: [string, string][] = [
      ["private.app_ai_days", "messages = 0"],
      ["private.app_ai_messages", "attempts = 1"],
      ["private.app_ai_months", "spent_micros = 0"],
      ["private.app_ai_reservations", "micros = 1"],
    ];
    expect(changes.map(([table]) => table)).toEqual(TABLES);
    for (const [table, change] of changes) {
      for (const statement of [
        `select * from ${table};`,
        `insert into ${table} default values;`,
        `update ${table} set ${change};`,
        `delete from ${table};`,
      ]) {
        expect([statement, await refused("authenticated", alice.id, statement)]).toEqual([statement, true]);
        expect([statement, await refused("authenticated", bob.id, statement)]).toEqual([statement, true]);
        expect([statement, await refused("anon", "", statement)]).toEqual([statement, true]);
      }
    }
    for (const call of [
      `select private.account_role('${bob.id}');`,
      `select private.is_active_account('${bob.id}');`,
      `select private.hold_account('${bob.id}');`,
      "select private.drop_old_app_ai();",
      `select * from public.claim_app_ai('${alice.id}', '${id}', 'chat', 5, 10, 1);`,
      `select public.settle_app_ai('${id}', 0);`,
    ]) {
      expect([call, await refused("authenticated", alice.id, call)]).toEqual([call, true]);
      expect([call, await refused("anon", "", call)]).toEqual([call, true]);
    }
    expect(await rows()).toEqual(before);
  });
});
