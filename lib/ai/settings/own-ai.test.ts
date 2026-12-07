import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import { z } from "zod";
import type { CheckedBaseUrl } from "@/lib/ai/base-url-guard";
import { decryptApiKey, encryptApiKey } from "@/lib/ai/encryption";
import type { LlmFailureCode } from "@/lib/ai/llm-port";
import type { KeyCheck } from "@/lib/ai/validate-key";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Database } from "@/types/database";
import { NO_AI_ERRORS, OWN_AI_REPLIES } from "./ai-form";
import type { AiError, DeleteError, ModelError } from "./ai-form";
import { changeOwnModel, deleteOwnKey, readOwnAi, replyStatus, saveOwnKey } from "./own-ai";
import type { OwnAiDeps } from "./own-ai";

// The clients are real ones; only the network under them is fake. No provider is called:
// `validateKey` and `checkBaseUrl` are stand-ins.

const API_URL = "http://supabase.test";
const SECRET_KEY = "server-secret-key";
const PUBLISHABLE_KEY = "browser-publishable-key";
const USER_ID = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER_ID = "11111111-27f6-4b4d-9f43-6e1f1bd9d7a1";
/** Nothing that any provider would take. */
const API_KEY = "sk-test-0123456789abcdwxyz";
const STORED_KEY = "sk-ant-stored-0123456789abcd";
const VALIDATED_AT = "2026-12-01T10:00:00+00:00";
const TABLE = "/rest/v1/user_ai_credentials";
const LIMITER = "/rest/v1/rpc/take_attempt";

interface SentRequest {
  method: string;
  path: string;
  params: [string, string][];
  /** Which client sent it: the server's key or the person's. */
  as: "server" | "person" | null;
  body: string | null;
}

interface Reply {
  status: number;
  body: string | null;
}

const replies = new Map<string, Reply>();
const network = vi.fn<typeof fetch>(async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  const reply = replies.get(`${init?.method ?? "GET"} ${url.pathname}`);
  if (!reply) throw new TypeError(`Unexpected request: ${init?.method ?? "GET"} ${url.pathname}`);
  return new Response(reply.body, {
    status: reply.status,
    headers: { "Content-Type": "application/json" },
  });
});

function answer(request: string, status: number, body: object | boolean | null): void {
  replies.set(request, { status, body: body === null ? null : JSON.stringify(body) });
}

function sent(): SentRequest[] {
  return network.mock.calls.map(([input, init]) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const apiKey = new Headers(init?.headers).get("apikey");
    return {
      method: init?.method ?? "GET",
      path: url.pathname,
      params: [...url.searchParams.entries()],
      as: apiKey === SECRET_KEY ? "server" : apiKey === PUBLISHABLE_KEY ? "person" : null,
      body: typeof init?.body === "string" ? init.body : null,
    };
  });
}

function sentTo(method: string, path: string): SentRequest[] {
  return sent().filter((request) => request.method === method && request.path === path);
}

function writes(): SentRequest[] {
  return sent().filter(({ method, path }) => method !== "GET" && path === TABLE);
}

/** What was written to the table, as a row. */
function writtenRow(): Record<string, string | null> {
  const [write] = writes();
  const row = z.record(z.string(), z.string().nullable()).parse(JSON.parse(write?.body ?? "null"));
  return row;
}

const auth = { persistSession: false, autoRefreshToken: false };
const validateKey = vi.fn<OwnAiDeps["validateKey"]>();
const checkBaseUrl = vi.fn<OwnAiDeps["checkBaseUrl"]>();
let log: MockInstance<typeof console.error>;

function deps(): OwnAiDeps {
  return {
    server: createClient<Database>(API_URL, SECRET_KEY, { auth, global: { fetch: network } }),
    person: createClient<Database>(API_URL, PUBLISHABLE_KEY, { auth, global: { fetch: network } }),
    validateKey,
    checkBaseUrl,
  };
}

function form(...fields: [string, string][]): FormData {
  const data = new FormData();
  for (const [name, value] of fields) data.set(name, value);
  return data;
}

const KEY_FIELDS: [string, string][] = [
  ["provider", "deepseek"],
  ["model", "deepseek-flash"],
  ["apiKey", ` ${API_KEY} `],
];

const COMPATIBLE_FIELDS: [string, string][] = [
  ["provider", "openai_compatible"],
  ["modelName", " acme/llm-2 "],
  ["baseUrl", "https://API.example.com/v1/"],
  ["apiKey", API_KEY],
];

function checked(baseUrl: string): Result<CheckedBaseUrl, never> {
  return ok({ baseUrl, addresses: [{ address: "203.0.114.7", family: 4 }] });
}

function storedRow(changes: object = {}): object {
  return {
    provider: "anthropic",
    model: "claude-haiku-5-5",
    base_url: null,
    key_ciphertext: encryptApiKey(STORED_KEY, { userId: USER_ID, provider: "anthropic" }),
    key_last4: "abcd",
    status: "valid",
    validated_at: VALIDATED_AT,
    ...changes,
  };
}

/** Nothing that leaves this module may hold a key, in any form. */
function expectPrivate(value: object): void {
  const text = JSON.stringify(value);
  expect(text).not.toContain(API_KEY);
  expect(text).not.toContain(STORED_KEY);
  expect(text).not.toContain("ciphertext");
  expect(text).not.toContain("v1.");
}

function expectPrivateLog(): void {
  expectPrivate(log.mock.calls);
}

beforeEach(() => {
  log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("AI_KEY_ENCRYPTION_SECRET", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SECRET_KEY);
  validateKey.mockResolvedValue(ok("valid"));
  checkBaseUrl.mockImplementation(async (value) => checked(value.toLowerCase().replace(/\/$/, "")));
  answer(`POST ${TABLE}`, 201, null);
  answer("POST /rest/v1/ai_usage", 201, null);
  answer(`POST ${LIMITER}`, 200, true);
});

afterEach(() => {
  replies.clear();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("saveOwnKey", () => {
  it("checks the new key and stores it encrypted, as the server, and answers without it", async () => {
    const before = Date.now();
    const saved = await saveOwnKey(deps(), USER_ID, form(...KEY_FIELDS));

    expect(saved).toEqual(ok({ provider: "deepseek", model: "deepseek-flash" }));
    expect(validateKey).toHaveBeenCalledExactlyOnceWith(
      { provider: "deepseek", model: "deepseek-flash", apiKey: API_KEY, baseUrl: null },
      expect.any(Function),
    );
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ as: "server", method: "POST" });
    // The answer of the write would bring the ciphertext back: nothing is asked for.
    expect(writes()[0]?.params).not.toContainEqual(["select", expect.anything()]);

    const { key_ciphertext: ciphertext, validated_at: validatedAt, ...row } = writtenRow();
    expect(row).toEqual({
      user_id: USER_ID,
      provider: "deepseek",
      model: "deepseek-flash",
      base_url: null,
      key_last4: "wxyz",
      status: "valid",
    });
    expect(Date.parse(String(validatedAt))).toBeGreaterThanOrEqual(before);
    expect(decryptApiKey(String(ciphertext), { userId: USER_ID, provider: "deepseek" })).toEqual(
      ok(API_KEY),
    );
    expect(JSON.stringify(writes())).not.toContain(API_KEY);
    expectPrivate(saved);
  });

  it("is of the person of the session, whatever the form says", async () => {
    await saveOwnKey(deps(), USER_ID, form(...KEY_FIELDS, ["user_id", OTHER_ID], ["userId", OTHER_ID]));

    expect(writtenRow().user_id).toBe(USER_ID);
    expect(JSON.stringify(sent())).not.toContain(OTHER_ID);
  });

  it("records the check in the usage of the person, without the key", async () => {
    validateKey.mockImplementation(async (_connection, record) => {
      const check: KeyCheck = {
        usage: { inputTokens: 1_000, outputTokens: 20, cachedInputTokens: 0 },
        outcome: "ok",
      };
      await record(check);
      return ok("valid");
    });
    await saveOwnKey(deps(), USER_ID, form(...KEY_FIELDS));

    const [usage] = sentTo("POST", "/rest/v1/ai_usage");
    expect(usage?.as).toBe("server");
    expect(JSON.parse(usage?.body ?? "null")).toMatchObject({
      user_id: USER_ID,
      provider: "deepseek",
      model: "deepseek-flash",
      purpose: "key_check",
      input_tokens: 1_000,
      output_tokens: 20,
      outcome: "ok",
      paid_by: "person",
    });
    expect(usage?.body).not.toContain(API_KEY);
  });

  it("stores the address as it was checked, not as it was typed", async () => {
    expect(await saveOwnKey(deps(), USER_ID, form(...COMPATIBLE_FIELDS))).toEqual(
      ok({ provider: "openai_compatible", model: "acme/llm-2" }),
    );

    expect(checkBaseUrl).toHaveBeenCalledExactlyOnceWith("https://API.example.com/v1/");
    expect(validateKey.mock.calls[0]?.[0].baseUrl).toBe("https://api.example.com/v1");
    expect(writtenRow()).toMatchObject({
      provider: "openai_compatible",
      model: "acme/llm-2",
      base_url: "https://api.example.com/v1",
    });
  });

  it.each([
    ["private_address", "base_url_unreachable"],
    ["unresolved", "base_url_unreachable"],
    ["not_https", "base_url_not_https"],
    ["has_credentials", "base_url_invalid"],
  ] as const)("never reaches an address that is refused: %s", async (code, field) => {
    checkBaseUrl.mockResolvedValue(err({ code }));

    expect(await saveOwnKey(deps(), USER_ID, form(...COMPATIBLE_FIELDS))).toMatchObject(
      err({ code: "invalid_input", fields: { baseUrl: field } }),
    );
    expect(validateKey).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });

  it.each<[LlmFailureCode, object]>([
    ["rejected_key", { code: "invalid_input", fields: { apiKey: "key_rejected" } }],
    ["model_unavailable", { code: "invalid_input", fields: { model: "model_unavailable" } }],
    ["no_tool_support", { code: "invalid_input", fields: { model: "model_without_tools" } }],
    ["invalid_base_url", { code: "invalid_input", fields: { baseUrl: "base_url_not_api" } }],
    ["no_credit", { code: "key_without_credit" }],
    ["unavailable", { code: "provider_unavailable" }],
  ])("stores nothing when the check says %s, and says it", async (code, expected) => {
    validateKey.mockResolvedValue(err({ code }));
    const outcome = await saveOwnKey(deps(), USER_ID, form(...KEY_FIELDS));

    expect(outcome).toMatchObject({ ok: false, error: expected });
    expectPrivate(outcome);
    expect(writes()).toEqual([]);
    expectPrivateLog();
  });

  it.each<[[string, string], object]>([
    [["provider", ""], { provider: "provider_required" }],
    [["provider", "acme"], { provider: "provider_required" }],
    [["model", "claude-haiku-5-5"], { model: "model_required" }],
    [["apiKey", " "], { apiKey: "key_required" }],
    [["apiKey", "sk-ant-api03-of-anthropic"], { apiKey: "key_of_another_provider" }],
  ])("checks nothing with %j", async (field, fields) => {
    const outcome = await saveOwnKey(deps(), USER_ID, form(...KEY_FIELDS, field));

    expect(outcome).toMatchObject(err({ code: "invalid_input", fields }));
    expect(validateKey).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
  });

  it("logs nothing private when the key cannot be stored", async () => {
    answer(`POST ${TABLE}`, 500, { code: "XX000", message: `failed with ${API_KEY}` });

    expect(await saveOwnKey(deps(), USER_ID, form(...KEY_FIELDS))).toEqual(
      err({ code: "unexpected" }),
    );
    expect(log).toHaveBeenCalled();
    expectPrivateLog();
  });
});

describe("readOwnAi", () => {
  it("shows the provider, the model and the last characters of the key, as the person", async () => {
    answer(`GET ${TABLE}`, 200, [
      { provider: "anthropic", model: "claude-haiku-5-5", base_url: null, key_last4: "abcd", status: "valid" },
    ]);

    const read = await readOwnAi(deps());
    expect(read).toEqual(
      ok({ provider: "anthropic", model: "claude-haiku-5-5", baseUrl: null, last4: "abcd", status: "valid" }),
    );
    expect(OWN_AI_REPLIES.GET.parse(read)).toEqual(read);

    const [request] = sent();
    expect(request?.as).toBe("person");
    // The policies give the person their own row; the grants, only these columns.
    expect(request?.params).toEqual([["select", "provider,model,base_url,key_last4,status"]]);
  });

  it("says that a key was rejected", async () => {
    answer(`GET ${TABLE}`, 200, [
      { provider: "openai", model: "gpt-6-luna", base_url: null, key_last4: "wxyz", status: "invalid" },
    ]);

    expect(await readOwnAi(deps())).toMatchObject(ok({ status: "invalid", last4: "wxyz" }));
  });

  it("is nothing without a key", async () => {
    answer(`GET ${TABLE}`, 200, []);

    expect(await readOwnAi(deps())).toEqual(ok(null));
  });

  it("fails without saying what the database said", async () => {
    answer(`GET ${TABLE}`, 500, { code: "XX000", message: "row of someone" });

    expect(await readOwnAi(deps())).toEqual(err({ code: "unexpected" }));
    expect(JSON.stringify(log.mock.calls)).not.toContain("row of someone");
  });
});

describe("changeOwnModel", () => {
  const modelFields: [string, string][] = [
    ["provider", "anthropic"],
    ["model", "claude-opus-5-5"],
  ];

  beforeEach(() => {
    answer(`GET ${TABLE}`, 200, [storedRow()]);
    answer(`PATCH ${TABLE}`, 200, [{ user_id: USER_ID }]);
  });

  it("checks the new model with the stored key, and stores only the model", async () => {
    expect(await changeOwnModel(deps(), USER_ID, form(...modelFields))).toEqual(
      ok({ provider: "anthropic", model: "claude-opus-5-5" }),
    );

    expect(validateKey).toHaveBeenCalledExactlyOnceWith(
      { provider: "anthropic", model: "claude-opus-5-5", apiKey: STORED_KEY, baseUrl: null },
      expect.any(Function),
    );
    const [read] = sentTo("GET", TABLE);
    expect(read).toMatchObject({ as: "server" });
    expect(read?.params).toContainEqual(["user_id", `eq.${USER_ID}`]);

    expect(writes()).toHaveLength(1);
    const [write] = writes();
    expect(write).toMatchObject({ as: "server", method: "PATCH" });
    expect(JSON.parse(write?.body ?? "null")).toEqual({ model: "claude-opus-5-5" });
    expect(write?.params).toEqual(
      expect.arrayContaining([
        ["user_id", `eq.${USER_ID}`],
        ["provider", "eq.anthropic"],
        ["validated_at", `eq.${VALIDATED_AT}`],
        ["select", "user_id"],
      ]),
    );
  });

  it("says so when the key was changed meanwhile", async () => {
    answer(`PATCH ${TABLE}`, 200, []);

    expect(await changeOwnModel(deps(), USER_ID, form(...modelFields))).toEqual(
      err({ code: "changed_elsewhere" }),
    );
  });

  it("marks as valid a key that was not, once its provider takes it", async () => {
    answer(`GET ${TABLE}`, 200, [storedRow({ status: "invalid" })]);
    const before = Date.now();

    expect(await changeOwnModel(deps(), USER_ID, form(...modelFields))).toMatchObject({ ok: true });
    const { validated_at: validatedAt, ...row } = writtenRow();
    expect(row).toEqual({ model: "claude-opus-5-5", status: "valid" });
    expect(Date.parse(String(validatedAt))).toBeGreaterThanOrEqual(before);
  });

  it("uses the stored address, never one in the form", async () => {
    answer(`GET ${TABLE}`, 200, [
      storedRow({
        provider: "openai_compatible",
        model: "acme/llm-1",
        base_url: "https://api.example.com/v1",
        key_ciphertext: encryptApiKey(STORED_KEY, { userId: USER_ID, provider: "openai_compatible" }),
      }),
    ]);

    const fields: [string, string][] = [
      ["provider", "openai_compatible"],
      ["modelName", "acme/llm-2"],
      ["baseUrl", "https://evil.example/v1"],
    ];
    expect(await changeOwnModel(deps(), USER_ID, form(...fields))).toEqual(
      ok({ provider: "openai_compatible", model: "acme/llm-2" }),
    );
    expect(checkBaseUrl).toHaveBeenCalledExactlyOnceWith("https://api.example.com/v1");
    expect(validateKey.mock.calls[0]?.[0]).toMatchObject({ baseUrl: "https://api.example.com/v1" });
  });

  it.each<[LlmFailureCode, object]>([
    ["rejected_key", { code: "key_refused" }],
    ["model_unavailable", { code: "invalid_input", fields: { model: "model_unavailable" } }],
    ["invalid_base_url", { code: "address_unusable" }],
    ["no_credit", { code: "key_without_credit" }],
    ["unavailable", { code: "provider_unavailable" }],
  ])("keeps the model when the check says %s, and says it", async (code, expected) => {
    validateKey.mockResolvedValue(err({ code }));
    const outcome = await changeOwnModel(deps(), USER_ID, form(...modelFields));

    expect(outcome).toEqual(err(expected));
    expect(writes()).toEqual([]);
    expectPrivateLog();
  });

  it.each<[string, () => object]>([
    ["is not one", () => storedRow({ key_ciphertext: "v1.not-a-key" })],
    [
      "is of another person",
      () => storedRow({ key_ciphertext: encryptApiKey(STORED_KEY, { userId: OTHER_ID, provider: "anthropic" }) }),
    ],
    [
      "is of another provider",
      () => storedRow({ key_ciphertext: encryptApiKey(STORED_KEY, { userId: USER_ID, provider: "openai" }) }),
    ],
  ])("asks for the key again when what is stored %s", async (_, stored) => {
    answer(`GET ${TABLE}`, 200, [stored()]);
    const outcome = await changeOwnModel(deps(), USER_ID, form(...modelFields));

    expect(outcome).toEqual(err({ code: "key_unreadable" }));
    expect(validateKey).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
    expectPrivateLog();
  });

  it.each<[string, () => object[], [string, string][]]>([
    ["for another provider than the stored one", () => [storedRow()], [["provider", "openai"], ["model", "gpt-6-luna"]]],
    ["without a key", () => [], modelFields],
  ])("is refused %s", async (_, rows, fields) => {
    answer(`GET ${TABLE}`, 200, rows());

    expect(await changeOwnModel(deps(), USER_ID, form(...fields))).toEqual(
      err({ code: "changed_elsewhere" }),
    );
    expect(validateKey).not.toHaveBeenCalled();
  });

  it("checks nothing with a model that is not of the list", async () => {
    expect(
      await changeOwnModel(deps(), USER_ID, form(["provider", "anthropic"], ["model", "gpt-6-luna"])),
    ).toEqual(err({ code: "invalid_input", fields: { model: "model_required" } }));
    expect(validateKey).not.toHaveBeenCalled();
  });
});

describe("deleteOwnKey", () => {
  const shown: [string, string][] = [
    ["provider", "anthropic"],
    ["last4", "abcd"],
  ];

  it("deletes the key that the person saw, as the server, and only theirs", async () => {
    answer(`DELETE ${TABLE}`, 200, [{ user_id: USER_ID }]);

    expect(await deleteOwnKey(deps(), USER_ID, form(...shown, ["user_id", OTHER_ID]))).toEqual(
      ok("deleted"),
    );
    const [request] = sent();
    expect(request).toMatchObject({ as: "server", method: "DELETE", path: TABLE });
    expect(request?.params).toEqual(
      expect.arrayContaining([
        ["user_id", `eq.${USER_ID}`],
        ["provider", "eq.anthropic"],
        ["key_last4", "eq.abcd"],
        ["select", "user_id"],
      ]),
    );
    expect(JSON.stringify(sent())).not.toContain(OTHER_ID);
  });

  it("says when another key took its place meanwhile, or there was none", async () => {
    answer(`DELETE ${TABLE}`, 200, []);

    expect(await deleteOwnKey(deps(), USER_ID, form(...shown))).toEqual(
      err({ code: "changed_elsewhere" }),
    );
  });

  it("deletes nothing without saying which key", async () => {
    expect(await deleteOwnKey(deps(), USER_ID, form(["provider", "anthropic"]))).toEqual(
      err({ code: "changed_elsewhere" }),
    );
    expect(sent()).toEqual([]);
  });

  it("fails without saying what the database said", async () => {
    answer(`DELETE ${TABLE}`, 500, { code: "XX000", message: "row of someone" });

    expect(await deleteOwnKey(deps(), USER_ID, form(...shown))).toEqual(err({ code: "unexpected" }));
    expect(JSON.stringify(log.mock.calls)).not.toContain("row of someone");
  });
});

describe("the limit of the key checks", () => {
  const modelFields: [string, string][] = [
    ["provider", "anthropic"],
    ["model", "claude-opus-5-5"],
  ];

  beforeEach(() => {
    answer(`GET ${TABLE}`, 200, [storedRow()]);
    answer(`PATCH ${TABLE}`, 200, [{ user_id: USER_ID }]);
  });

  it.each<[string, () => Promise<Result<object, AiError | ModelError>>]>([
    ["another key", () => saveOwnKey(deps(), USER_ID, form(...COMPATIBLE_FIELDS))],
    ["another model", () => changeOwnModel(deps(), USER_ID, form(...modelFields))],
  ])("counts each check of %s, as the server, without saying whose it is", async (_, send) => {
    await send();

    const asked = sentTo("POST", LIMITER);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ as: "server" });
    expect(JSON.parse(asked[0]?.body ?? "null")).toEqual({
      attempt_key: expect.stringMatching(/^[0-9a-f]{64}$/),
      max_attempts: 10,
      window_seconds: 600,
    });
    expect(asked[0]?.body).not.toContain(USER_ID);
  });

  it.each<[string, () => Promise<Result<object, AiError | ModelError>>]>([
    ["another key", () => saveOwnKey(deps(), USER_ID, form(...COMPATIBLE_FIELDS))],
    ["another model", () => changeOwnModel(deps(), USER_ID, form(...modelFields))],
  ])("past it, refuses %s without calling anyone or storing anything", async (_, send) => {
    answer(`POST ${LIMITER}`, 200, false);

    expect(await send()).toEqual(err({ code: "rate_limited" }));
    expect(checkBaseUrl).not.toHaveBeenCalled();
    expect(validateKey).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
    expect(sentTo("POST", "/rest/v1/ai_usage")).toEqual([]);
  });

  it("checks nothing of a form that is wrong", async () => {
    await saveOwnKey(deps(), USER_ID, form(["provider", "deepseek"]));

    expect(sentTo("POST", LIMITER)).toEqual([]);
  });
});

describe("replyStatus", () => {
  it.each<[Result<string, AiError | ModelError | DeleteError>, number]>([
    [ok("deleted"), 200],
    [err({ code: "invalid_input", fields: NO_AI_ERRORS }), 422],
    [err({ code: "key_unreadable" }), 422],
    [err({ code: "key_refused" }), 422],
    [err({ code: "address_unusable" }), 422],
    [err({ code: "changed_elsewhere" }), 409],
    [err({ code: "key_without_credit" }), 402],
    [err({ code: "rate_limited" }), 429],
    [err({ code: "provider_unavailable" }), 503],
    [err({ code: "unexpected" }), 500],
  ])("answers %j with %i", (result, status) => {
    expect(replyStatus(result)).toBe(status);
  });
});
