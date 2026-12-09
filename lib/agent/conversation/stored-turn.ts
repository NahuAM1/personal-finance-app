import "server-only";
import { randomUUID } from "node:crypto";
import { err } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Change } from "@/lib/agent/tools/finance-ports";
import { SupabaseMemory } from "@/lib/agent/tools/supabase-memory";
import { runChatTurn } from "@/lib/agent/turn/chat-turn";
import type { TurnDeps, TurnFailure, TurnInput, TurnOutcome } from "@/lib/agent/turn/chat-turn";
import { planRun } from "./messages-of-run";
import { SupabaseConversation } from "./supabase-conversation";
import type { ConversationClients } from "./supabase-conversation";
import { beginTurn, keepTurn } from "./turn-lock";

// One turn of the agent with what it says stored in the database: it holds the turn of the
// person while it runs, stores the person's message with the id of its use, and stores the
// answer with what its tools wrote, for "Deshacer" (undo-turn.ts). The route of the agent
// streams what it emits.

export interface StoredTurnDeps
  extends Omit<TurnDeps, "clock" | "messages" | "usage" | "facts" | "newUseId"> {
  clients: ConversationClients;
}

/** Another turn of the person is running. Nothing was stored nor called. */
export interface TurnBusy {
  code: "turn_in_progress";
  changes: Change[];
}

export async function runStoredTurn(
  { clients, ...deps }: StoredTurnDeps,
  input: TurnInput,
): Promise<Result<TurnOutcome, TurnFailure | TurnBusy>> {
  const { userId } = input.person;
  const messageId = randomUUID();
  const held = await beginTurn(clients, userId, messageId);
  if (!held.ok) {
    const code = held.error.code === "turn_in_progress" ? held.error.code : "storage_unavailable";
    return err({ code, changes: [] });
  }

  const turn = held.value;
  const conversation = new SupabaseConversation(clients);
  const run = planRun(conversation, turn.id, messageId);
  // Asked to stop, or another turn took its place.
  const stopper = new AbortController();
  const letGo = keepTurn(turn, () => stopper.abort());
  try {
    return await runChatTurn(
      {
        ...deps,
        clock: { now: () => new Date() },
        messages: run.messages,
        usage: conversation,
        facts: new SupabaseMemory(clients),
        newUseId: run.newUseId,
      },
      { ...input, signal: AbortSignal.any([input.signal, stopper.signal]) },
    );
  } finally {
    letGo();
    await turn.end();
  }
}
