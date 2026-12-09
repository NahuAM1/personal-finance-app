import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Result } from "@/lib/result";
import { roleFromAppMetadata } from "@/lib/ai/app-ai";
import { standInNotice } from "@/lib/ai/features/notices";
import type { KeyFailure } from "@/lib/ai/stored-key";
import type { StorageFailure } from "@/lib/agent/tools/finance-ports";
import type { ConversationClients } from "@/lib/agent/conversation/supabase-conversation";
import type { TurnBusy } from "@/lib/agent/conversation/stored-turn";
import type { TurnEvent, TurnFailure, TurnInput, TurnOutcome } from "@/lib/agent/turn/chat-turn";
import type { Person } from "@/lib/agent/turn/conversation-ports";
import type { Database } from "@/types/database";
import { answerProblem, chatReply, problemOf } from "./chat-replies";
import type { ChatProblemCode, TurnRefusalCode } from "./chat-replies";
import { MAX_ANSWER_LENGTH } from "./chat-view";
import type { ChatEvent, ChatMessageView } from "./chat-view";
import { readJson } from "./json-request";
import { changeViews, ratesOfTool } from "./to-view";

// What /api/agent (app/api/agent/route.ts) does: POST runs one turn of the agent for a message
// and streams it, one JSON per line (chat-view.ts), with its result last; GET gives the stored
// conversation. Who it is comes only from the session; the body says only what was written:
// the ids of the message and of its use are the server's (lib/agent/conversation/stored-turn).
// Here, so that its tests give it the clients and the turn instead of replacing modules.

type Client = SupabaseClient<Database>;

/** The clients of one request: the person's, with their session, and the server's. */
export interface AgentClients {
  person: Client;
  /** Made only for someone who signed in. */
  server: () => Client;
}

export type TurnRan = Result<TurnOutcome, TurnFailure | TurnBusy>;

export interface AgentRouteDeps {
  /** Counts a message of the person: false past the limit (lib/attempt-limits, chat_turn). */
  withinLimit(server: Client, userId: string): Promise<boolean>;
  /** One stored turn (runStoredTurn). It never throws, but whatever it throws is a failure. */
  runTurn(clients: ConversationClients, input: TurnInput): Promise<TurnRan>;
  /** The last messages of the person, oldest first. */
  readHistory(person: Client, userId: string): Promise<Result<ChatMessageView[], StorageFailure>>;
}

export interface AgentHandlers {
  GET(): Promise<Response>;
  POST(request: Request): Promise<Response>;
}

/** Only what was written: no id of anyone or anything. */
const sentSchema = z.strictObject({ text: z.string().max(64 * 1024) });

/** A line that says nothing, so that a connection that broke is noticed, and a quiet one is not. */
const BEAT_MS = 5_000;

const NDJSON = {
  "content-type": "application/x-ndjson; charset=utf-8",
  // Compressed or stored, it would not arrive as it is written.
  "cache-control": "no-store, no-transform",
  "x-accel-buffering": "no",
  "x-content-type-options": "nosniff",
};

const encoder = new TextEncoder();
const NOTHING_NEW = encoder.encode("\n");

const metadataSchema = z.object({ full_name: z.string().trim().min(1).max(200) });

interface Visit {
  person: Person;
  clients: AgentClients;
}

/** How they like to be called: the first of their names, if they gave one. */
function displayNameOf(metadata: object | undefined): string | null {
  const name = metadataSchema.safeParse(metadata).data?.full_name;
  return name?.split(/\s+/)[0] ?? null;
}

async function visitOf(clients: AgentClients): Promise<Visit | null> {
  const {
    data: { user },
  } = await clients.person.auth.getUser();
  if (!user) return null;
  const person: Person = {
    userId: user.id,
    role: roleFromAppMetadata(user.app_metadata),
    displayName: displayNameOf(user.user_metadata),
  };
  return { person, clients };
}

function unauthorized(): Response {
  return Response.json({ error: "Unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
}

function replied(code: ChatProblemCode): Response {
  const { status, ...body } = chatReply(code);
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

function refusalCodeOf({ code }: TurnFailure | TurnBusy): TurnRefusalCode {
  if (code === "turn_in_progress") return "busy";
  // Only once the message is stored: by then the answer goes in the stream.
  if (code === "answer_undone") return "storage_unavailable";
  return code;
}

/** What the person is told of their own AI when the app's answered. */
function ownKeyFailureOf(failure: KeyFailure | null): "rejected_key" | "unreadable_key" | null {
  const code = failure?.code;
  return code === "rejected_key" || code === "unreadable_key" ? code : null;
}

/** The last line: how the turn ended, with what its tools wrote. */
function resultOf(ran: TurnRan): ChatEvent {
  if (!ran.ok) {
    const { code } = ran.error;
    const problem = problemOf(code === "answer_undone" ? code : refusalCodeOf(ran.error));
    return { type: "failed", problem, changes: changeViews(ran.error.changes) };
  }
  const { assistantMessageId, status, reason, changes, actions, ownKeyFailure } = ran.value;
  return {
    type: "done",
    answerId: assistantMessageId,
    status,
    problem: answerProblem(status, reason),
    changes: changeViews(changes),
    actions,
    ownKeyFailure: ownKeyFailureOf(ownKeyFailure),
    notice: standInNotice(ownKeyFailure),
  };
}

/** What the browser is told of each event, which does not grow without end. */
function createTeller(tell: (event: ChatEvent) => void): (event: TurnEvent) => void {
  let room = MAX_ANSWER_LENGTH;

  return (event) => {
    if (event.type === "accepted") tell(event);
    if (event.type === "text" && room > 0) {
      const text = event.text.slice(0, room);
      room -= text.length;
      tell({ ...event, text });
    }
    if (event.type === "tool") {
      const rates = ratesOfTool(event.toolName, event.output);
      if (rates) tell({ type: "rates", rates });
    }
  };
}

interface Lines {
  body: ReadableStream<Uint8Array>;
  write(event: ChatEvent): void;
  beat(): void;
  close(): void;
}

/** One JSON per line. What is written before anybody reads it waits in the stream. */
function openLines(gone: () => void): Lines {
  let sink: ReadableStreamDefaultController<Uint8Array> | null = null;
  const body = new ReadableStream<Uint8Array>({
    start(controller): void {
      sink = controller;
    },
    cancel(): void {
      sink = null;
      gone();
    },
  });
  const put = (bytes: Uint8Array): void => {
    try {
      sink?.enqueue(bytes);
    } catch {
      sink = null;
    }
  };
  return {
    body,
    write: (event) => put(encoder.encode(`${JSON.stringify(event)}\n`)),
    beat: () => put(NOTHING_NEW),
    close(): void {
      try {
        sink?.close();
      } catch {
        // Nobody reads it any more.
      }
      sink = null;
    },
  };
}

/** A turn that throws is one that could not be stored. Nothing of the error is logged. */
async function safely(run: () => Promise<TurnRan>): Promise<TurnRan> {
  try {
    return await run();
  } catch (error) {
    console.error("Agent: a turn broke", { reason: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: { code: "storage_unavailable", changes: [] } };
  }
}

/**
 * Runs the turn. Until the message is stored, a refusal is a JSON reply with its status; once
 * it is, the answer is a stream that ends with the result. The browser stops it by going away.
 */
async function answer(visit: Visit, text: string, request: Request, deps: AgentRouteDeps, server: Client): Promise<Response> {
  const stopper = new AbortController();
  const lines = openLines(() => stopper.abort());
  let accept = (): void => {};
  const accepted = new Promise<"accepted">((resolve) => {
    accept = (): void => resolve("accepted");
  });
  const tell = createTeller((event) => {
    if (event.type === "accepted") accept();
    lines.write(event);
  });
  const beat = setInterval(() => lines.beat(), BEAT_MS);
  const input: TurnInput = {
    person: visit.person,
    text,
    signal: AbortSignal.any([request.signal, stopper.signal]),
    emit: tell,
  };
  const finished = safely(() => deps.runTurn({ person: visit.clients.person, server }, input)).finally(() => {
    clearInterval(beat);
  });

  const first = await Promise.race([accepted, finished]);
  if (first !== "accepted" && !first.ok) {
    lines.close();
    return replied(refusalCodeOf(first.error));
  }
  void finished.then((ran) => {
    lines.write(resultOf(ran));
    lines.close();
  });
  return new Response(lines.body, { headers: NDJSON });
}

/** The handlers of /api/agent, with the clients of each request and what runs a turn. */
export function agentHandlers(open: () => AgentClients, deps: AgentRouteDeps): AgentHandlers {
  return {
    async GET(): Promise<Response> {
      const visit = await visitOf(open());
      if (!visit) return unauthorized();
      const history = await deps.readHistory(visit.clients.person, visit.person.userId);
      if (!history.ok) return replied("history_unavailable");
      return Response.json({ messages: history.value }, { headers: { "cache-control": "no-store" } });
    },

    async POST(request: Request): Promise<Response> {
      const visit = await visitOf(open());
      if (!visit) return unauthorized();
      const sent = await readJson(request, sentSchema);
      if (!sent.ok) return replied(sent.error.code);

      const server = visit.clients.server();
      if (!(await deps.withinLimit(server, visit.person.userId))) return replied("too_many_turns");
      // Whatever the browser does not show of it: the turn takes it the same way.
      return answer(visit, sent.value.text.trim(), request, deps, server);
    },
  };
}
