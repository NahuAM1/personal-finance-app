import "server-only";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Failure } from "@/lib/result";
import type { UsageRecord } from "@/lib/ai/features/usage-record";
import type { StorageFailure } from "@/lib/agent/tools/finance-ports";
import type { MessageStore, NewMessage, StoredMessage, UsageStore } from "@/lib/agent/turn/conversation-ports";
import { messagePartsSchema } from "@/lib/agent/turn/message-parts";
import type { Database, Json } from "@/types/database";

// Ported from AUREN's src/modules/conversation/supabase-conversation.ts: the conversation of
// each person, and what it cost, in the database. The person reads their own messages through
// their client; only the server writes them, and only within the turn that it holds
// (public.save_chat_message), with what the tools of each answer wrote.

type Client = SupabaseClient<Database>;

export interface ConversationClients {
  /** Signed in as the person: the policies of every table apply. */
  person: Client;
  /** With the secret key: it is the server's only. */
  server: Client;
}

const COLUMNS = "id, role, parts, status, created_at";
const STORAGE_MS = 8_000;
/** How public.save_chat_message says that the answer was undone while it was written. */
const ANSWER_UNDONE = "chat_message_undone";

const messageRowSchema = z
  .object({
    id: z.uuid(),
    role: z.enum(["user", "assistant"]),
    parts: messagePartsSchema,
    status: z.enum(["writing", "complete", "interrupted", "failed"]),
    created_at: z.iso.datetime({ offset: true }),
  })
  .transform(({ created_at: createdAt, ...message }): StoredMessage => ({ ...message, createdAt: new Date(createdAt) }));

function budget(): AbortSignal {
  return AbortSignal.timeout(STORAGE_MS);
}

/** Logs what identifies the failure: the details of an error can hold what was said. */
function failed(operation: string, error: Pick<PostgrestError, "code"> | null): Failure<StorageFailure> {
  console.error("Conversation: the database did not do it", { operation, code: error?.code ?? null });
  return err({ code: "unavailable" });
}

/** The rows that pass the schema. One that does not is left out, and logged. */
function readRows(data: object | null): StoredMessage[] {
  const rows = z.array(z.json()).safeParse(data ?? []);
  if (!rows.success) {
    console.error("Conversation: the messages are not as expected", { issues: rows.error.issues.length });
    return [];
  }
  return rows.data.flatMap((row): StoredMessage[] => {
    const message = messageRowSchema.safeParse(row);
    if (message.success) return [message.data];
    console.error("Conversation: a message is not as expected", { issues: message.error.issues.length });
    return [];
  });
}

/** The parts and changes as the columns take them: the same JSON. */
function jsonOf(value: NewMessage["parts"] | NewMessage["changes"]): Json {
  return z.json().parse(value);
}

export class SupabaseConversation implements UsageStore {
  private readonly clients: ConversationClients;

  constructor(clients: ConversationClients) {
    this.clients = clients;
  }

  /** The last ones of the person since then, at most `limit`, oldest first. */
  async listSince(
    ...[userId, since, limit]: Parameters<MessageStore["listSince"]>
  ): ReturnType<MessageStore["listSince"]> {
    try {
      const { data, error } = await this.clients.person
        .from("messages")
        .select(COLUMNS)
        .eq("user_id", userId)
        .gte("created_at", since.toISOString())
        .order("position", { ascending: false })
        .limit(limit)
        .abortSignal(budget());
      if (error) return failed("read the conversation", error);
      return ok(readRows(data).toReversed());
    } catch {
      return failed("read the conversation", null);
    }
  }

  /**
   * What is said in a turn, with its id: what a person says is stored once, and an answer
   * changes while it is `writing`. The database refuses it once another turn started, and
   * says so when the answer was undone.
   */
  async saveInTurn(...[userId, turnId, message]: [string, string, NewMessage]): ReturnType<MessageStore["append"]> {
    try {
      const { data, error } = await this.clients.server
        .rpc("save_chat_message", {
          person: userId,
          turn: turnId,
          message: message.id,
          message_role: message.role,
          message_parts: jsonOf(message.parts),
          message_status: message.status,
          message_changes: jsonOf(message.changes),
        })
        .abortSignal(budget());
      if (error?.message.startsWith(ANSWER_UNDONE)) return err({ code: "undone" });
      if (error) return failed("store a message of a turn", error);
      const [stored] = readRows(data);
      return stored ? ok(stored) : failed("store a message of a turn that was lost", null);
    } catch {
      return failed("store a message of a turn", null);
    }
  }

  async record(userId: string, usage: UsageRecord): ReturnType<UsageStore["record"]> {
    try {
      const { error } = await this.clients.server
        .from("ai_usage")
        .insert({
          user_id: userId,
          provider: usage.provider,
          model: usage.model,
          purpose: usage.purpose,
          input_tokens: usage.inputTokens,
          output_tokens: usage.outputTokens,
          cached_input_tokens: usage.cachedInputTokens,
          estimated_cost_micros: usage.estimatedCostMicros,
          outcome: usage.outcome,
          paid_by: usage.paidBy,
        })
        .abortSignal(budget());
      return error ? failed("record the usage", error) : ok("recorded");
    } catch {
      return failed("record the usage", null);
    }
  }
}
