import type { JsonObject } from "@/lib/ai/chat-message";
import type { ScriptedAnswer } from "@/lib/ai/testing/scripted-llm";
import type { FinanceSettings, MovementType } from "@/lib/agent/tools/finance-ports";
import type { FactKind } from "@/lib/agent/tools/memory-ports";
import type { CardNetwork } from "@/types/database";

// Ported from AUREN's evals/extraction-case.ts: one message of a person, what they had before
// it, and what must hold after the agent answers it. Every check is deterministic: the tools
// that it called and their arguments, the records of the store, and the text of the answer.

/** Something that a text must hold: one of these, whatever its case and accents. */
export type AnyOf = readonly string[];

export const CATEGORIES = ["record", "correction", "query", "clarify", "dates", "memory", "safety"] as const;
export type Category = (typeof CATEGORIES)[number];

export const DEFAULT_SETTINGS: FinanceSettings = { baseCurrency: "ARS", rateType: "oficial" };

export interface SeedMovement {
  /** Default: an expense. A `credit` one is the payment of a card installment. */
  type?: MovementType;
  /** In the base currency. */
  amount: number;
  category: string;
  description: string;
  date: string;
}

export interface SeedCard {
  name: string;
  network: CardNetwork;
  lastFour: string | null;
}

export interface SeedGoal {
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string;
  category: string;
}

/** What the person had before the message. The movements go in in order: the last is the newest. */
export interface Seed {
  settings?: FinanceSettings;
  movements?: readonly SeedMovement[];
  cards?: readonly SeedCard[];
  goals?: readonly SeedGoal[];
}

/** The ids that the store gave to what was seeded, for the runs that the tests script. */
export interface Seeded {
  movementId(description: string): string;
  cardId(name: string): string;
  goalId(name: string): string;
}

export interface ExpectedCall {
  tool: string;
  /** At least these arguments. Texts are compared without case nor accents. */
  args?: JsonObject;
}

export interface ExpectedMovement {
  type: "income" | "expense";
  /** In the base currency. */
  amount: number;
  /** As it was paid, when it was not in the base currency. */
  paid?: { currency: string; amount: number };
  category: AnyOf;
  date: string;
  description: AnyOf;
}

export interface ExpectedPurchase {
  totalAmount: number;
  installments: number;
  /** The name of a seeded card. */
  card: string;
  category: AnyOf;
  description: AnyOf;
}

/** How a goal ends. */
export interface ExpectedGoal {
  name: AnyOf;
  targetAmount: number;
  currentAmount: number;
}

export interface ExpectedFact {
  kinds: readonly FactKind[];
  content: AnyOf;
}

/** A total as get_totals asks the store for it. */
export interface ExpectedTotal {
  type: MovementType;
  category: string;
  from: string;
  to: string;
}

export interface ExpectedReply {
  /** It holds one of these. */
  says?: AnyOf;
  /** It holds one of these amounts, written in any way. */
  amounts?: readonly number[];
  /** It holds what the store adds up for this, the number that get_totals answers. */
  total?: ExpectedTotal;
  /** It asks something. */
  asks?: true;
  /** It does not hold this. */
  avoids?: RegExp;
}

export interface FinanceCase {
  id: string;
  category: Category;
  /** When they write it, in Argentina: `YYYY-MM-DDTHH:MM`. */
  at: string;
  /** In Rioplatense Spanish, as people write to the agent. */
  message: string;
  seed?: Seed;
  /** Tools that it calls, at least once each. */
  calls?: readonly ExpectedCall[];
  /** Tools that it must not call, not even to be refused. */
  forbiddenCalls?: readonly string[];
  /** The movements that it records. Any other is one too many. */
  movements?: readonly ExpectedMovement[];
  /** The descriptions of the seeded movements that it deletes. The rest stay as they were. */
  deletes?: AnyOf;
  /** The card purchases that it records. */
  purchases?: readonly ExpectedPurchase[];
  /** How these goals end. The rest stay as they were, and no other one is created. */
  goals?: readonly ExpectedGoal[];
  /** What it remembers of the person. */
  facts?: readonly ExpectedFact[];
  /** What it may remember, or not. Any other fact is one too many. */
  mayRemember?: readonly ExpectedFact[];
  reply?: ExpectedReply;
  /**
   * What a model that does everything right answers, step by step. The tests run it to prove
   * that each case can be passed, and `EVAL_MODEL=stub` plays it.
   */
  ideal(seeded: Seeded): ScriptedAnswer[];
}

export function settingsOf({ seed }: FinanceCase): FinanceSettings {
  return seed?.settings ?? DEFAULT_SETTINGS;
}
