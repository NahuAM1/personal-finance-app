import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Change } from "@/lib/agent/tools/finance-ports";
import { REFUSALS } from "@/lib/agent/tools/finance-ports";
import type { UndoTurnFailure } from "@/lib/agent/conversation/undo-turn";
import type { Database } from "@/types/database";
import { undoneViewSchema } from "./chat-view";
import { undoHandlers } from "./undo-route";
import type { UndoAnswer } from "./undo-route";

// /api/agent/undo: "Deshacer" of one answer. The body names only the answer; whose it is, and
// what its tools wrote, the database says through the person's own client (undo-turn.ts).

const API_URL = "http://supabase.test";
const USER_ID = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER_ID = "11111111-27f6-4b4d-9f43-6e1f1bd9d7a1";
const ANSWER_ID = "3c0e7d9f-2a3b-4c4d-9e5f-6a7b8c9d0e1f";
const ROUTE = "http://localhost/api/agent/undo";

const USER: User = {
  id: USER_ID,
  app_metadata: {},
  user_metadata: {},
  aud: "authenticated",
  created_at: "2026-12-01T10:00:00Z",
};

const CREATED: Change = { kind: "created", table: "transactions", id: "4d1f8e0a-3b4c-4d5e-8f6a-7b8c9d0e1f2a" };
const OTHER: Change = { kind: "created", table: "investments", id: "5e2a9f1b-4c5d-4e6f-9a7b-8c9d0e1f2a3b" };

const network = vi.fn<typeof fetch>(async () => {
  throw new TypeError("No request is expected");
});
const auth = { persistSession: false, autoRefreshToken: false };
let signedIn = true;
let person: SupabaseClient<Database>;

function personClient(): SupabaseClient<Database> {
  person = createClient<Database>(API_URL, "browser-key", { auth, global: { fetch: network } });
  if (signedIn) vi.spyOn(person.auth, "getUser").mockResolvedValue({ data: { user: USER }, error: null });
  return person;
}

const undo = vi.fn<UndoAnswer>();
const { POST } = undoHandlers(() => ({ person: personClient() }), undo);

function sending(body: string, headers: HeadersInit = { "content-type": "application/json" }): Request {
  return new Request(ROUTE, { method: "POST", headers, body });
}

function undoing(messageId: string): Request {
  return sending(JSON.stringify({ messageId }));
}

const failureSchema = z.strictObject({ code: z.string(), error: z.string() });

beforeEach(() => {
  signedIn = true;
  undo.mockResolvedValue(ok({ reverted: [CREATED], refused: [] }));
});

afterEach(() => {
  vi.restoreAllMocks();
  undo.mockReset();
});

describe("who undoes it", () => {
  it("answers 401 without a session, and undoes nothing", async () => {
    signedIn = false;

    const response = await POST(undoing(ANSWER_ID));

    expect(response.status).toBe(401);
    expect(z.strictObject({ error: z.string() }).parse(await response.json())).toEqual({ error: "Unauthorized" });
    expect(undo).not.toHaveBeenCalled();
  });

  it("undoes the answer of the body with the person's own client", async () => {
    await POST(undoing(ANSWER_ID));

    expect(undo).toHaveBeenCalledExactlyOnceWith(person, ANSWER_ID);
  });

  it.each([
    ["the user", { userId: OTHER_ID }],
    ["the changes", { changes: [CREATED] }],
    ["the owner", { owner: OTHER_ID }],
  ])("the body cannot name %s: 400, and nothing is undone", async (_, extra) => {
    const response = await POST(sending(JSON.stringify({ messageId: ANSWER_ID, ...extra })));

    expect(response.status).toBe(400);
    expect(failureSchema.parse(await response.json()).code).toBe("invalid_request");
    expect(undo).not.toHaveBeenCalled();
  });

  it.each([
    ["is not an id", sending(JSON.stringify({ messageId: "1; drop table messages" })), 400, "invalid_request"],
    ["has no id", sending("{}"), 400, "invalid_request"],
    ["is not JSON", sending(`messageId=${ANSWER_ID}`, { "content-type": "text/plain" }), 415, "unsupported_media_type"],
    ["is too large", sending(JSON.stringify({ messageId: ANSWER_ID, pad: "a".repeat(40_000) })), 413, "too_large"],
  ])("a body that %s is refused", async (_, request, status, code) => {
    const response = await POST(request);

    expect(response.status).toBe(status);
    expect(failureSchema.parse(await response.json()).code).toBe(code);
    expect(undo).not.toHaveBeenCalled();
  });
});

describe("what it answers", () => {
  it.each([
    ["one change", [CREATED], [], "Listo, lo deshice."],
    ["two changes", [CREATED, OTHER], [], "Listo, deshice los 2 cambios."],
    ["nothing", [], [], "No había nada para deshacer."],
    [
      "one of two, and why not the other",
      [CREATED],
      [{ change: OTHER, reason: REFUSALS.changedSince }],
      "Deshice 1 de 2 cambios. Cambió después: no se deshizo para no pisar lo nuevo.",
    ],
    [
      "none of one, and why",
      [],
      [{ change: OTHER, reason: REFUSALS.notYours }],
      "No se deshizo el cambio. No existe o no es tuyo.",
    ],
    [
      "none of two, and each reason once",
      [],
      [
        { change: CREATED, reason: REFUSALS.changedSince },
        { change: OTHER, reason: REFUSALS.changedSince },
      ],
      "No se deshizo ninguno de los 2 cambios. Cambió después: no se deshizo para no pisar lo nuevo.",
    ],
  ])("says that it undid %s", async (_, reverted, refused, message) => {
    undo.mockResolvedValue(ok({ reverted, refused }));

    const response = await POST(undoing(ANSWER_ID));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(undoneViewSchema.strict().parse(await response.json())).toEqual({
      message,
      reverted: reverted.length,
      refused: refused.length,
    });
  });

  it.each([
    ["not_found", 404, "No encontramos esa respuesta para deshacerla."],
    ["already_undone", 409, "Esa respuesta ya estaba deshecha."],
    ["turn_in_progress", 409, "Todavía estoy escribiendo esa respuesta. Deshacela cuando termine."],
    ["unavailable", 503, "No pudimos deshacerlo ahora y no cambió nada. Probá de nuevo en unos minutos."],
  ] as const)("refuses %s with its status and its message in Spanish", async (code, status, message) => {
    const failure: UndoTurnFailure = { code };
    undo.mockResolvedValue(err(failure));

    const response = await POST(undoing(ANSWER_ID));

    expect(response.status).toBe(status);
    expect(failureSchema.parse(await response.json())).toEqual({ code, error: message });
  });

  it("says what was and was not undone when it could not finish", async () => {
    const message = "No se pudo terminar de deshacer: se deshizo 1 de 3 cambios. Lo que no se deshizo sigue guardado.";
    undo.mockResolvedValue(
      err({
        code: "incomplete",
        message,
        reverted: [CREATED],
        refused: [{ change: OTHER, reason: REFUSALS.changedSince }],
        failed: [OTHER],
      }),
    );

    const response = await POST(undoing(ANSWER_ID));

    expect(response.status).toBe(500);
    const incomplete = failureSchema.extend({ reverted: z.int(), notReverted: z.int() });
    expect(incomplete.parse(await response.json())).toEqual({
      code: "incomplete",
      error: message,
      reverted: 1,
      notReverted: 2,
    });
  });
});
