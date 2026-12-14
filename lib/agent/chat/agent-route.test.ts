import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import { scriptedLlm, callsTool, writes } from "@/lib/ai/testing/scripted-llm";
import type { StorageFailure } from "@/lib/agent/tools/finance-ports";
import type { Change } from "@/lib/agent/tools/finance-ports";
import { InMemoryAgentSql } from "@/lib/agent/tools/in-memory-agent-sql";
import { InMemoryFinance } from "@/lib/agent/tools/in-memory-finance";
import { InMemoryMemory } from "@/lib/agent/tools/in-memory-memory";
import { createMarketData } from "@/lib/agent/tools/market-data";
import type { TurnBusy } from "@/lib/agent/conversation/stored-turn";
import { runChatTurn } from "@/lib/agent/turn/chat-turn";
import type { TurnEvent, TurnFailure, TurnOutcome } from "@/lib/agent/turn/chat-turn";
import { InMemoryConversation } from "@/lib/agent/turn/in-memory-conversation";
import type { Database } from "@/types/database";
import { agentHandlers } from "./agent-route";
import type { AgentRouteDeps } from "./agent-route";
import { chatEventSchema, chatHistorySchema } from "./chat-view";
import type { ChatEvent, ChatMessageView } from "./chat-view";

// /api/agent as the browser meets it (app/api/agent/route.ts only gives it its clients and the
// real turn): who it is comes only from the session, the body is bounded and says only what
// was written, and the answer is one line of JSON per event, with the result last. The turn
// is a stand-in, or the real one over stores in memory and a scripted model: nothing leaves
// this machine, and no module is replaced.

const API_URL = "http://supabase.test";
const USER_ID = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER_ID = "11111111-27f6-4b4d-9f43-6e1f1bd9d7a1";
const MESSAGE_ID = "2b9d6c8e-1f2a-4b3c-8d4e-5f6a7b8c9d0e";
const ANSWER_ID = "3c0e7d9f-2a3b-4c4d-9e5f-6a7b8c9d0e1f";
const ROUTE = "http://localhost/api/agent";

const USER: User = {
  id: USER_ID,
  app_metadata: { role: "premium" },
  user_metadata: { full_name: "Sofía Pérez" },
  aud: "authenticated",
  created_at: "2026-12-01T10:00:00Z",
};

const CREATED: Change = { kind: "created", table: "transactions", id: "4d1f8e0a-3b4c-4d5e-8f6a-7b8c9d0e1f2a" };
const DEPOSITED: Change = {
  kind: "goal_deposited",
  table: "expense_plans",
  id: "5e2a9f1b-4c5d-4e6f-9a7b-8c9d0e1f2a3b",
  amount: 1_000,
};

const network = vi.fn<typeof fetch>(async () => {
  throw new TypeError("No request is expected");
});
const auth = { persistSession: false, autoRefreshToken: false };
let signedIn = true;
let person: SupabaseClient<Database>;
let server: SupabaseClient<Database>;

function personClient(): SupabaseClient<Database> {
  person = createClient<Database>(API_URL, "browser-key", { auth, global: { fetch: network } });
  if (signedIn) vi.spyOn(person.auth, "getUser").mockResolvedValue({ data: { user: USER }, error: null });
  return person;
}

function serverClient(): SupabaseClient<Database> {
  server = createClient<Database>(API_URL, "server-key", { auth, global: { fetch: network } });
  return server;
}

type RunTurn = AgentRouteDeps["runTurn"];
type Ran = Result<TurnOutcome, TurnFailure | TurnBusy>;

const deps = {
  withinLimit: vi.fn<AgentRouteDeps["withinLimit"]>(),
  runTurn: vi.fn<RunTurn>(),
  readHistory: vi.fn<AgentRouteDeps["readHistory"]>(),
};

const { GET, POST } = agentHandlers(() => ({ person: personClient(), server: serverClient }), deps);

function outcome(rest: Partial<TurnOutcome> = {}): TurnOutcome {
  return {
    status: "complete",
    reason: null,
    userMessageId: MESSAGE_ID,
    assistantMessageId: ANSWER_ID,
    useId: MESSAGE_ID,
    paidBy: "person",
    ownKeyFailure: null,
    changes: [],
    actions: [],
    ...rest,
  };
}

/** A turn that says these events, and then ends as it is told. */
function turnThat(events: TurnEvent[], ended: Ran): RunTurn {
  return async (_, { emit }) => {
    for (const event of events) emit(event);
    return ended;
  };
}

function sending(body: string, headers: HeadersInit = { "content-type": "application/json" }): Request {
  return new Request(ROUTE, { method: "POST", headers, body });
}

function said(text: string): Request {
  return sending(JSON.stringify({ text }));
}

async function linesOf(response: Response): Promise<ChatEvent[]> {
  const text = await response.text();
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => chatEventSchema.parse(JSON.parse(line)));
}

const replySchema = z.strictObject({ code: z.string(), error: z.string() });

/** What a JSON reply says, with nothing else in it. */
async function replyOf(response: Response): Promise<z.infer<typeof replySchema>> {
  return replySchema.parse(await response.json());
}

beforeEach(() => {
  signedIn = true;
  deps.withinLimit.mockResolvedValue(true);
  deps.runTurn.mockImplementation(turnThat([{ type: "accepted", messageId: MESSAGE_ID }], ok(outcome())));
  deps.readHistory.mockResolvedValue(ok([]));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  deps.withinLimit.mockReset();
  deps.runTurn.mockReset();
  deps.readHistory.mockReset();
});

describe("who it is", () => {
  it.each([
    ["GET", (): Promise<Response> => GET()],
    ["POST", (): Promise<Response> => POST(said("hola"))],
  ])("%s answers 401 without a session, and runs nothing", async (_, call) => {
    signedIn = false;

    const response = await call();

    expect(response.status).toBe(401);
    expect(z.strictObject({ error: z.string() }).parse(await response.json())).toEqual({ error: "Unauthorized" });
    expect(deps.runTurn).not.toHaveBeenCalled();
    expect(deps.readHistory).not.toHaveBeenCalled();
    expect(deps.withinLimit).not.toHaveBeenCalled();
  });

  it("runs the turn of the person of the session, with their own client and the server's", async () => {
    await (await POST(said("  gasté 2500 en café  "))).text();

    expect(deps.runTurn).toHaveBeenCalledOnce();
    const [clients, input] = deps.runTurn.mock.calls[0] ?? [];
    expect(clients?.person).toBe(person);
    expect(clients?.server).toBe(server);
    expect(input?.person).toEqual({ userId: USER_ID, role: "premium", displayName: "Sofía" });
    expect(input?.text).toBe("gasté 2500 en café");
    expect(deps.withinLimit).toHaveBeenCalledExactlyOnceWith(server, USER_ID);
  });

  it.each([
    ["the user", { userId: OTHER_ID }],
    ["the person", { person: { userId: OTHER_ID } }],
    ["the message", { messageId: MESSAGE_ID }],
    ["the id", { id: MESSAGE_ID }],
    ["the use", { useId: MESSAGE_ID }],
    ["the role", { role: "premium" }],
  ])("the body cannot choose %s: 400, and nothing runs", async (_, extra) => {
    const response = await POST(sending(JSON.stringify({ text: "hola", ...extra })));

    expect(response.status).toBe(400);
    expect(await replyOf(response)).toEqual({
      code: "invalid_request",
      error: "No pudimos leer el mensaje. Probá de nuevo.",
    });
    expect(deps.runTurn).not.toHaveBeenCalled();
  });

  it("reads the history of the person of the session, with their own client", async () => {
    await GET();

    expect(deps.readHistory).toHaveBeenCalledExactlyOnceWith(person, USER_ID);
  });
});

describe("the body", () => {
  it.each([
    ["is not JSON", sending("text=hola", { "content-type": "application/x-www-form-urlencoded" }), 415, "unsupported_media_type"],
    ["is not valid JSON", sending("{text"), 400, "invalid_request"],
    ["has no text", sending("{}"), 400, "invalid_request"],
    ["has a text that is not one", sending(JSON.stringify({ text: 12 })), 400, "invalid_request"],
    ["is larger than 32 KB", sending(JSON.stringify({ text: "a".repeat(33 * 1024) })), 413, "too_large"],
  ])("that %s is refused, and nothing runs", async (_, request, status, code) => {
    const response = await POST(request);

    expect(response.status).toBe(status);
    expect((await replyOf(response)).code).toBe(code);
    expect(deps.runTurn).not.toHaveBeenCalled();
    expect(deps.withinLimit).not.toHaveBeenCalled();
  });

  it("is refused past its length, whatever its length says", async () => {
    const huge = new ReadableStream<Uint8Array>({
      pull(controller): void {
        controller.enqueue(new TextEncoder().encode("a".repeat(16 * 1024)));
      },
    });
    // Node needs `duplex` to send a stream; the types of the DOM do not know it.
    const init: RequestInit & { duplex: "half" } = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: huge,
      duplex: "half",
    };
    const request = new Request(ROUTE, init);

    const response = await POST(request);

    expect(response.status).toBe(413);
    expect(deps.runTurn).not.toHaveBeenCalled();
  });
});

describe("the limit of messages", () => {
  it("refuses the 31st message in 5 minutes, with 429, before anything runs", async () => {
    deps.withinLimit.mockResolvedValue(false);

    const response = await POST(said("hola"));

    expect(response.status).toBe(429);
    expect(await replyOf(response)).toEqual({
      code: "too_many_turns",
      error: "Mandaste muchos mensajes seguidos. Esperá unos minutos y probá de nuevo.",
    });
    expect(deps.runTurn).not.toHaveBeenCalled();
  });
});

describe("the answer", () => {
  it("streams one JSON per line as the turn says it, and the result last", async () => {
    deps.runTurn.mockImplementation(
      turnThat(
        [
          { type: "accepted", messageId: MESSAGE_ID },
          { type: "text", step: 1, text: "Anotado" },
          { type: "tool", step: 1, toolCallId: "c1", toolName: "add_movement", output: { ok: true, id: CREATED.id } },
          { type: "tool", step: 1, toolCallId: "c2", toolName: "get_dollar_rates", output: { ok: true, rates: [{ name: "Blue", buy: 1200, sell: 1230 }] } },
          { type: "text", step: 2, text: " el café." },
        ],
        ok(outcome({ changes: [CREATED, DEPOSITED], actions: ["open_receipt_scanner"] })),
      ),
    );

    const response = await POST(said("gasté 2500 en café"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/x-ndjson; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store, no-transform");
    expect(await linesOf(response)).toEqual([
      { type: "accepted", messageId: MESSAGE_ID },
      { type: "text", step: 1, text: "Anotado" },
      { type: "rates", rates: [{ name: "Blue", buy: 1200, sell: 1230 }] },
      { type: "text", step: 2, text: " el café." },
      {
        type: "done",
        answerId: ANSWER_ID,
        status: "complete",
        problem: null,
        changes: [
          { kind: "created", table: "transactions" },
          { kind: "goal_deposited", table: "expense_plans" },
        ],
        actions: ["open_receipt_scanner"],
        ownKeyFailure: null,
        notice: null,
      },
    ]);
  });

  it("sends nothing of what undoes a change, nor of the output of the tools", async () => {
    deps.runTurn.mockImplementation(
      turnThat(
        [
          { type: "accepted", messageId: MESSAGE_ID },
          { type: "tool", step: 1, toolCallId: "c1", toolName: "get_movements", output: { ok: true, secret: "Alquiler de Sofía" } },
        ],
        ok(outcome({ changes: [DEPOSITED] })),
      ),
    );

    const text = await (await POST(said("hola"))).text();

    expect(text).not.toContain("Alquiler de Sofía");
    expect(text).not.toContain(DEPOSITED.id);
    expect(text).not.toContain('"amount"');
  });

  it("is the real turn: what the model wrote, and what its tool saved", async () => {
    const clock = { now: (): Date => new Date("2026-12-07T15:00:00Z") };
    const conversation = new InMemoryConversation(clock);
    const finance = new InMemoryFinance();
    deps.runTurn.mockImplementation((_, input) =>
      runChatTurn(
        {
          llm: scriptedLlm(
            callsTool("add_movement", { type: "expense", amount: 2_500, category: "Salidas", description: "Café", date: "today" }),
            writes("Anoté $2.500 en Salidas."),
          ).llm,
          clock,
          messages: conversation,
          usage: conversation,
          finance,
          facts: new InMemoryMemory(),
          rates: { rate: async () => ok(1_000) },
          sql: new InMemoryAgentSql(finance),
          market: createMarketData(async () => new Response("[]")),
          search: async () => ok([]),
          findAi: async () =>
            ok({
              paidBy: "person",
              own: {
                connection: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "sk-test-key-0123456789", baseUrl: null },
                validatedAt: "2026-12-01T10:00:00+00:00",
              },
            }),
          markKeyRejected: async () => {},
          newUseId: () => MESSAGE_ID,
        },
        input,
      ),
    );

    const lines = await linesOf(await POST(said("gasté 2500 en café")));

    expect(lines.map(({ type }) => type)).toEqual(["accepted", "text", "done"]);
    expect(lines[1]).toEqual({ type: "text", step: 2, text: "Anoté $2.500 en Salidas." });
    expect(lines.at(-1)).toMatchObject({
      type: "done",
      status: "complete",
      problem: null,
      changes: [{ kind: "created", table: "transactions" }],
    });
    expect(finance.movementsOf(USER_ID)).toHaveLength(1);
  });

  it("tells why their own AI did not answer, when the app's did", async () => {
    deps.runTurn.mockImplementation(
      turnThat(
        [{ type: "accepted", messageId: MESSAGE_ID }],
        ok(outcome({ paidBy: "app", ownKeyFailure: { code: "rejected_key" } })),
      ),
    );

    const last = (await linesOf(await POST(said("hola")))).at(-1);

    expect(last).toMatchObject({
      type: "done",
      ownKeyFailure: "rejected_key",
      notice:
        "No pudimos usar tu IA porque tu proveedor rechazó la clave que conectaste, así que respondió la IA de la app. Revisala en Configuración.",
    });
  });

  it.each([
    ["rejected_key", "interrupted", "rejected_key", "Tu proveedor de IA rechazó la clave que conectaste. Revisala o conectá otra en Configuración."],
    ["no_credit", "failed", "no_credit", "Tu cuenta del proveedor de IA no tiene crédito. Cargá saldo en su consola y probá de nuevo."],
    ["model_unavailable", "failed", "model_unavailable", "Tu clave no puede usar el modelo de IA que elegiste. Elegí otro en Configuración."],
    ["no_tool_support", "failed", "no_tool_support", "El modelo de IA que elegiste no puede hacer esta tarea. Elegí otro en Configuración."],
    ["invalid_base_url", "failed", "invalid_base_url", "La dirección del servidor de IA que cargaste no es válida. Revisala en Configuración."],
    ["unavailable", "failed", "unavailable", "El servicio de IA no está disponible en este momento. Probá de nuevo en unos minutos."],
    ["aborted", "interrupted", "stopped", "Se cortó la respuesta antes de terminar."],
    ["step_limit", "interrupted", "step_limit", "Era mucho para una sola respuesta y quedó a medias. Pedímelo de a partes."],
    ["length", "interrupted", "length", "La respuesta era muy larga y quedó cortada."],
    ["filtered", "interrupted", "filtered", "El proveedor de IA no dejó terminar esta respuesta."],
  ] as const)("says why an answer ended with %s", async (reason, status, code, message) => {
    deps.runTurn.mockImplementation(
      turnThat([{ type: "accepted", messageId: MESSAGE_ID }], ok(outcome({ status, reason, changes: [CREATED] }))),
    );

    const last = (await linesOf(await POST(said("hola")))).at(-1);

    expect(last).toMatchObject({ type: "done", status, problem: { code, message }, changes: [CREATED].map(({ kind, table }) => ({ kind, table })) });
  });

  it.each([
    ["storage_unavailable", "No pudimos guardar la conversación. Probá de nuevo en unos minutos."],
    ["answer_undone", "Deshiciste esta respuesta mientras la escribía, así que la corté ahí."],
  ] as const)("ends with failed when the turn fails with %s once the message is stored", async (code, message) => {
    deps.runTurn.mockImplementation(
      turnThat([{ type: "accepted", messageId: MESSAGE_ID }], err({ code, changes: [CREATED] })),
    );

    const response = await POST(said("hola"));

    expect(response.status).toBe(200);
    expect(await linesOf(response)).toEqual([
      { type: "accepted", messageId: MESSAGE_ID },
      { type: "failed", problem: { code, message }, changes: [{ kind: "created", table: "transactions" }] },
    ]);
  });

  it("stops the turn when the browser stops reading it", async () => {
    const seen: AbortSignal[] = [];
    let release = (): void => {};
    deps.runTurn.mockImplementation(async (_, { emit, signal }) => {
      seen.push(signal);
      emit({ type: "accepted", messageId: MESSAGE_ID });
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return ok(outcome({ status: "interrupted", reason: "aborted" }));
    });

    const response = await POST(said("hola"));
    await response.body?.cancel();

    expect(seen[0]?.aborted).toBe(true);
    release();
  });

  it("stops the turn when the request is gone", async () => {
    const gone = new AbortController();
    const seen: AbortSignal[] = [];
    deps.runTurn.mockImplementation(async (_, input) => {
      seen.push(input.signal);
      input.emit({ type: "accepted", messageId: MESSAGE_ID });
      return ok(outcome());
    });
    const request = new Request(ROUTE, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "hola" }),
      signal: gone.signal,
    });

    const response = await POST(request);
    gone.abort();
    await response.text();

    expect(seen).toHaveLength(1);
    expect(seen[0]?.aborted).toBe(true);
  });
});

describe("a turn that does not start", () => {
  it("answers busy, 409, when another turn of the person is running", async () => {
    deps.runTurn.mockResolvedValue(err({ code: "turn_in_progress", changes: [] }));

    const response = await POST(said("hola"));

    expect(response.status).toBe(409);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await replyOf(response)).toEqual({
      code: "busy",
      error: "Todavía estoy respondiendo otro mensaje tuyo. Esperá a que termine y probá de nuevo.",
    });
  });

  it.each([
    ["empty_message", 400, "Escribí algo para que pueda ayudarte."],
    ["message_too_long", 400, "El mensaje es demasiado largo: como mucho 4.000 caracteres."],
    ["storage_unavailable", 503, "No pudimos guardar la conversación. Probá de nuevo en unos minutos."],
    ["no_key", 403, "Para usar esta función, conectá tu propia IA en Configuración o pasate a Premium."],
    ["rejected_key", 403, "Tu proveedor de IA rechazó la clave que conectaste. Revisala o conectá otra en Configuración."],
    ["unreadable_key", 403, "No pudimos leer la clave de IA que conectaste. Conectala de nuevo en Configuración."],
    ["not_allowed", 403, "Tu plan no incluye la IA de la app. Conectá tu propia IA en Configuración."],
    ["daily_limit", 429, "Llegaste al límite diario de la IA de la app. Probá de nuevo mañana o conectá tu propia IA en Configuración."],
    ["month_limit", 503, "La IA de la app no está disponible por el resto del mes. Podés conectar tu propia IA en Configuración."],
    ["unavailable", 503, "El servicio de IA no está disponible en este momento. Probá de nuevo en unos minutos."],
  ] as const)("refuses %s as JSON with its status and its message in Spanish", async (code, status, message) => {
    deps.runTurn.mockResolvedValue(err({ code, changes: [] }));

    const response = await POST(said("hola"));

    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await replyOf(response)).toEqual({ code, error: message });
  });

  it("answers 503 when the turn breaks before it starts", async () => {
    deps.runTurn.mockRejectedValue(new Error("Alquiler de Sofía"));

    const response = await POST(said("hola"));

    expect(response.status).toBe(503);
    expect((await replyOf(response)).code).toBe("storage_unavailable");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("Sofía");
  });
});

describe("the history", () => {
  const MESSAGES: ChatMessageView[] = [
    { role: "user", id: MESSAGE_ID, createdAt: "2026-12-07T15:00:00.000Z", text: "gasté 2500 en café" },
    {
      role: "assistant",
      id: ANSWER_ID,
      createdAt: "2026-12-07T15:00:02.000Z",
      text: "Anotado.",
      status: "complete",
      rates: [],
      undo: "available",
    },
  ];

  it("gives the stored messages, oldest first, and keeps no copy", async () => {
    deps.readHistory.mockResolvedValue(ok(MESSAGES));

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(chatHistorySchema.parse(await response.json())).toEqual({ messages: MESSAGES });
  });

  it("answers 503 when the conversation cannot be read", async () => {
    const failed: Result<ChatMessageView[], StorageFailure> = err({ code: "unavailable" });
    deps.readHistory.mockResolvedValue(failed);

    const response = await GET();

    expect(response.status).toBe(503);
    expect(await replyOf(response)).toEqual({
      code: "history_unavailable",
      error: "No pudimos leer la conversación. Probá de nuevo en unos minutos.",
    });
  });
});
