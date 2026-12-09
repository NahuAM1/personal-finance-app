import type { UsageRecord } from "@/lib/ai/features/usage-record";
import type { Stored } from "@/lib/agent/tools/finance-ports";
import type { UserRole } from "@/types/database";
import type { MessagePart } from "./message-parts";

// Ported from AUREN's src/modules/conversation/conversation-ports.ts. The messages of the
// database are T8's: here they come through the port, in memory in the tests and the evals.

export type MessageStatus = "complete" | "interrupted" | "failed";

export interface NewMessage {
  role: "user" | "assistant";
  parts: MessagePart[];
  status: MessageStatus;
}

export interface StoredMessage extends NewMessage {
  id: string;
  createdAt: Date;
}

/** The only conversation of each person. What is read passes `messagePartsSchema`. */
export interface MessageStore {
  append(userId: string, message: NewMessage): Stored<StoredMessage>;
  /** The last ones, at most `limit`, oldest first. */
  listSince(userId: string, since: Date, limit: number): Stored<StoredMessage[]>;
}

/** One record for each turn, with what all of its calls took (lib/ai/features/usage-record). */
export interface UsageStore {
  record(userId: string, usage: UsageRecord): Stored<"recorded">;
}

export interface Clock {
  now(): Date;
}

/** The signed-in person, as the session says. It never comes from the model. */
export interface Person {
  userId: string;
  /** Of `user.app_metadata`, through `roleFromAppMetadata`: whether the app's AI is theirs. */
  role: UserRole;
  /** How they like to be called. Null: they did not say. */
  displayName: string | null;
}
