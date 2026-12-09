import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Database } from "@/types/database";
import { createAiSdkAdapter } from "./ai-sdk-adapter";
import type { AppAi } from "./app-ai";
import {
  MAX_APP_AI_REQUEST_BYTES,
  MOST_CALLS,
  MOST_REQUEST_BYTES,
  appAiUsesOf,
  createAppAiUses,
  reservationMicros,
} from "./app-ai-use";
import type { AppAiUse, AppAiUseKind, AppAiUses } from "./app-ai-use";
import type { JsonValue, UserMessage } from "./chat-message";
import type {
  ChatRequest,
  ChatStep,
  ChatStepFailure,
  LlmPort,
  LlmUsage,
} from "./llm-port";
import { PhotoPart } from "./chat-message";
import { AI_PROVIDERS, PHOTO_TOKENS, findModel, listModels, takesPhotos } from "./model-registry";
import { PROVIDER_TEXT, anthropic, data, deepseek, google, named, openai, sse } from "./testing/provider-wires";
import type { End, Wire } from "./testing/provider-wires";
import { estimateCostMicros } from "./usage-cost";

// Ported from AUREN's src/modules/ai/auren-use.test.ts. This app has only the chat as a
// use: AUREN's summaries, reviews and focus are not features of it. The connection is
// Claude Haiku 5.5, as in AUREN, so that every amount below is the one AUREN checks.

// Stands in for the Data API of Supabase, as AUREN's conversation/testing/database-stub.ts.

const DATABASE_URL = "http://127.0.0.1:54321";
const SECRET_KEY = "sb_secret_example";
/** What the database writes in its errors, and must not go anywhere. */
const PRIVATE_DETAILS = "Failing row contains (súper, sk-test-key, sofia@example.test).";

interface DatabaseCall {
  method: string;
  /** Path and decoded query. */
  path: string;
  body: JsonValue;
  /** Who asks: the person, with their session, or the server, with the secret key. */
  as: "person" | "server";
  signal: AbortSignal | null;
}

interface DatabaseReply {
  status: number;
  body: JsonValue;
}

type DatabaseAnswer =
  | DatabaseReply
  | ((call: DatabaseCall) => DatabaseReply | Promise<DatabaseReply>);

const FAILURE: DatabaseReply = {
  status: 400,
  body: { code: "23514", message: "new row violates", details: PRIVATE_DETAILS, hint: null },
};

class DatabaseStub {
  readonly calls: DatabaseCall[] = [];
  private readonly answers = new Map<string, DatabaseAnswer>();

  /** What `POST /rest/v1/rpc/claim_app_ai` and the like get from now on. */
  answer(request: string, answer: DatabaseAnswer): void {
    this.answers.set(request, answer);
  }

  rows(request: string, body: JsonValue): void {
    this.answer(request, { status: 200, body });
  }

  install(): void {
    vi.stubGlobal("fetch", (input: string | URL, init: RequestInit = {}): Promise<Response> =>
      this.fetch(input, init),
    );
  }

  to(request: string): DatabaseCall[] {
    const [method = "", path = ""] = request.split(" ");
    return this.calls.filter(
      (call) => call.method === method && (call.path === path || call.path.startsWith(`${path}?`)),
    );
  }

  async fetch(input: string | URL, init: RequestInit): Promise<Response> {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    const method = init.method ?? "GET";
    const call: DatabaseCall = {
      method,
      path: decodeURIComponent(`${url.pathname}${url.search}`),
      body: typeof init.body === "string" ? z.json().parse(JSON.parse(init.body)) : null,
      as: headers.get("apikey") === SECRET_KEY ? "server" : "person",
      signal: init.signal ?? null,
    };
    this.calls.push(call);

    const answer = this.answers.get(`${method} ${url.pathname}`);
    if (!answer) throw new TypeError(`Unexpected request: ${method} ${url.pathname}`);
    const { status, body } = typeof answer === "function" ? await answer(call) : answer;
    return new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }
}

function stubServer(): SupabaseClient<Database> {
  const auth = { persistSession: false, autoRefreshToken: false };
  return createClient<Database>(DATABASE_URL, SECRET_KEY, { auth });
}

const KEY = ["some", "key", "of", "the", "app"].join("-");
const PERSON = "5e0f0b6e-6f53-4f0e-9d4f-0a6c4a6f0a01";
const USE = "0d1c2b3a-0000-4000-8000-0a6c4a6f0a02";
const GRANT_ID = "0d1c2b3a-0000-4000-8000-0a6c4a6f0a03";
const SAID = "Gasté 5000 en el súper";

const APP: AppAi = {
  connection: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: KEY, baseUrl: null },
  dailyMessages: 15,
  monthlyLimitMicros: 20_000_000,
};

const CLAIM = "POST /rest/v1/rpc/claim_app_ai";
const SETTLE = "POST /rest/v1/rpc/settle_app_ai";

const REQUEST: ChatRequest = {
  system: "You are the assistant of SmartPocket.",
  tools: [],
  messages: [{ role: "user", content: [{ type: "text", text: SAID }] }],
};

const USAGE: LlmUsage = { inputTokens: 1000, outputTokens: 50, cachedInputTokens: 0 };
/** What that costs with that model: 1,000 * 0.1 and a quarter more, and 50 * 0.5. */
const COST = 150;

const settlementSchema = z.object({ cost_micros: z.number() });

type Answer = Result<ChatStep, ChatStepFailure>;

const says = (usage: LlmUsage | null = USAGE): Answer =>
  ok({ parts: [{ type: "text", text: "ok" }], finish: "complete", usage });
const fails = (
  code: ChatStepFailure["code"],
  rest: Partial<ChatStepFailure> = {},
): Answer => err({ code, parts: [], usage: null, ...rest });

let database: DatabaseStub;
let printed: string[];

function uses(app = APP): AppAiUses {
  return createAppAiUses(stubServer(), app);
}

async function granted(kind: AppAiUseKind = "chat", app = APP): Promise<AppAiUse> {
  const claimed = await uses(app).claim({ userId: PERSON, useId: USE, kind });
  if (!claimed.ok) throw new Error(claimed.error.code);
  return claimed.value;
}

function llmOf(...answers: Answer[]): { llm: Pick<LlmPort, "streamChat">; calls: () => number } {
  const left = [...answers];
  let calls = 0;
  return {
    calls: () => calls,
    llm: {
      streamChat: async (): Promise<Answer> => {
        calls += 1;
        const answer = left.shift();
        if (!answer) throw new Error("It was called more than expected");
        return answer;
      },
    },
  };
}

const still = (): AbortSignal => new AbortController().signal;

/** Calls the model of a use so many times, one after the other. */
async function call(
  use: AppAiUse,
  llm: Pick<LlmPort, "streamChat">,
  times: number,
  request = REQUEST,
  signal = still(),
): Promise<Answer[]> {
  const port = use.through(llm);
  const answers: Answer[] = [];
  for (let time = 0; time < times; time += 1) {
    answers.push(await port.streamChat(use.connection, request, signal, () => {}));
  }
  return answers;
}

/** What the use was settled with, each time. */
function settled(): JsonValue[] {
  return database.to(SETTLE).map(({ body }) => body);
}

/** Without tools. */
function bytesOf({ system, messages }: ChatRequest): number {
  return new TextEncoder().encode(`${system}[]${JSON.stringify(messages)}`).length;
}

/** The most that a call with a request can cost: a token for each byte, with what the provider adds. */
function mostOf(request: ChatRequest, inputPrice = 0.125, outputPrice = 0.5): number {
  return Math.ceil((bytesOf(request) + 8_000) * inputPrice + 8_192 * outputPrice);
}

function longRequest(bytes: number): ChatRequest {
  return { ...REQUEST, messages: [{ role: "user", content: [{ type: "text", text: "a".repeat(bytes) }] }] };
}

/** Of so many bytes, with everything. */
function requestOf(bytes: number): ChatRequest {
  return longRequest(bytes - bytesOf(longRequest(0)));
}

beforeEach(() => {
  database = new DatabaseStub();
  database.rows(CLAIM, { answer: "granted", token: GRANT_ID });
  database.rows(SETTLE, true);
  database.install();
  printed = [];
  for (const method of ["log", "warn", "error", "info"] as const) {
    vi.spyOn(console, method).mockImplementation((...values) => {
      printed.push(JSON.stringify(values));
    });
  }
});

afterEach(() => {
  for (const text of [...printed, JSON.stringify(database.calls)]) {
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(SAID);
  }
  for (const text of printed) {
    expect(text).not.toContain(PERSON);
    expect(text).not.toContain(PRIVATE_DETAILS);
  }
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("claiming a use", () => {
  it("asks for the person, with the limits of the app and what it may cost", async () => {
    const use = await granted();

    expect(use.connection).toEqual({ ...APP.connection, paidBy: "app" });
    expect(database.to(CLAIM)).toHaveLength(1);
    expect(database.to(CLAIM)[0]).toMatchObject({
      as: "server",
      body: {
        person: PERSON,
        use_id: USE,
        use_kind: "chat",
        messages_per_day: 15,
        month_limit_micros: 20_000_000,
        reserve_micros: 132_768,
      },
    });
    // The role is not the server's to say.
    expect(JSON.stringify(database.to(CLAIM)[0]?.body)).not.toMatch(/role|premium|admin/);
    expect(database.to(CLAIM)[0]?.signal).not.toBeNull();
    expect(printed).toEqual([]);
  });

  it("reserves for the calls that a chat may make", async () => {
    await granted("chat");
    expect(database.to(CLAIM)[0]?.body).toMatchObject({ use_kind: "chat", reserve_micros: 132_768 });
  });

  it.each(["not_allowed", "daily_limit", "month_limit"] as const)("may be refused: %s", async (code) => {
    database.rows(CLAIM, { answer: code, token: null });
    expect(await uses().claim({ userId: PERSON, useId: USE, kind: "chat" })).toEqual(err({ code }));
  });

  it("tells the owner that the month is over, and of nobody's day", async () => {
    database.rows(CLAIM, { answer: "daily_limit", token: null });
    await uses().claim({ userId: PERSON, useId: USE, kind: "chat" });
    expect(printed).toEqual([]);

    database.rows(CLAIM, { answer: "month_limit", token: null });
    await uses().claim({ userId: PERSON, useId: USE, kind: "chat" });
    expect(printed).toHaveLength(1);
    expect(printed[0]).toContain("AI of the app");
  });

  it.each<[string, () => void]>([
    ["the database fails", (): void => database.answer(CLAIM, FAILURE)],
    ["it does not answer", (): void => database.answer(CLAIM, () => Promise.reject(new TypeError("fetch failed")))],
    ["it says something else", (): void => database.rows(CLAIM, { answer: "maybe", token: GRANT_ID })],
    ["it grants without a token", (): void => database.rows(CLAIM, { answer: "granted", token: null })],
    ["it says nothing", (): void => database.rows(CLAIM, null)],
  ])("is refused when %s", async (_, change) => {
    change();
    const claimed = await uses().claim({ userId: PERSON, useId: USE, kind: "chat" });
    expect(claimed).toEqual(err({ code: "unavailable" }));
    expect(printed.length).toBeGreaterThan(0);
  });
});

describe("settling a use", () => {
  it("says what its calls cost, together", async () => {
    const use = await granted();
    await call(use, llmOf(says(), says()).llm, 2);
    await use.settle();

    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: 2 * COST }]);
    expect(database.to(SETTLE)[0]?.as).toBe("server");
    expect(printed).toEqual([]);
  });

  it.each([
    ["anthropic", "claude-haiku-5-5"],
    ["google", "gemini-3.5-flash-lite"],
    ["deepseek", "deepseek-v4-pro"],
  ] as const)("says whole micros, and never less than it cost: %s %s", async (provider, model) => {
    const connection = { ...APP.connection, provider, model };
    const price = findModel(provider, model);
    const surcharge = provider === "anthropic" ? 1.25 : 1;
    for (let tokens = 1; tokens <= 25; tokens += 1) {
      database.calls.length = 0;
      const usage = { inputTokens: tokens, outputTokens: tokens * 3 + 1, cachedInputTokens: 0 };
      const use = await granted("chat", { ...APP, connection });
      await call(use, llmOf(says(usage), says(usage)).llm, 2);
      await use.settle();

      const { cost_micros: cost } = settlementSchema.parse(settled()[0]);
      const exact =
        2 *
        (usage.inputTokens * (price?.inputPrice ?? 0) * surcharge +
          usage.outputTokens * (price?.outputPrice ?? 0));
      expect(Number.isInteger(cost)).toBe(true);
      expect(cost).toBeGreaterThanOrEqual(exact);
      expect(cost).toBeLessThan(exact + 3);
    }
  });

  it("says that it cost nothing when nothing was sent", async () => {
    await (await granted()).settle();

    const stopped = await granted();
    const { llm, calls } = llmOf();
    const answers = await call(stopped, llm, 1, REQUEST, AbortSignal.abort());
    await stopped.settle();

    expect(answers).toEqual([fails("aborted")]);
    expect(calls()).toBe(0);
    expect(settled()).toEqual([
      { claim: GRANT_ID, cost_micros: 0 },
      { claim: GRANT_ID, cost_micros: 0 },
    ]);
  });

  it.each<[string, Answer]>([
    ["the answer was stopped", fails("aborted")],
    ["it was stopped after some words", fails("aborted", { parts: [{ type: "text", text: "Ano" }] })],
    ["nobody answered", fails("unavailable")],
    ["it broke halfway", fails("unavailable", { parts: [{ type: "text", text: "Ano" }] })],
    ["the key failed inside of an answer", fails("rejected_key")],
    ["the provider does not say what it took", says(null)],
  ])("says the most that a call can cost when nobody knows what it did: %s", async (_, answer) => {
    const use = await granted();
    await call(use, llmOf(answer).llm, 1);
    await use.settle();
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: mostOf(REQUEST) }]);
    expect(mostOf(REQUEST)).toBeLessThan(132_768 / 20);
  });

  it("adds to it what is known of the calls before", async () => {
    const use = await granted();
    await call(use, llmOf(says(), says(), fails("aborted")).llm, 3);
    await use.settle();
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: 2 * COST + mostOf(REQUEST) }]);
  });

  it("says more of a longer request that was cut, up to a part of what was reserved", async () => {
    const usual = requestOf(24_000);
    const longest = requestOf(MAX_APP_AI_REQUEST_BYTES);
    for (const request of [usual, longest]) {
      database.calls.length = 0;
      const use = await granted();
      await call(use, llmOf(fails("aborted")).llm, 1, request);
      await use.settle();
      expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: mostOf(request) }]);
    }
    expect(mostOf(usual)).toBe(8_096);
    expect(mostOf(longest)).toBe(132_768 / 8);
  });

  it.each(["unavailable", "aborted"] as const)(
    "counts what an answer that ended took, also when it failed: %s",
    async (code) => {
      const use = await granted();
      await call(use, llmOf(fails(code, { usage: USAGE, ended: true })).llm, 1);
      await use.settle();
      expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: COST }]);
    },
  );

  it.each(["unavailable", "aborted", "rejected_key"] as const)(
    "says the most of one that did not end, whatever the provider said until then: %s",
    async (code) => {
      const use = await granted();
      await call(use, llmOf(fails(code, { usage: USAGE })).llm, 1);
      await use.settle();
      expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: mostOf(REQUEST) }]);
    },
  );

  it("counts nothing for a call that the provider did not take", async () => {
    const use = await granted();
    await call(use, llmOf(says(), fails("unavailable", { refused: true })).llm, 2);
    await use.settle();
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: COST }]);
  });

  it("says the most of a call that is on its way, and of one whose port broke", async () => {
    const waiting = await granted();
    const port = waiting.through({ streamChat: () => new Promise(() => {}) });
    void port.streamChat(waiting.connection, REQUEST, still(), () => {});
    await waiting.settle();

    const broken = await granted();
    await expect(call(broken, llmOf().llm, 1)).rejects.toThrow();
    await broken.settle();

    const most = { claim: GRANT_ID, cost_micros: mostOf(REQUEST) };
    expect(settled()).toEqual([most, most]);
  });

  it("is after the last call: no other one is made", async () => {
    const use = await granted();
    await use.settle();
    const { llm, calls } = llmOf(says());
    expect(await call(use, llm, 1)).toEqual([fails("unavailable")]);
    expect(calls()).toBe(0);
  });

  it("happens once", async () => {
    const use = await granted();
    expect([await use.settle(), await use.settle()]).toEqual([true, true]);
    expect(settled()).toHaveLength(1);
  });

  const refused = (code: ChatStepFailure["code"]): Answer => fails(code, { refused: true });

  it.each<[string, Answer[]]>([
    ["no model was called", []],
    ["the key was rejected", [refused("rejected_key")]],
    ["there was no credit", [refused("no_credit")]],
    ["the provider had too much to do, twice", [refused("unavailable"), refused("unavailable")]],
  ])("was at 0 when %s", async (_, answers) => {
    const use = await granted();
    await call(use, llmOf(...answers).llm, answers.length);
    expect(await use.settle()).toBe(true);
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: 0 }]);
  });

  it("was at 0 when nothing was sent: it was too late, or too long", async () => {
    const use = await granted();
    const { llm, calls } = llmOf();
    await call(use, llm, 1, REQUEST, AbortSignal.abort());
    await call(use, llm, 1, requestOf(MAX_APP_AI_REQUEST_BYTES + 1));
    expect(calls()).toBe(0);
    expect(await use.settle()).toBe(true);
  });

  it.each<[string, Answer[]]>([
    ["it took something", [says()]],
    ["nobody knows what it took", [says(null)]],
    ["nobody answered", [fails("unavailable")]],
    ["it was cut", [fails("aborted")]],
    ["the key failed inside of an answer", [fails("rejected_key")]],
    ["an answer that ended failed", [fails("unavailable", { usage: USAGE, ended: true })]],
    ["only the second call was refused", [says(), refused("unavailable")]],
    ["only the first call was refused", [refused("unavailable"), fails("aborted")]],
  ])("was not at 0 when %s", async (_, answers) => {
    const use = await granted();
    await call(use, llmOf(...answers).llm, answers.length);
    expect(await use.settle()).toBe(false);
    expect(settlementSchema.parse(settled()[0]).cost_micros).toBeGreaterThan(0);
  });

  it.each<[string, () => void]>([
    ["the database fails", (): void => database.answer(SETTLE, FAILURE)],
    ["it does not answer", (): void => database.answer(SETTLE, () => Promise.reject(new TypeError("fetch failed")))],
    ["it was too late", (): void => database.rows(SETTLE, false)],
  ])("never fails, says so to the owner, and was not at 0: %s", async (_, change) => {
    change();
    // The month keeps what was reserved.
    expect(await (await granted()).settle()).toBe(false);
    expect(printed.length).toBeGreaterThan(0);
  });
});

describe("settling an answer, as its provider writes it", () => {
  const OFFICIAL = [anthropic, openai, google, deepseek];
  const SECOND = [...anthropic.start(), ...anthropic.text("y")];
  const FIRST = [...anthropic.start(), ...anthropic.text("Hola"), ...anthropic.end("stop")];

  /** What the only call of a use was settled with. */
  async function settledWith(
    wire: Wire,
    events: string[],
    how: End = "close",
    request = REQUEST,
  ): Promise<number> {
    vi.stubGlobal("fetch", (input: string | URL, init: RequestInit = {}): Promise<Response> => {
      if (new URL(input).host !== new URL(wire.url).host) return database.fetch(input, init);
      return Promise.resolve(sse(events, how, init.signal ?? null));
    });
    const use = await granted("chat", { ...APP, connection: { ...wire.connection, apiKey: KEY } });
    await call(use, createAiSdkAdapter(), 1, request);
    await use.settle();
    expect(settled()).toHaveLength(1);
    return settlementSchema.parse(settled()[0]).cost_micros;
  }

  function pricesOf({ connection }: Wire): [number, number] {
    const { inputPrice = Number.NaN, outputPrice = Number.NaN } =
      findModel(connection.provider, connection.model) ?? {};
    return [inputPrice * (connection.provider === "anthropic" ? 1.25 : 1), outputPrice];
  }

  afterEach(() => {
    for (const text of printed) expect(text).not.toContain(PROVIDER_TEXT);
  });

  describe.each(OFFICIAL)("$connection.provider", (wire) => {
    const { start, text, partial, end, error } = wire;
    const [inputPrice, outputPrice] = pricesOf(wire);

    it("is what it took when it ended", async () => {
      const cost = await settledWith(wire, [...start(), ...text("Hola"), ...end("stop")]);
      expect(cost).toBe(Math.ceil(100 * inputPrice + 7 * outputPrice));
    });

    it.each<[string, string[], End]>([
      ["it closes", [], "close"],
      ["the connection drops", [], "drop"],
      ["an error arrives", error("overloaded"), "close"],
      ["the key fails", error("key"), "close"],
    ])("is the most that it can cost when it did not end, and %s", async (_, rest, how) => {
      const cost = await settledWith(wire, [...start(), ...text("Hola"), ...partial(), ...rest], how);
      expect(cost).toBe(mostOf(REQUEST, inputPrice, outputPrice));
    });
  });

  it.each<[string, string[]]>([
    ["closes", []],
    ["has an error", google.error("overloaded")],
  ])("is the most for Google, which says what it took in every piece, when the answer %s", async (_, rest) => {
    const piece = data({
      candidates: [{ content: { role: "model", parts: [{ text: "Anoto" }] } }],
      usageMetadata: { promptTokenCount: 9_000, candidatesTokenCount: 10, totalTokenCount: 9_010 },
    });
    const cost = await settledWith(google, [piece, ...rest], "close", requestOf(9_198));
    // And not what that piece says: 9,000 * 1.5 and 10 * 7.5, which is 13,575.
    expect(cost).toBe(87_237);
  });

  it.each<[string, string[], End]>([
    ["only begins", anthropic.start(), "close"],
    ["only begins, and the connection drops", anthropic.start(), "drop"],
    ["closes", SECOND, "close"],
    ["drops", SECOND, "drop"],
    ["has an error", [...SECOND, ...anthropic.error("overloaded")], "close"],
    ["stops without a reason", [...SECOND, ...anthropic.partial()], "close"],
    ["stops without anything", [...anthropic.start(), named("message_stop", {})], "close"],
  ])("is the most for Anthropic when a second message in the same answer %s", async (_, second, how) => {
    const cost = await settledWith(anthropic, [...FIRST, ...second], how);
    expect(cost).toBe(mostOf(REQUEST, ...pricesOf(anthropic)));
  });
});

describe("what a use may cost", () => {
  const { connection } = APP;

  it("is that of every call at its longest", () => {
    // 8 calls of 100,000 tokens of input, with the quarter more of writing the cache of
    // Anthropic, and 8,192 of output: 8 * (12,500 + 4,096).
    expect(reservationMicros(connection, "chat")).toBe(132_768);
    // Ten times the price of the cheapest, for each of the 8 calls.
    expect(reservationMicros({ ...connection, provider: "openai", model: "gpt-6.2-sol" }, "chat")).toBe(
      8 * (100_000 * 2 + 8_192 * 10),
    );
  });

  it("counts as many calls as the chat makes", () => {
    // AUREN checks it against MAX_STEPS of its chat turn; the tool loop of this app (T6)
    // must make no more calls than these.
    expect(MOST_CALLS.chat).toBe(8);
  });

  it("is not known for a model without a price", () => {
    expect(() => reservationMicros({ ...connection, model: "claude-haiku-99" }, "chat")).toThrow();
  });

  it("is never more than what was reserved", async () => {
    const longest: LlmUsage = { inputTokens: 100_000, outputTokens: 8_192, cachedInputTokens: 0 };
    const use = await granted("chat");
    const times = MOST_CALLS.chat;
    const { llm, calls } = llmOf(...Array.from({ length: times }, () => says(longest)));
    const answers = await call(use, llm, times + 1);
    await use.settle();

    expect(calls()).toBe(times);
    expect(answers.at(-1)).toEqual(fails("unavailable"));
    const reserved = reservationMicros(connection, "chat");
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: reserved }]);
    expect(times * (estimateCostMicros(connection, longest) ?? Number.NaN)).toBeLessThan(reserved);
  });

  it("is never more than what was reserved when every call is cut", async () => {
    const use = await granted("chat");
    const times = MOST_CALLS.chat;
    const { llm, calls } = llmOf(...Array.from({ length: times }, () => fails("aborted")));
    await call(use, llm, times + 1, requestOf(MAX_APP_AI_REQUEST_BYTES));
    await use.settle();
    expect(calls()).toBe(times);
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: reservationMicros(connection, "chat") }]);
  });

  it("has the surcharge of the cache only where its marker is sent", () => {
    for (const provider of AI_PROVIDERS) {
      for (const { id: model, inputPrice, outputPrice } of listModels(provider)) {
        const input = 100_000 * inputPrice * (provider === "anthropic" ? 1.25 : 1);
        expect(reservationMicros({ provider, model }, "chat")).toBe(
          MOST_CALLS.chat * Math.ceil(input + 8_192 * outputPrice),
        );
      }
    }
  });

  it("is a whole number of micros, also with prices that are not", () => {
    for (const provider of AI_PROVIDERS) {
      for (const { id: model } of listModels(provider)) {
        expect(Number.isSafeInteger(reservationMicros({ provider, model }, "chat"))).toBe(true);
      }
    }
  });

  it("is kept also when a call took more than it could: no other one is made", async () => {
    const use = await granted();
    // More than all that a chat reserves, in one call.
    const more: LlmUsage = { inputTokens: 1_100_000, outputTokens: 8_192, cachedInputTokens: 0 };
    const { llm, calls } = llmOf(says(more));
    const answers = await call(use, llm, 2);
    await use.settle();

    expect(calls()).toBe(1);
    expect(answers[1]).toEqual(fails("unavailable"));
    // What it took is what it took.
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: 137_500 + 4_096 }]);
  });

  it("is kept by not sending a request that is too long", async () => {
    const use = await granted();
    const { llm, calls } = llmOf(says());
    // A token is at least a byte, and what the provider adds fits in the rest.
    expect(MAX_APP_AI_REQUEST_BYTES).toBeLessThan(100_000);
    const [tooLong] = await call(use, llm, 1, requestOf(MAX_APP_AI_REQUEST_BYTES + 1));
    expect(tooLong).toEqual(fails("unavailable"));
    expect(calls()).toBe(0);
    expect(printed).toHaveLength(1);

    const [sent] = await call(use, llm, 1, requestOf(MAX_APP_AI_REQUEST_BYTES));
    expect(sent).toEqual(says());
    await use.settle();
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: COST }]);
  });

  it("counts the bytes of what is written, and of the tools", async () => {
    const use = await granted();
    const { llm, calls } = llmOf();
    const accents = { ...REQUEST, system: "é".repeat(MAX_APP_AI_REQUEST_BYTES / 2) };
    const tools = {
      ...REQUEST,
      tools: [{ name: "log", description: "a".repeat(MAX_APP_AI_REQUEST_BYTES), inputSchema: z.object({}) }],
    };
    for (const request of [accents, tools]) await call(use, llm, 1, request);
    expect(calls()).toBe(0);
  });
});

describe("what a use of another feature may cost", () => {
  const { connection } = APP;
  const FEATURES = ["receipt_scan", "dictation", "shopping_recommendations"] as const;

  it.each(FEATURES)("%s makes one call, of its own longest request, and reserves that only", (kind) => {
    expect(MOST_CALLS[kind]).toBe(1);
    expect(MOST_REQUEST_BYTES[kind]).toBeLessThan(MAX_APP_AI_REQUEST_BYTES);
    expect(reservationMicros(connection, kind)).toBe(
      Math.ceil((MOST_REQUEST_BYTES[kind] + 8_000) * 0.125 + 8_192 * 0.5),
    );
    expect(reservationMicros(connection, kind)).toBeLessThan(reservationMicros(connection, "chat"));
  });

  it("leaves the chat as it was", () => {
    expect(MOST_REQUEST_BYTES.chat).toBe(MAX_APP_AI_REQUEST_BYTES);
    expect(reservationMicros(connection, "chat")).toBe(132_768);
  });

  it.each(FEATURES)("%s is claimed with its kind and what it reserves", async (kind) => {
    await granted(kind);
    expect(database.to(CLAIM)[0]?.body).toMatchObject({
      use_kind: kind,
      reserve_micros: reservationMicros(connection, kind),
    });
  });

  it.each(FEATURES)("%s never spends more than it reserved: no call after its longest", async (kind) => {
    const longest: LlmUsage = {
      inputTokens: MOST_REQUEST_BYTES[kind] + 8_000,
      outputTokens: 8_192,
      cachedInputTokens: 0,
    };
    const use = await granted(kind);
    const { llm, calls } = llmOf(says(longest));
    const answers = await call(use, llm, 2);
    await use.settle();

    expect(calls()).toBe(1);
    expect(answers[1]).toEqual(fails("unavailable"));
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: reservationMicros(connection, kind) }]);
  });

  it.each(FEATURES)("%s does not send a request longer than its own most", async (kind) => {
    const use = await granted(kind);
    const { llm, calls } = llmOf(says());
    const [tooLong] = await call(use, llm, 1, requestOf(MOST_REQUEST_BYTES[kind] + 1));
    expect(tooLong).toEqual(fails("unavailable"));
    expect(calls()).toBe(0);

    const [sent] = await call(use, llm, 1, requestOf(MOST_REQUEST_BYTES[kind]));
    expect(sent).toEqual(says());
    expect(calls()).toBe(1);
  });
});

describe("a call with photos", () => {
  const photo = (bytes = 1): PhotoPart => new PhotoPart(new Uint8Array(bytes));
  /** With so many photos, and as many bytes of text as it takes to be of that size in all. */
  function withPhotos(photos: number, textBytes: number): ChatRequest {
    const request = requestOf(textBytes);
    const [message] = request.messages;
    if (message?.role !== "user") throw new Error("It is not of a person");
    const list = Array.from({ length: photos }, () => photo());
    const with_ = { ...request, messages: [{ ...message, photos: list }] };
    // What the photos add to what is written: their place in the list, and nothing of them.
    const extra = bytesOf(with_) - bytesOf(request);
    return { ...requestOf(textBytes - extra), messages: [{ ...firstOf(textBytes - extra), photos: list }] };
  }
  function firstOf(bytes: number): UserMessage {
    const [message] = requestOf(bytes).messages;
    if (message?.role !== "user") throw new Error("It is not of a person");
    return message;
  }
  const priced = AI_PROVIDERS.flatMap((provider) =>
    listModels(provider)
      .filter(({ id }) => takesPhotos(provider, id))
      .map(({ id }) => ({ provider, model: id, perPhoto: PHOTO_TOKENS[provider]?.most ?? Number.NaN })),
  );

  it("is of models whose photos have a known cost", () => {
    expect(priced.length).toBeGreaterThan(3);
    for (const { perPhoto } of priced) expect(perPhoto).toBeGreaterThan(0);
  });

  it.each(priced)("costs no more than its reservation, at its longest: $provider $model", async ({ provider, model, perPhoto }) => {
    const app: AppAi = { ...APP, connection: { ...APP.connection, provider, model } };
    const longest: LlmUsage = { inputTokens: 100_000, outputTokens: 8_192, cachedInputTokens: 0 };
    const use = await granted("chat", app);
    const { llm, calls } = llmOf(...Array.from({ length: 8 }, () => says(longest)));
    const request = withPhotos(3, MAX_APP_AI_REQUEST_BYTES - 3 * perPhoto);

    await call(use, llm, 9, request);
    await use.settle();

    expect(calls()).toBe(8);
    const reserved = reservationMicros(app.connection, "chat");
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: reserved }]);
    expect(database.to(CLAIM)[0]?.body).toMatchObject({ reserve_micros: reserved });
  });

  it.each(priced)("is not made when it takes more than that with its photos: $provider $model", async ({ provider, model, perPhoto }) => {
    const app: AppAi = { ...APP, connection: { ...APP.connection, provider, model } };
    const use = await granted("chat", app);
    const { llm, calls } = llmOf(says());
    const request = withPhotos(3, MAX_APP_AI_REQUEST_BYTES - 3 * perPhoto + 1);

    expect((await call(use, llm, 1, request))[0]).toEqual(fails("unavailable"));
    expect(calls()).toBe(0);
    await use.settle();
    expect(settled()).toEqual([{ claim: GRANT_ID, cost_micros: 0 }]);
  });

  it("settles at its bound when it is stopped, with its photos", async () => {
    const use = await granted();
    const { llm } = llmOf(fails("aborted"));
    const request = withPhotos(3, 2_000);
    await call(use, llm, 1, request);
    await use.settle();
    expect(settled()).toEqual([
      { claim: GRANT_ID, cost_micros: Math.ceil((bytesOf(request) + 3 * 1369 + 8_000) * 0.125 + 8_192 * 0.5) },
    ]);
  });

  it("is not made when nobody knows what its photos may cost", async () => {
    const known = PHOTO_TOKENS.anthropic;
    Reflect.set(PHOTO_TOKENS, "anthropic", null);
    try {
      const use = await granted();
      const { llm, calls } = llmOf();
      expect((await call(use, llm, 1, withPhotos(1, 2_000)))[0]).toEqual(fails("unavailable"));
      expect(calls()).toBe(0);

      // Without photos it is as any other.
      const { llm: other, calls: others } = llmOf(says());
      await call(use, other, 1, requestOf(2_000));
      expect(others()).toBe(1);
    } finally {
      Reflect.set(PHOTO_TOKENS, "anthropic", known);
    }
  });

  it("does not count the bytes of the photos as if they were text", async () => {
    const use = await granted();
    const { llm, calls } = llmOf(says());
    const heavy = { ...firstOf(1_000), photos: [photo(300 * 1024), photo(300 * 1024), photo(300 * 1024)] };
    await call(use, llm, 1, { ...requestOf(1_000), messages: [heavy] });
    expect(calls()).toBe(1);
  });
});

describe("a call that fails", () => {
  it.each(["rejected_key", "no_credit", "model_unavailable", "unavailable"] as const)(
    "is told to the owner, with its code and nothing else: %s",
    async (code) => {
      const use = await granted("chat");
      const [answer] = await call(use, llmOf(fails(code)).llm, 1);
      expect(answer).toEqual(fails(code));
      expect(printed).toHaveLength(1);
      expect(printed[0]).toContain(code);
      expect(printed[0]).toContain("chat");
    },
  );

  it("is not one that somebody stopped", async () => {
    await call(await granted(), llmOf(fails("aborted")).llm, 1);
    expect(printed).toEqual([]);
  });

  it("gets what is asked as it is", async () => {
    const use = await granted();
    const streamChat = vi.fn<LlmPort["streamChat"]>(async (_connection, _request, _signal, onText) => {
      onText("Hola");
      return says();
    });
    const heard: string[] = [];
    const signal = still();
    const port = use.through({ streamChat });
    await port.streamChat(use.connection, REQUEST, signal, (text) => void heard.push(text));

    expect(heard).toEqual(["Hola"]);
    expect(streamChat).toHaveBeenCalledExactlyOnceWith(
      use.connection,
      REQUEST,
      signal,
      expect.any(Function),
    );
  });
});

describe("the AI of the app of this deployment", () => {
  it("is none without its variables", () => {
    for (const name of ["APP_AI_PROVIDER", "APP_AI_MODEL", "APP_AI_DAILY_MESSAGES", "APP_AI_MONTHLY_USD"]) {
      vi.stubEnv(name, "");
    }
    // The rest of the app has a key of Gemini all the same.
    vi.stubEnv("GEMINI_API_KEY", KEY);
    expect(appAiUsesOf(stubServer())).toBeNull();
    expect(printed).toEqual([]);
  });

  it("is the one of the variables, Gemini with GEMINI_API_KEY", async () => {
    vi.stubEnv("APP_AI_PROVIDER", "");
    vi.stubEnv("APP_AI_MODEL", "");
    vi.stubEnv("GEMINI_API_KEY", KEY);
    vi.stubEnv("APP_AI_DAILY_MESSAGES", "7");
    vi.stubEnv("APP_AI_MONTHLY_USD", "20");
    const appAi = appAiUsesOf(stubServer());
    expect(appAi?.model).toEqual({ provider: "google", model: "gemini-3.5-flash-lite" });

    const claimed = await appAi?.claim({ userId: PERSON, useId: USE, kind: "chat" });
    expect(claimed).toMatchObject({ ok: true });
    expect(database.to(CLAIM)[0]?.body).toMatchObject({
      messages_per_day: 7,
      month_limit_micros: 20_000_000,
      // 8 calls of Gemini 3.5 Flash-Lite at their longest: 8 * (100,000 * 0.3 + 8,192 * 2.5).
      reserve_micros: 403_840,
    });
  });
});
