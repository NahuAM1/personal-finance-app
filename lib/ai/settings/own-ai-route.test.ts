import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { encryptApiKey } from "@/lib/ai/encryption";
import { ok } from "@/lib/result";
import type { Database } from "@/types/database";
import type { ProviderChecks } from "./own-ai";
import { ownAiHandlers } from "./own-ai-route";

// /api/ai-key as the browser meets it (app/api/ai-key/route.ts only gives it its clients): who
// it is comes from the session, the body is bounded, and no answer holds the key. The Supabase
// clients are real ones over a fake network; the provider and the lookup of a server are
// stand-ins that the handlers are given, so nothing leaves this machine. No module is replaced:
// the files of the unit project share their modules.

const fakes = {
  validateKey: vi.fn<ProviderChecks["validateKey"]>(),
  checkBaseUrl: vi.fn<ProviderChecks["checkBaseUrl"]>(),
};

const API_URL = "http://supabase.test";
const SECRET_KEY = "server-secret-key";
const PUBLISHABLE_KEY = "browser-publishable-key";
const USER_ID = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER_ID = "11111111-27f6-4b4d-9f43-6e1f1bd9d7a1";
/** Nothing that any provider would take. */
const API_KEY = "sk-test-0123456789abcdwxyz";
const ROUTE = "http://localhost/api/ai-key";
const TABLE = "/rest/v1/user_ai_credentials";
const LIMITER = "/rest/v1/rpc/take_attempt";
/** Of the route. */
const MAX_BODY_BYTES = 16 * 1024;

const USER: User = {
  id: USER_ID,
  app_metadata: {},
  user_metadata: {},
  aud: "authenticated",
  created_at: "2026-12-01T10:00:00Z",
};

interface SentRequest {
  method: string;
  path: string;
  params: [string, string][];
  body: string | null;
}

const replies = new Map<string, { status: number; body: string | null }>();
const network = vi.fn<typeof fetch>(async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  const reply = replies.get(`${init?.method ?? "GET"} ${url.pathname}`);
  if (!reply) throw new TypeError(`Unexpected request: ${init?.method ?? "GET"} ${url.pathname}`);
  return new Response(reply.body, { status: reply.status, headers: { "Content-Type": "application/json" } });
});

function answer(request: string, status: number, body: object | boolean | null): void {
  replies.set(request, { status, body: body === null ? null : JSON.stringify(body) });
}

function sent(): SentRequest[] {
  return network.mock.calls.map(([input, init]) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    return {
      method: init?.method ?? "GET",
      path: url.pathname,
      params: [...url.searchParams.entries()],
      body: typeof init?.body === "string" ? init.body : null,
    };
  });
}

const auth = { persistSession: false, autoRefreshToken: false };
let signedIn = true;

function personClient(): SupabaseClient<Database> {
  const person = createClient<Database>(API_URL, PUBLISHABLE_KEY, { auth, global: { fetch: network } });
  // Signed out, the real client says that there is no session, without asking anyone.
  if (signedIn) vi.spyOn(person.auth, "getUser").mockResolvedValue({ data: { user: USER }, error: null });
  return person;
}

function serverClient(): SupabaseClient<Database> {
  return createClient<Database>(API_URL, SECRET_KEY, { auth, global: { fetch: network } });
}

const { GET, PUT, PATCH, DELETE } = ownAiHandlers(
  () => ({ person: personClient(), server: serverClient }),
  fakes,
);

function form(...fields: [string, string][]): FormData {
  const data = new FormData();
  for (const [name, value] of fields) data.set(name, value);
  return data;
}

function request(method: string, body: BodyInit | null = null, headers: HeadersInit = {}): NextRequest {
  return new NextRequest(ROUTE, { method, body, headers });
}

type Handler = (request: NextRequest) => Promise<Response>;

type StreamedInit = NonNullable<ConstructorParameters<typeof NextRequest>[1]> & { duplex: "half" };

const HANDLERS: [string, Handler][] = [
  ["GET", () => GET()],
  ["PUT", PUT],
  ["PATCH", PATCH],
  ["DELETE", DELETE],
];
const WITH_BODY = HANDLERS.filter(([method]) => method !== "GET");

const KEY_FIELDS: [string, string][] = [
  ["provider", "deepseek"],
  ["model", "deepseek-flash"],
  ["apiKey", API_KEY],
];

const replySchema = z.union([
  z.strictObject({ ok: z.literal(true), value: z.json() }),
  z.strictObject({ ok: z.literal(false), error: z.strictObject({ code: z.string() }).loose() }),
]);

beforeEach(() => {
  signedIn = true;
  vi.stubEnv("AI_KEY_ENCRYPTION_SECRET", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SECRET_KEY);
  vi.spyOn(console, "error").mockImplementation(() => {});
  fakes.validateKey.mockResolvedValue(ok("valid"));
  fakes.checkBaseUrl.mockImplementation(async (value) =>
    ok({ baseUrl: value, addresses: [{ address: "203.0.114.7", family: 4 }] }),
  );
  answer(`POST ${TABLE}`, 201, null);
  answer(`GET ${TABLE}`, 200, []);
  answer(`DELETE ${TABLE}`, 200, [{ user_id: USER_ID }]);
  answer("POST /rest/v1/ai_usage", 201, null);
  answer(`POST ${LIMITER}`, 200, true);
});

afterEach(() => {
  replies.clear();
  network.mockClear();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("without a session", () => {
  it.each(HANDLERS)("%s answers 401 and touches nothing", async (method, handle) => {
    signedIn = false;
    const body = method === "GET" ? null : form(...KEY_FIELDS, ["last4", "wxyz"]);

    const response = await handle(request(method, body));

    expect(response.status).toBe(401);
    expect(sent()).toEqual([]);
    expect(fakes.validateKey).not.toHaveBeenCalled();
  });
});

describe("whose AI it is", () => {
  it("is of the person of the session when a key is stored, whatever the body says", async () => {
    const response = await PUT(request("PUT", form(...KEY_FIELDS, ["user_id", OTHER_ID], ["userId", OTHER_ID])));

    expect(response.status).toBe(200);
    const [write] = sent().filter(({ method, path }) => method === "POST" && path === TABLE);
    expect(JSON.parse(write?.body ?? "null")).toMatchObject({ user_id: USER_ID });
    expect(JSON.stringify(sent())).not.toContain(OTHER_ID);
  });

  it("is of the person of the session when the key is deleted, whatever the body says", async () => {
    const body = form(["provider", "deepseek"], ["last4", "wxyz"], ["user_id", OTHER_ID]);
    const response = await DELETE(request("DELETE", body));

    expect(response.status).toBe(200);
    const [deleted] = sent().filter(({ method }) => method === "DELETE");
    expect(deleted?.params).toContainEqual(["user_id", `eq.${USER_ID}`]);
    expect(JSON.stringify(sent())).not.toContain(OTHER_ID);
  });

  it("is of the person of the session when the model changes, whatever the body says", async () => {
    const body = form(["provider", "anthropic"], ["model", "claude-opus-5-5"], ["user_id", OTHER_ID]);
    await PATCH(request("PATCH", body));

    const [read] = sent().filter(({ method, path }) => method === "GET" && path === TABLE);
    expect(read?.params).toContainEqual(["user_id", `eq.${USER_ID}`]);
    expect(JSON.stringify(sent())).not.toContain(OTHER_ID);
  });
});

describe("no answer holds the key", () => {
  it.each<[string, [string, string][]]>([
    ["once it is stored", KEY_FIELDS],
    ["when a field is missing", [["model", "deepseek-flash"], ["apiKey", API_KEY]]],
    ["when it is of another provider", [["provider", "anthropic"], ["model", "claude-haiku-5-5"], ["apiKey", API_KEY]]],
    // The person pasted it where the model goes: the answer names the model.
    [
      "when it was typed as the model too",
      [["provider", "openai_compatible"], ["modelName", API_KEY], ["baseUrl", "https://api.example.com/v1"], ["apiKey", API_KEY]],
    ],
  ])("%s", async (_, fields) => {
    const response = await PUT(request("PUT", form(...fields)));
    const text = await response.text();

    expect(replySchema.safeParse(JSON.parse(text)).success).toBe(true);
    expect(text).not.toContain(API_KEY);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("when the provider refuses it", async () => {
    fakes.validateKey.mockResolvedValue({ ok: false, error: { code: "rejected_key" } });

    const response = await PUT(request("PUT", form(...KEY_FIELDS)));

    expect(response.status).toBe(422);
    expect(await response.text()).not.toContain(API_KEY);
  });
});

describe("the limit of the key checks", () => {
  it.each<[string, Handler, FormData]>([
    ["PUT", PUT, form(...KEY_FIELDS)],
    ["PATCH", PATCH, form(["provider", "anthropic"], ["model", "claude-opus-5-5"])],
  ])("past it, %s answers 429 with the reason, and calls no provider", async (method, handle, body) => {
    answer(`GET ${TABLE}`, 200, [
      {
        provider: "anthropic",
        model: "claude-haiku-5-5",
        base_url: null,
        key_ciphertext: encryptApiKey("sk-ant-stored-0123456789abcd", { userId: USER_ID, provider: "anthropic" }),
        key_last4: "abcd",
        status: "valid",
        validated_at: "2026-12-01T10:00:00+00:00",
      },
    ]);
    answer(`POST ${LIMITER}`, 200, false);

    const response = await handle(request(method, body));

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ ok: false, error: { code: "rate_limited" } });
    expect(fakes.validateKey).not.toHaveBeenCalled();
    expect(fakes.checkBaseUrl).not.toHaveBeenCalled();
  });
});

describe("the size of the body", () => {
  /** Past the bound by one byte, as an urlencoded form. */
  const tooLarge = (): string => `apiKey=${"k".repeat(MAX_BODY_BYTES - "apiKey=".length + 1)}`;
  const urlencoded = { "content-type": "application/x-www-form-urlencoded" };

  it.each(WITH_BODY)("%s refuses a body past 16 KB, without reading a field of it", async (method, handle) => {
    const response = await handle(request(method, tooLarge(), urlencoded));

    expect(response.status).toBe(413);
    expect(await response.text()).not.toContain("kkkk");
    expect(sent()).toEqual([]);
    expect(fakes.validateKey).not.toHaveBeenCalled();
  });

  it("refuses it also when it comes in pieces, without saying how long it is", async () => {
    const bytes = new TextEncoder().encode(tooLarge());
    const pieces = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let at = 0; at < bytes.length; at += 1024) controller.enqueue(bytes.slice(at, at + 1024));
        controller.close();
      },
    });
    // A body that is a stream goes one way only: Node asks for it, the DOM types do not know it.
    const init: StreamedInit = { method: "PUT", body: pieces, headers: urlencoded, duplex: "half" };
    const response = await PUT(new NextRequest(ROUTE, init));

    expect(response.status).toBe(413);
    expect(sent()).toEqual([]);
  });

  it("takes a body of 16 KB", async () => {
    const fields = `provider=deepseek&model=deepseek-flash&apiKey=${API_KEY}&note=`;
    const body = fields + "n".repeat(MAX_BODY_BYTES - fields.length);

    const response = await PUT(request("PUT", body, urlencoded));

    expect(body).toHaveLength(MAX_BODY_BYTES);
    expect(response.status).toBe(200);
    expect(fakes.validateKey).toHaveBeenCalledOnce();
  });
});
