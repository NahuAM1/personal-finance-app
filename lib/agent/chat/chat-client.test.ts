import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createAgentChatClient } from "./chat-client";
import type { Fetcher, SendOutcome } from "./chat-client";
import type { ChatEvent, ChatMessageView } from "./chat-view";

// How the browser talks to /api/agent: one request per message, whose answer arrives one JSON
// per line. The network is given to the client: nothing global is replaced.

const MESSAGE_ID = "2b9d6c8e-1f2a-4b3c-8d4e-5f6a7b8c9d0e";
const ANSWER_ID = "3c0e7d9f-2a3b-4c4d-9e5f-6a7b8c9d0e1f";

const DONE: ChatEvent = {
  type: "done",
  answerId: ANSWER_ID,
  status: "complete",
  problem: null,
  changes: [{ kind: "created", table: "transactions" }],
  actions: [],
  ownKeyFailure: null,
  notice: null,
};

interface Sent {
  url: string;
  method: string;
  headers: Headers;
  body: string | null;
}

function network(answer: () => Response | Promise<Response>): { fetcher: Fetcher; sent: Sent[] } {
  const sent: Sent[] = [];
  const fetcher: Fetcher = async (input, init = {}) => {
    sent.push({
      url: String(input),
      method: init.method ?? "GET",
      headers: new Headers(init.headers),
      body: typeof init.body === "string" ? init.body : null,
    });
    return answer();
  };
  return { fetcher, sent };
}

/** A stream that sends these pieces of text, as they are. */
function streamed(...pieces: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller): void {
      for (const piece of pieces) controller.enqueue(encoder.encode(piece));
      controller.close();
    },
  });
  return new Response(body, { headers: { "content-type": "application/x-ndjson; charset=utf-8" } });
}

function line(event: ChatEvent): string {
  return `${JSON.stringify(event)}\n`;
}

async function sendWith(fetcher: Fetcher, text = "hola"): Promise<{ events: ChatEvent[]; outcome: SendOutcome }> {
  const events: ChatEvent[] = [];
  const outcome = await createAgentChatClient(fetcher).send(text, new AbortController().signal, (event) => {
    events.push(event);
  });
  return { events, outcome };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("send", () => {
  it("posts only the text, as JSON, and gives each event in order until the last one", async () => {
    const { fetcher, sent } = network(() =>
      streamed(
        line({ type: "accepted", messageId: MESSAGE_ID }),
        "\n",
        line({ type: "text", step: 1, text: "Anot" }).slice(0, 20),
        line({ type: "text", step: 1, text: "Anot" }).slice(20),
        line({ type: "rates", rates: [{ name: "Blue", buy: 1200, sell: null }] }),
        line(DONE),
      ),
    );

    const { events, outcome } = await sendWith(fetcher, "gasté 2500");

    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe("/api/agent");
    expect(sent[0]?.method).toBe("POST");
    expect(sent[0]?.headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(sent[0]?.body ?? "")).toEqual({ text: "gasté 2500" });
    expect(events).toEqual([
      { type: "accepted", messageId: MESSAGE_ID },
      { type: "text", step: 1, text: "Anot" },
      { type: "rates", rates: [{ name: "Blue", buy: 1200, sell: null }] },
      DONE,
    ]);
    expect(outcome).toEqual({ ok: true, value: "ended" });
  });

  it("ends with a failed event too", async () => {
    const failed: ChatEvent = {
      type: "failed",
      problem: { code: "storage_unavailable", message: "No pudimos guardar la conversación." },
      changes: [],
    };
    const { fetcher } = network(() => streamed(line({ type: "accepted", messageId: MESSAGE_ID }), line(failed)));

    const { events, outcome } = await sendWith(fetcher);

    expect(events.at(-1)).toEqual(failed);
    expect(outcome.ok).toBe(true);
  });

  it("gives what the server says when it refuses the message", async () => {
    const { fetcher } = network(() =>
      Response.json({ code: "busy", error: "Todavía estoy respondiendo otro mensaje tuyo." }, { status: 409 }),
    );

    const { events, outcome } = await sendWith(fetcher);

    expect(events).toEqual([]);
    expect(outcome).toEqual({
      ok: false,
      error: { kind: "refused", problem: { code: "busy", message: "Todavía estoy respondiendo otro mensaje tuyo." } },
    });
  });

  it("says that the session ended when the server does not know who it is", async () => {
    const { fetcher } = network(() => Response.json({ error: "Unauthorized" }, { status: 401 }));

    const { outcome } = await sendWith(fetcher);

    expect(outcome).toEqual({
      ok: false,
      error: { kind: "refused", problem: { code: "signed_out", message: "Tu sesión terminó. Volvé a iniciar sesión." } },
    });
  });

  it.each([
    ["the stream ends before the last event", (): Response => streamed(line({ type: "accepted", messageId: MESSAGE_ID }))],
    ["a line is not an event", (): Response => streamed(line({ type: "accepted", messageId: MESSAGE_ID }), "{nope}\n", line(DONE))],
    [
      "the network breaks",
      (): Response => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ])("breaks when %s", async (_, answer) => {
    const { fetcher } = network(answer);

    const { outcome } = await sendWith(fetcher);

    expect(outcome).toEqual({ ok: false, error: { kind: "broke" } });
  });

  it("breaks when the server says nothing for 25 seconds", async () => {
    vi.useFakeTimers();
    let aborted = false;
    const fetcher: Fetcher = (_, init = {}) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("aborted", "AbortError"));
        });
      });

    const sending = sendWith(fetcher);
    await vi.advanceTimersByTimeAsync(25_000);

    expect((await sending).outcome).toEqual({ ok: false, error: { kind: "broke" } });
    expect(aborted).toBe(true);
  });
});

describe("history", () => {
  const MESSAGES: ChatMessageView[] = [
    { role: "user", id: MESSAGE_ID, createdAt: "2026-12-07T15:00:00.000Z", text: "hola" },
    {
      role: "assistant",
      id: ANSWER_ID,
      createdAt: "2026-12-07T15:00:02.000Z",
      text: "¡Hola!",
      status: "complete",
      rates: [],
      undo: "none",
    },
  ];

  it("reads the stored conversation, without the cache", async () => {
    const { fetcher, sent } = network(() => Response.json({ messages: MESSAGES }));

    const read = await createAgentChatClient(fetcher).history();

    expect(read).toEqual({ ok: true, value: MESSAGES });
    expect(sent[0]?.url).toBe("/api/agent");
    expect(sent[0]?.method).toBe("GET");
  });

  it("gives what the server says when it cannot read it", async () => {
    const { fetcher } = network(() =>
      Response.json({ code: "history_unavailable", error: "No pudimos leer la conversación." }, { status: 503 }),
    );

    const read = await createAgentChatClient(fetcher).history();

    expect(read).toEqual({ ok: false, error: { code: "history_unavailable", message: "No pudimos leer la conversación." } });
  });
});

describe("undo", () => {
  it("sends only the id of the answer", async () => {
    const { fetcher, sent } = network(() => Response.json({ message: "Listo, lo deshice.", reverted: 1, refused: 0 }));

    const undone = await createAgentChatClient(fetcher).undo(ANSWER_ID);

    expect(undone).toEqual({ ok: true, value: { message: "Listo, lo deshice.", reverted: 1, refused: 0 } });
    expect(sent[0]?.url).toBe("/api/agent/undo");
    expect(sent[0]?.method).toBe("POST");
    expect(z.strictObject({ messageId: z.uuid() }).parse(JSON.parse(sent[0]?.body ?? ""))).toEqual({
      messageId: ANSWER_ID,
    });
  });

  it.each([
    ["already_undone", 409, true],
    ["incomplete", 500, true],
    ["turn_in_progress", 409, false],
    ["not_found", 404, false],
  ])("says whether the answer is undone after %s", async (code, status, undone) => {
    const { fetcher } = network(() => Response.json({ code, error: "Algo en castellano." }, { status }));

    const answered = await createAgentChatClient(fetcher).undo(ANSWER_ID);

    expect(answered).toEqual({ ok: false, error: { problem: { code, message: "Algo en castellano." }, undone } });
  });
});
