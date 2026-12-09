import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import { z } from "zod";
import type { Database } from "@/types/database";
import { LIMITER_BUDGET_MS, withinLimit } from "./attempt-limits";

// Ported from AUREN's src/modules/auth/attempt-limits.test.ts: the limit of the key checks.
// The client is a real one with the server's key; only the network under it is fake, and it
// is given to the client, never stubbed in the global scope.

const API_URL = "http://supabase.test";
const SECRET_KEY = "server-secret-key";
const USER_ID = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER_ID = "11111111-27f6-4b4d-9f43-6e1f1bd9d7a1";

interface LimiterCall {
  method: string;
  url: string;
  headers: string;
  body: string;
  signal: AbortSignal | null;
}

let log: MockInstance<typeof console.error>;

beforeEach(() => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SECRET_KEY);
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface Limiter {
  server: SupabaseClient<Database>;
  calls: LimiterCall[];
}

function limiter(answer: () => Response | Promise<Response>): Limiter {
  const calls: LimiterCall[] = [];
  const network = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    calls.push({
      method: init.method ?? "GET",
      url: input instanceof Request ? input.url : input.toString(),
      headers: JSON.stringify([...new Headers(init.headers)]),
      body: typeof init.body === "string" ? init.body : "",
      signal: init.signal ?? null,
    });
    return answer();
  };
  const server = createClient<Database>(API_URL, SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: network },
  });
  return { server, calls };
}

const askedSchema = z.strictObject({
  attempt_key: z.string(),
  max_attempts: z.number(),
  window_seconds: z.number(),
});

function asked(call?: LimiterCall): z.infer<typeof askedSchema> {
  return askedSchema.parse(JSON.parse(call?.body ?? "{}"));
}

async function keyOf(subject: string): Promise<string> {
  const { server, calls } = limiter(() => Response.json(true));
  await withinLimit(server, "key_check", subject);
  return asked(calls[0]).attempt_key;
}

function expectLoggedWithoutPrivateData(): void {
  expect(log).toHaveBeenCalledOnce();
  const logged = JSON.stringify(log.mock.calls);
  expect(logged).toContain("key_check");
  for (const text of [USER_ID, "private text", SECRET_KEY]) {
    expect(logged).not.toContain(text);
  }
}

describe("withinLimit", () => {
  it("key_check: 10 times in 10 minutes, asked as the server", async () => {
    const { server, calls } = limiter(() => Response.json(true));
    await withinLimit(server, "key_check", USER_ID);

    expect(calls.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `POST ${API_URL}/rest/v1/rpc/take_attempt`,
    ]);
    expect(calls[0]?.headers).toContain(SECRET_KEY);
    expect(asked(calls[0])).toEqual({
      attempt_key: expect.stringMatching(/^[0-9a-f]{64}$/),
      max_attempts: 10,
      window_seconds: 10 * 60,
    });
  });

  it("chat_turn: 30 messages to the agent in 5 minutes, with a key of its own", async () => {
    const { server, calls } = limiter(() => Response.json(true));
    await withinLimit(server, "chat_turn", USER_ID);

    expect(asked(calls[0])).toEqual({
      attempt_key: expect.stringMatching(/^[0-9a-f]{64}$/),
      max_attempts: 30,
      window_seconds: 5 * 60,
    });
    expect(asked(calls[0]).attempt_key).not.toBe(await keyOf(USER_ID));
  });

  it("web_search: 20 searches of the web of the agent a day, with a key of its own", async () => {
    const { server, calls } = limiter(() => Response.json(true));
    await withinLimit(server, "web_search", USER_ID);
    await withinLimit(server, "chat_turn", USER_ID);

    expect(asked(calls[0])).toEqual({
      attempt_key: expect.stringMatching(/^[0-9a-f]{64}$/),
      max_attempts: 20,
      window_seconds: 24 * 60 * 60,
    });
    expect(asked(calls[0]).attempt_key).not.toBe(asked(calls[1]).attempt_key);
  });

  it.each([true, false])("says what the database says: %s", async (allowed) => {
    const { server } = limiter(() => Response.json(allowed));

    expect(await withinLimit(server, "key_check", USER_ID)).toBe(allowed);
    expect(log).not.toHaveBeenCalled();
  });

  it("asks nothing when there is nobody to count", async () => {
    const { server, calls } = limiter(() => Response.json(false));

    expect(await withinLimit(server, "key_check", null)).toBe(true);
    expect(calls).toEqual([]);
  });

  it("never sends who it is: not in the address, the headers or the body", async () => {
    const { server, calls } = limiter(() => Response.json(true));
    await withinLimit(server, "key_check", USER_ID);
    const sent = JSON.stringify(calls);

    for (const text of [USER_ID, USER_ID.toUpperCase(), btoa(USER_ID)]) {
      expect(sent).not.toContain(text);
    }
  });

  it("uses the same key for one person, however the id is written", async () => {
    const key = await keyOf(USER_ID);

    expect(await keyOf(USER_ID)).toBe(key);
    expect(await keyOf(` ${USER_ID.toUpperCase()} `)).toBe(key);
  });

  it("uses another key for another person and another secret", async () => {
    const keys = [await keyOf(USER_ID), await keyOf(OTHER_ID)];
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "another-server-secret-key");
    keys.push(await keyOf(USER_ID));

    expect(new Set(keys).size).toBe(keys.length);
  });

  describe("goes on, and logs nothing private,", () => {
    it.each([
      ["the database refuses", 403, { code: "42501", message: `private text ${USER_ID}` }],
      ["the function is not there", 404, { code: "PGRST202", message: "private text", hint: USER_ID }],
      ["the database is down", 503, { message: "private text" }],
      ["it answers nothing", 200, null],
      ["it answers a text", 200, "private text"],
      ["it answers a number", 200, 0],
      ["it answers a list", 200, [false]],
      ["it answers an object", 200, { allowed: false }],
    ])("when %s", async (_, status, body) => {
      const { server, calls } = limiter(() => Response.json(body, { status }));

      expect(await withinLimit(server, "key_check", USER_ID)).toBe(true);
      expect(calls).toHaveLength(1);
      expectLoggedWithoutPrivateData();
    });

    it.each([
      ["a page instead of an answer", (): Response => new Response("<html>private text</html>")],
      ["an error page", (): Response => new Response("<html>private text</html>", { status: 502 })],
      ["no content", (): Response => new Response(null, { status: 204 })],
    ])("when it gets %s", async (_, answer) => {
      const { server } = limiter(answer);

      expect(await withinLimit(server, "key_check", USER_ID)).toBe(true);
      expectLoggedWithoutPrivateData();
    });

    it("when the database refuses the connection", async () => {
      const { server, calls } = limiter(() => {
        throw new TypeError(`private text ${USER_ID}`);
      });

      expect(await withinLimit(server, "key_check", USER_ID)).toBe(true);
      expect(calls).toHaveLength(1);
      expectLoggedWithoutPrivateData();
    });

    it("when there is no secret to hide who it is with", async () => {
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
      const { server, calls } = limiter(() => Response.json(false));

      expect(await withinLimit(server, "key_check", USER_ID)).toBe(true);
      expect(calls).toEqual([]);
      expectLoggedWithoutPrivateData();
    });

    it.each([
      ["does not answer", (): Promise<Response> => new Promise<Response>(() => {})],
      ["does not finish its answer", (): Response => new Response(new ReadableStream())],
      [
        "answers too late",
        (): Promise<Response> =>
          new Promise((resolve) => {
            setTimeout(() => resolve(Response.json(false)), LIMITER_BUDGET_MS + 1);
          }),
      ],
    ])("when the database %s, without waiting for it", async (_, answer) => {
      vi.useFakeTimers();
      const { server, calls } = limiter(answer);
      const attempt = withinLimit(server, "key_check", USER_ID);
      await vi.advanceTimersByTimeAsync(LIMITER_BUDGET_MS);

      expect(await attempt).toBe(true);
      expect(calls[0]?.signal?.aborted).toBe(true);
      expectLoggedWithoutPrivateData();
    });
  });

  it("waits for an answer that is in time, and leaves no timer behind", async () => {
    vi.useFakeTimers();
    const { server } = limiter(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(Response.json(false)), LIMITER_BUDGET_MS - 1);
        }),
    );
    const attempt = withinLimit(server, "key_check", USER_ID);
    await vi.advanceTimersByTimeAsync(LIMITER_BUDGET_MS - 1);

    expect(await attempt).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(log).not.toHaveBeenCalled();
  });
});
