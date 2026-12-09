import { ok } from "@/lib/result";
import type { UsageRecord } from "@/lib/ai/features/usage-record";
import type { Clock, MessageStore, NewMessage, StoredMessage, UsageStore } from "./conversation-ports";

// Ported from AUREN's src/modules/conversation/in-memory-conversation.ts.
// The storage of the tests and of the evals. The one of the app is the database (T8).

interface Owned<T> {
  userId: string;
  value: T;
}

export class InMemoryConversation implements MessageStore, UsageStore {
  private readonly messages: Owned<StoredMessage>[] = [];
  private readonly usages: Owned<UsageRecord>[] = [];
  private readonly clock: Clock;

  constructor(clock: Clock) {
    this.clock = clock;
  }

  messagesOf(userId: string): StoredMessage[] {
    return this.messages.filter((one) => one.userId === userId).map(({ value }) => value);
  }

  usageOf(userId: string): UsageRecord[] {
    return this.usages.filter((one) => one.userId === userId).map(({ value }) => value);
  }

  async append(userId: string, message: NewMessage): ReturnType<MessageStore["append"]> {
    const value = { ...message, id: crypto.randomUUID(), createdAt: this.clock.now() };
    this.messages.push({ userId, value });
    return ok(value);
  }

  async listSince(
    userId: string,
    since: Date,
    limit: number,
  ): ReturnType<MessageStore["listSince"]> {
    const found = this.messagesOf(userId).filter(({ createdAt }) => createdAt >= since);
    return ok(found.slice(-limit));
  }

  async record(userId: string, value: UsageRecord): ReturnType<UsageStore["record"]> {
    this.usages.push({ userId, value });
    return ok("recorded");
  }
}
