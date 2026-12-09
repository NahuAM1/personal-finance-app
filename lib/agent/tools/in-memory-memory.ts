import { err, ok } from "@/lib/result";
import type { Fact, FactStore, NewFact } from "./memory-ports";

// Ported from AUREN's src/modules/memory/in-memory-memory.ts.
// The storage of the tests and of the evals. The one of the app is the database.

/** The limit of the database. */
export const MAX_FACTS = 50;

export class InMemoryMemory implements FactStore {
  private readonly facts = new Map<string, Fact[]>();
  private broken = false;

  factsOf(userId: string): Fact[] {
    return this.facts.get(userId) ?? [];
  }

  /** From now on, it does not answer. */
  breakDown(): void {
    this.broken = true;
  }

  async listFacts(userId: string): ReturnType<FactStore["listFacts"]> {
    if (this.broken) return err({ code: "unavailable" });
    return ok([...this.factsOf(userId)]);
  }

  async addFact(userId: string, fact: NewFact): ReturnType<FactStore["addFact"]> {
    if (this.broken) return err({ code: "unavailable" });
    const facts = this.factsOf(userId);
    if (facts.length >= MAX_FACTS) return err({ code: "limit_reached" });

    const added = { id: crypto.randomUUID(), ...fact };
    this.facts.set(userId, [...facts, added]);
    return ok(added);
  }
}
