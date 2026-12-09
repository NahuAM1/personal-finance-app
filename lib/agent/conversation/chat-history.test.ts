import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/types/database";
import { readChatHistory } from "./chat-history";

// What the drawer of the agent shows when it opens: the last stored messages of the person,
// read through their own client, oldest first, with what "Deshacer" can still undo. The
// client is a real one; only the network under it is fake.

const API_URL = "http://supabase.test";
const USER_ID = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const IDS = [
  "2b9d6c8e-1f2a-4b3c-8d4e-5f6a7b8c9d0e",
  "3c0e7d9f-2a3b-4c4d-9e5f-6a7b8c9d0e1f",
  "4d1f8e0a-3b4c-4d5e-8f6a-7b8c9d0e1f2a",
  "5e2a9f1b-4c5d-4e6f-9a7b-8c9d0e1f2a3b",
  "6f3b0a2c-5d6e-4f7a-8b8c-9d0e1f2a3b4c",
] as const;
const CHANGE = { kind: "created", table: "transactions", id: "7a4c1b3d-6e7f-4a8b-9c9d-0e1f2a3b4c5d" };

interface Row {
  id: string;
  role: string;
  parts: object[];
  status: string;
  changes: object[];
  undone_at: string | null;
  created_at: string;
}

function said(id: string, text: string, at: string): Row {
  return { id, role: "user", parts: [{ type: "text", text }], status: "complete", changes: [], undone_at: null, created_at: at };
}

function answered(id: string, rest: Partial<Row>): Row {
  return {
    id,
    role: "assistant",
    parts: [{ type: "text", text: "Listo." }],
    status: "complete",
    changes: [],
    undone_at: null,
    created_at: "2026-12-07T15:00:02+00:00",
    ...rest,
  };
}

let rows: object[] | { message: string } = [];
let status = 200;
const network = vi.fn<typeof fetch>(async () => Response.json(rows, { status }));

const person = createClient<Database>(API_URL, "browser-key", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: network },
});

function asked(): URL {
  const [input] = network.mock.calls[0] ?? [];
  return new URL(input instanceof Request ? input.url : String(input));
}

beforeEach(() => {
  rows = [];
  status = 200;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  network.mockClear();
});

describe("readChatHistory", () => {
  it("asks for the last ones of the person, newest first, and gives them oldest first", async () => {
    rows = [
      answered(IDS[1], { parts: [{ type: "text", text: "Anoté $2.500." }] }),
      said(IDS[0], "gasté 2500 en café", "2026-12-07T15:00:00+00:00"),
    ];

    const history = await readChatHistory(person, USER_ID, 50);

    const url = asked();
    expect(url.pathname).toBe("/rest/v1/messages");
    expect(url.searchParams.get("user_id")).toBe(`eq.${USER_ID}`);
    expect(url.searchParams.get("order")).toBe("position.desc");
    expect(url.searchParams.get("limit")).toBe("50");
    expect(url.searchParams.get("select")).toBe("id,role,parts,status,changes,undone_at,created_at");
    expect(history).toEqual({
      ok: true,
      value: [
        { role: "user", id: IDS[0], createdAt: "2026-12-07T15:00:00.000Z", text: "gasté 2500 en café" },
        {
          role: "assistant",
          id: IDS[1],
          createdAt: "2026-12-07T15:00:02.000Z",
          text: "Anoté $2.500.",
          status: "complete",
          rates: [],
          undo: "none",
        },
      ],
    });
  });

  it("offers to undo what is not undone, and only once its turn ended", async () => {
    rows = [
      answered(IDS[3], { status: "writing", changes: [CHANGE] }),
      answered(IDS[2], { status: "failed", changes: [CHANGE] }),
      answered(IDS[1], { changes: [CHANGE], undone_at: "2026-12-07T15:10:00+00:00" }),
      answered(IDS[0], { status: "interrupted", changes: [CHANGE] }),
    ];

    const history = await readChatHistory(person, USER_ID, 50);

    expect(history.ok && history.value.map((one) => (one.role === "assistant" ? [one.status, one.undo] : []))).toEqual([
      ["interrupted", "available"],
      ["complete", "undone"],
      ["failed", "available"],
      ["interrupted", "none"],
    ]);
  });

  it("shows the text of every step, and the quotes of the dollar that a tool read, without its other output", async () => {
    rows = [
      answered(IDS[0], {
        parts: [
          { type: "reasoning", text: "pensando en el blue" },
          { type: "tool-call", toolCallId: "c1", toolName: "get_dollar_rates", input: {} },
          {
            type: "tool-result",
            toolCallId: "c1",
            toolName: "get_dollar_rates",
            output: { type: "json", value: { ok: true, rates: [{ name: "Blue", buy: 1200, sell: 1230 }] } },
          },
          {
            type: "tool-result",
            toolCallId: "c2",
            toolName: "get_movements",
            output: { type: "json", value: { ok: true, movements: [{ description: "Alquiler" }] } },
          },
          { type: "text", text: "El blue está a $1.230." },
          { type: "text", text: "¿Algo más?" },
        ],
      }),
    ];

    const history = await readChatHistory(person, USER_ID, 50);

    expect(history).toEqual({
      ok: true,
      value: [
        expect.objectContaining({
          text: "El blue está a $1.230.\n\n¿Algo más?",
          rates: [{ name: "Blue", buy: 1200, sell: 1230 }],
        }),
      ],
    });
    expect(JSON.stringify(history)).not.toContain("Alquiler");
    expect(JSON.stringify(history)).not.toContain("pensando");
  });

  it("leaves out a row that is not as expected", async () => {
    rows = [answered(IDS[1], { role: "system" }), said(IDS[0], "hola", "2026-12-07T15:00:00+00:00")];

    const history = await readChatHistory(person, USER_ID, 50);

    expect(history.ok && history.value.map(({ id }) => id)).toEqual([IDS[0]]);
  });

  it("is unavailable when the database does not answer, and logs nothing of what was said", async () => {
    rows = { message: "gasté 2500 en café" };
    status = 500;

    const history = await readChatHistory(person, USER_ID, 50);

    expect(history).toEqual({ ok: false, error: { code: "unavailable" } });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("café");
  });
});
