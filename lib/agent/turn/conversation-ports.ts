import type { Result } from "@/lib/result";
import type { UsageRecord } from "@/lib/ai/features/usage-record";
import type { Change, StorageFailure, Stored } from "@/lib/agent/tools/finance-ports";
import type { UserRole } from "@/types/database";
import type { MessagePart } from "./message-parts";

// Ported from AUREN's src/modules/conversation/conversation-ports.ts. The app stores the
// messages in the database (lib/agent/conversation/supabase-conversation.ts); the tests and the
// evals keep them in memory.

/** How a message ended. */
export type MessageStatus = "complete" | "interrupted" | "failed";
/**
 * As it is stored: `writing` while its turn may still add to it. It cannot be undone until it
 * ends, with how it ended, or as `interrupted` when its turn ends or another one begins.
 */
export type StoredStatus = MessageStatus | "writing";

/** Somebody undid the answer while its turn was writing it: it does not change any more. */
export interface AnswerUndone {
  code: "undone";
}

export interface NewMessage {
  /**
   * Made by the server, never by the browser. What a person says takes the use id of its turn,
   * which can then be counted only once.
   */
  id: string;
  role: "user" | "assistant";
  parts: MessagePart[];
  status: StoredStatus;
  /** What the tools of an answer created or changed, with what undoes it. None for a person. */
  changes: Change[];
}

/** As the conversation is read back for the next turns. */
export interface StoredMessage {
  id: string;
  role: NewMessage["role"];
  parts: MessagePart[];
  status: StoredStatus;
  createdAt: Date;
}

/** The only conversation of each person. What is read passes `messagePartsSchema`. */
export interface MessageStore {
  /**
   * What a person says is stored once. An answer with the same id takes the place of one that
   * is `writing`: the turn keeps what there is of it each time that a tool writes. One that
   * was undone is not stored again.
   */
  append(userId: string, message: NewMessage): Promise<Result<StoredMessage, StorageFailure | AnswerUndone>>;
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
