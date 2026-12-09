import { err, ok } from "@/lib/result";
import type { UsageRecord } from "@/lib/ai/features/usage-record";
import type { Change } from "@/lib/agent/tools/finance-ports";
import type { Clock, MessageStore, NewMessage, StoredMessage, UsageStore } from "./conversation-ports";

// Ported from AUREN's src/modules/conversation/in-memory-conversation.ts.
// The storage of the tests and of the evals. The one of the app is the database, which keeps
// the same rules (save_chat_message).

interface Owned<T> {
  userId: string;
  value: T;
}

/** A message as it is kept, with what its tools wrote. */
export interface KeptMessage extends StoredMessage {
  changes: Change[];
  undone: boolean;
}

export class InMemoryConversation implements MessageStore, UsageStore {
  private readonly messages: Owned<KeptMessage>[] = [];
  private readonly usages: Owned<UsageRecord>[] = [];
  private readonly clock: Clock;

  constructor(clock: Clock) {
    this.clock = clock;
  }

  messagesOf(userId: string): KeptMessage[] {
    return this.messages.filter((one) => one.userId === userId).map(({ value }) => value);
  }

  usageOf(userId: string): UsageRecord[] {
    return this.usages.filter((one) => one.userId === userId).map(({ value }) => value);
  }

  /** As "Deshacer" marks it, whatever its status: the database refuses one being written. */
  undo(messageId: string): void {
    const found = this.messages.find(({ value }) => value.id === messageId);
    if (found) found.value = { ...found.value, undone: true };
  }

  async append(userId: string, message: NewMessage): ReturnType<MessageStore["append"]> {
    const index = this.messages.findIndex(({ value }) => value.id === message.id);
    const found = this.messages[index];
    if (!found) {
      const value = { ...message, createdAt: this.clock.now(), undone: false };
      this.messages.push({ userId, value });
      return ok(storedOf(value));
    }

    const { value: before } = found;
    if (found.userId === userId && before.undone) return err({ code: "undone" });
    const canBeReplaced =
      found.userId === userId &&
      before.role === "assistant" &&
      message.role === "assistant" &&
      before.status === "writing";
    if (!canBeReplaced) return err({ code: "unavailable" });
    const value = { ...before, parts: message.parts, status: message.status, changes: message.changes };
    this.messages[index] = { userId, value };
    return ok(storedOf(value));
  }

  async listSince(
    userId: string,
    since: Date,
    limit: number,
  ): ReturnType<MessageStore["listSince"]> {
    const found = this.messagesOf(userId).filter(({ createdAt }) => createdAt >= since);
    return ok(found.slice(-limit).map(storedOf));
  }

  async record(userId: string, value: UsageRecord): ReturnType<UsageStore["record"]> {
    this.usages.push({ userId, value });
    return ok("recorded");
  }
}

function storedOf({ id, role, parts, status, createdAt }: KeptMessage): StoredMessage {
  return { id, role, parts, status, createdAt };
}
