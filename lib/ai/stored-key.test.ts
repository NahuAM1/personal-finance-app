import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { err, ok } from "@/lib/result";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import type { Database } from "@/types/database";
import { encryptApiKey } from "./encryption";
import { markKeyRejected, readKey, readKeyStatus } from "./stored-key";
import type { KeyClients, StoredKey } from "./stored-key";

// The clients are real ones; only the network under them is fake.

const API_URL = "http://supabase.test";
const SECRET_KEY = "server-secret-key";
const PUBLISHABLE_KEY = "browser-publishable-key";
const USER_ID = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER_USER_ID = "11111111-27f6-4b4d-9f43-6e1f1bd9d7a1";
const API_KEY = "sk-ant-api03-0123456789abcdef";
const VALIDATED_AT = "2026-12-01T10:00:00+00:00";
const KEY_COLUMNS = "provider,model,base_url,key_ciphertext,status,validated_at";

interface SentRequest {
  method: string;
  path: string;
  params: [string, string][];
  apiKey: string | null;
  body: string | null;
}

const network = vi.fn<typeof fetch>();

function answer(status: number, body: string | null): void {
  network.mockImplementation(
    async () => new Response(body, { status, headers: { "Content-Type": "application/json" } }),
  );
}

function answerRows(rows: object[]): void {
  answer(200, JSON.stringify(rows));
}

function answerError(code: string): void {
  answer(500, JSON.stringify({ code, message: `failed with ${API_KEY}`, details: null, hint: null }));
}

function sentRequests(): SentRequest[] {
  return network.mock.calls.map(([input, init]) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    return {
      method: init?.method ?? "GET",
      path: url.pathname,
      params: [...url.searchParams.entries()],
      apiKey: new Headers(init?.headers).get("apikey"),
      body: typeof init?.body === "string" ? init.body : null,
    };
  });
}

/** The service-role client that the app builds, from lib/supabase-admin. */
function serverClients(): Pick<KeyClients, "server"> {
  return { server: createSupabaseAdminClient() };
}

/** A client with a person's session: only what the grants and policies give them. */
function personClients(): Pick<KeyClients, "person"> {
  return { person: createClient<Database>(API_URL, PUBLISHABLE_KEY) };
}

function credentialRow(changes: object = {}): object {
  return {
    provider: "anthropic",
    model: "claude-haiku-5-5",
    base_url: null,
    key_ciphertext: encryptApiKey(API_KEY, { userId: USER_ID, provider: "anthropic" }),
    status: "valid",
    validated_at: VALIDATED_AT,
    ...changes,
  };
}

/** Silences the console and gives back what it was asked to print. */
function captureConsole(): () => string {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  );
  return (): string => JSON.stringify(spies.map((spy) => spy.mock.calls));
}

beforeEach(() => {
  vi.stubEnv("AI_KEY_ENCRYPTION_SECRET", randomBytes(32).toString("base64"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", API_URL);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SECRET_KEY);
  vi.stubGlobal("fetch", network);
  network.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("readKey", () => {
  it("reads the row of that person with the server client and decrypts the key", async () => {
    answerRows([credentialRow()]);

    expect(await readKey(serverClients(), USER_ID)).toEqual(
      ok({
        connection: {
          provider: "anthropic",
          model: "claude-haiku-5-5",
          baseUrl: null,
          apiKey: API_KEY,
        },
        validatedAt: VALIDATED_AT,
      }),
    );
    expect(sentRequests()).toEqual([
      {
        method: "GET",
        path: "/rest/v1/user_ai_credentials",
        params: [
          ["select", KEY_COLUMNS],
          ["user_id", `eq.${USER_ID}`],
        ],
        apiKey: SECRET_KEY,
        body: null,
      },
    ]);
  });

  it("gives the base URL of another compatible provider", async () => {
    const ciphertext = encryptApiKey(API_KEY, { userId: USER_ID, provider: "openai_compatible" });
    answerRows([
      credentialRow({
        provider: "openai_compatible",
        model: "acme/llm",
        base_url: "https://api.example.com/v1",
        key_ciphertext: ciphertext,
      }),
    ]);

    const key = await readKey(serverClients(), USER_ID);

    expect(key.ok && key.value.connection).toEqual({
      provider: "openai_compatible",
      model: "acme/llm",
      baseUrl: "https://api.example.com/v1",
      apiKey: API_KEY,
    });
  });

  it("answers no_key when the person has none", async () => {
    answerRows([]);
    expect(await readKey(serverClients(), USER_ID)).toEqual(err({ code: "no_key" }));
  });

  it("answers rejected_key, without decrypting it, when the provider rejected it", async () => {
    answerRows([credentialRow({ status: "invalid", key_ciphertext: "v1.not-a-key" })]);
    expect(await readKey(serverClients(), USER_ID)).toEqual(err({ code: "rejected_key" }));
  });

  // Functions: the secret is set before each test, after the table is built.
  it.each<[string, () => object]>([
    [
      "of another person",
      (): object => ({
        key_ciphertext: encryptApiKey(API_KEY, { userId: OTHER_USER_ID, provider: "anthropic" }),
      }),
    ],
    ["of another provider", (): object => ({ provider: "openai" })],
    ["that was altered", (): object => ({ key_ciphertext: `v1.${"A".repeat(40)}` })],
  ])("answers unreadable_key to a key %s, printing neither key nor ciphertext", async (_, changes) => {
    answerRows([credentialRow(changes())]);
    const printed = captureConsole();

    expect(await readKey(serverClients(), USER_ID)).toEqual(err({ code: "unreadable_key" }));
    expect(printed()).not.toContain(API_KEY);
    expect(printed()).not.toContain("v1.");
  });

  it("answers unreadable_key when the encryption secret changed", async () => {
    answerRows([credentialRow()]);
    vi.stubEnv("AI_KEY_ENCRYPTION_SECRET", randomBytes(32).toString("base64"));

    expect(await readKey(serverClients(), USER_ID)).toEqual(err({ code: "unreadable_key" }));
  });

  it.each<[string, object]>([
    ["an unknown provider", { provider: "acme" }],
    ["an unknown status", { status: "pending" }],
    ["no ciphertext", { key_ciphertext: null }],
  ])("answers unavailable to a row with %s", async (_, changes) => {
    answerRows([credentialRow(changes)]);
    const printed = captureConsole();

    expect(await readKey(serverClients(), USER_ID)).toEqual(err({ code: "unavailable" }));
    expect(printed()).not.toContain(API_KEY);
  });

  it("answers unavailable when the database fails, and logs only its code", async () => {
    answerError("XX000");
    const printed = captureConsole();

    expect(await readKey(serverClients(), USER_ID)).toEqual(err({ code: "unavailable" }));
    expect(printed()).toContain("XX000");
    expect(printed()).not.toContain(API_KEY);
  });
});

describe("markKeyRejected", () => {
  const STORED: StoredKey = {
    connection: {
      provider: "anthropic",
      model: "claude-haiku-5-5",
      baseUrl: null,
      apiKey: API_KEY,
    },
    validatedAt: VALIDATED_AT,
  };

  it("marks only that key of that person as invalid, with the server client", async () => {
    answer(204, null);

    await markKeyRejected(serverClients(), USER_ID, STORED);

    expect(sentRequests()).toEqual([
      {
        method: "PATCH",
        path: "/rest/v1/user_ai_credentials",
        params: [
          ["user_id", `eq.${USER_ID}`],
          ["validated_at", `eq.${VALIDATED_AT}`],
        ],
        apiKey: SECRET_KEY,
        body: JSON.stringify({ status: "invalid" }),
      },
    ]);
  });

  it("does not throw when the database fails, and prints no key", async () => {
    answerError("XX000");
    const printed = captureConsole();

    await expect(markKeyRejected(serverClients(), USER_ID, STORED)).resolves.toBeUndefined();
    expect(printed()).toContain("XX000");
    expect(printed()).not.toContain(API_KEY);
  });
});

describe("readKeyStatus", () => {
  it("reads the status with the person's client, never the ciphertext", async () => {
    answerRows([{ status: "valid", provider: "anthropic", model: "claude-haiku-5-5" }]);

    expect(await readKeyStatus(personClients())).toEqual(ok({ status: "valid", takesPhotos: true }));
    expect(sentRequests()).toEqual([
      {
        method: "GET",
        path: "/rest/v1/user_ai_credentials",
        params: [["select", "status,provider,model"]],
        apiKey: PUBLISHABLE_KEY,
        body: null,
      },
    ]);
  });

  it.each<[object, { status: string; takesPhotos: boolean }]>([
    [
      { status: "invalid", provider: "anthropic", model: "claude-haiku-5-5" },
      { status: "invalid", takesPhotos: true },
    ],
    [
      { status: "valid", provider: "openai_compatible", model: "acme/llm" },
      { status: "valid", takesPhotos: false },
    ],
    [
      { status: "valid", provider: "anthropic", model: "retired-model" },
      { status: "valid", takesPhotos: false },
    ],
  ])("tells whether the model of %j takes photos", async (row, status) => {
    answerRows([row]);
    expect(await readKeyStatus(personClients())).toEqual(ok(status));
  });

  it.each<[string, object[]]>([
    ["no key", []],
    ["a row it does not understand", [{ status: "pending", provider: "anthropic", model: "m" }]],
  ])("answers null to %s", async (_, rows) => {
    answerRows(rows);
    expect(await readKeyStatus(personClients())).toEqual(ok(null));
  });

  it("answers unavailable when the database fails", async () => {
    answerError("42501");
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await readKeyStatus(personClients())).toEqual(err({ code: "unavailable" }));
  });
});
