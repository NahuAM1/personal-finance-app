import { err } from "@/lib/result";
import type { MessageStore } from "@/lib/agent/turn/conversation-ports";
import type { SupabaseConversation } from "./supabase-conversation";

// After AUREN's src/modules/chat/messages-of-run.ts. There the browser names the message and a
// failed one can be sent again; here the server makes its id, once for each turn, so that the
// app's AI counts every message (claim_app_ai counts up to three attempts of one id once).

export type RunStorage = Pick<SupabaseConversation, "listSince" | "saveInTurn">;

export interface Run {
  /** Made by the server: the message that the turn lock holds, and what the person says. */
  messageId: string;
  /** The messages of the turn, stored only while it holds the lock. */
  messages: MessageStore;
  /** The use of the AI of the turn: the same id. */
  newUseId(): string;
}

/** One id for the lock, for what the person says and for the use of the AI. */
export function planRun(storage: RunStorage, turnId: string, messageId: string): Run {
  return {
    messageId,
    newUseId: () => messageId,
    messages: {
      async append(userId, message): ReturnType<MessageStore["append"]> {
        if (message.role === "user" && message.id !== messageId) return err({ code: "unavailable" });
        return storage.saveInTurn(userId, turnId, message);
      },
      listSince: (userId, since, limit) => storage.listSince(userId, since, limit),
    },
  };
}
