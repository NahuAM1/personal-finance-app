import type { Result } from "@/lib/result";
import type { StorageFailure, Stored } from "./finance-ports";

// Ported from AUREN's src/modules/memory/memory-ports.ts, without the goals: those of this app
// are savings goals, with tools of their own (goal-tools).

/** The values of `user_facts.kind`: what helps with the money of a person. */
export const FACT_KINDS = ["income", "spending", "preference", "other"] as const;
export type FactKind = (typeof FACT_KINDS)[number];

export interface NewFact {
  kind: FactKind;
  content: string;
}

export interface Fact extends NewFact {
  id: string;
}

export interface FactLimit {
  code: "limit_reached";
}

export interface FactStore {
  /** The oldest first. */
  listFacts(userId: string): Stored<Fact[]>;
  /** With the source `conversation`. */
  addFact(userId: string, fact: NewFact): Promise<Result<Fact, StorageFailure | FactLimit>>;
}
