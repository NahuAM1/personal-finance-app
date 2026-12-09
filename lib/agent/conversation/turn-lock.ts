import "server-only";
import { randomUUID } from "node:crypto";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Failure, Result } from "@/lib/result";
import type { StorageFailure, Stored } from "@/lib/agent/tools/finance-ports";
import type { ConversationClients } from "./supabase-conversation";

// Ported from AUREN's src/modules/chat/turn-lock.ts: one turn of the conversation at a time per
// person, whichever server runs it (public.begin_chat_turn and the others of
// supabase/migrations/*_conversation_data.sql).

/** What a server that crashed holds a turn for, at most. */
export const LEASE_SECONDS = 30;
/** How often a running turn is kept, and how long it takes to find out that it was stopped. */
export const KEEP_EVERY_MS = 2_000;
/** How long to wait for a turn that was stopped, which has an answer to store. */
const ENDING_MS = 6_000;
const RETRY_MS = 300;
const STORAGE_MS = 8_000;

type Server = Pick<ConversationClients, "server">;

export interface TurnInProgress {
  code: "turn_in_progress";
}

/** A turn that this server runs, until it ends it or stops keeping it. */
export interface HeldTurn {
  /** What it says is stored with this, and refused once another turn started. */
  id: string;
  /** `stop`: the person asked for it. `lost`: another turn started. */
  keep(): Promise<"kept" | "stop" | "lost" | "unknown">;
  end(): Promise<void>;
}

const begunSchema = z.enum(["started", "ending", "busy"]);
const keptSchema = z.enum(["kept", "stop", "lost"]);

function budget(): AbortSignal {
  return AbortSignal.timeout(STORAGE_MS);
}

function failed(operation: string, error: Pick<PostgrestError, "code"> | null): Failure<StorageFailure> {
  console.error("Turns: the database did not do it", { operation, code: error?.code ?? null });
  return err({ code: "unavailable" });
}

async function ask(
  { server }: Server,
  userId: string,
  messageId: string,
  turnId: string,
): Promise<Result<z.infer<typeof begunSchema>, StorageFailure>> {
  try {
    const { data, error } = await server
      .rpc("begin_chat_turn", { person: userId, message: messageId, turn: turnId, lease_seconds: LEASE_SECONDS })
      .abortSignal(budget());
    const begun = begunSchema.safeParse(data);
    return begun.success ? ok(begun.data) : failed("begin a turn", error);
  } catch {
    return failed("begin a turn", null);
  }
}

function held({ server }: Server, userId: string, turnId: string): HeldTurn {
  return {
    id: turnId,

    async keep(): ReturnType<HeldTurn["keep"]> {
      try {
        const { data, error } = await server
          .rpc("keep_chat_turn", { person: userId, turn: turnId, lease_seconds: LEASE_SECONDS })
          .abortSignal(budget());
        const kept = keptSchema.safeParse(data);
        if (kept.success) return kept.data;
        failed("keep a turn", error);
      } catch {
        failed("keep a turn", null);
      }
      return "unknown";
    },

    async end(): Promise<void> {
      try {
        const { error } = await server.rpc("end_chat_turn", { person: userId, turn: turnId }).abortSignal(budget());
        // It ends on its own when the time that it is held for is over.
        if (error) failed("end a turn", error);
      } catch {
        failed("end a turn", null);
      }
    },
  };
}

/** One turn at a time per person, whichever server runs it. */
export async function beginTurn(
  clients: Server,
  userId: string,
  messageId: string,
): Promise<Result<HeldTurn, TurnInProgress | StorageFailure>> {
  const turnId = randomUUID();
  const deadline = Date.now() + ENDING_MS;

  for (;;) {
    const begun = await ask(clients, userId, messageId, turnId);
    if (!begun.ok) return begun;
    if (begun.value === "started") return ok(held(clients, userId, turnId));
    if (begun.value === "busy" || Date.now() >= deadline) return err({ code: "turn_in_progress" });
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
}

/** Keeps a turn every few seconds until the returned function is called. */
export function keepTurn(turn: HeldTurn, stop: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ended = false;

  const keep = async (): Promise<void> => {
    const kept = await turn.keep();
    if (ended) return;
    if (kept === "stop" || kept === "lost") stop();
    next();
  };
  const next = (): void => {
    timer = setTimeout(() => void keep(), KEEP_EVERY_MS);
  };

  next();
  return (): void => {
    ended = true;
    if (timer) clearTimeout(timer);
  };
}

/** Asks whichever server answers a message to stop. False: none does. */
export async function stopTurn({ server }: Server, userId: string, messageId: string): Stored<boolean> {
  try {
    const { data, error } = await server
      .rpc("stop_chat_turn", { person: userId, message: messageId })
      .abortSignal(budget());
    const stopped = z.boolean().safeParse(data);
    return stopped.success ? ok(stopped.data) : failed("stop a turn", error);
  } catch {
    return failed("stop a turn", null);
  }
}

/** The message of a person that is being answered. */
export async function runningTurn({ server }: Server, userId: string): Stored<string | null> {
  try {
    const { data, error } = await server.rpc("running_chat_turn", { person: userId }).abortSignal(budget());
    if (error) return failed("find the running turn", error);
    const running = z.uuid().nullable().safeParse(data);
    return running.success ? ok(running.data) : failed("read the running turn", null);
  } catch {
    return failed("find the running turn", null);
  }
}
