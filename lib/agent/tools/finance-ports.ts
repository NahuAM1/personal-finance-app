import { z } from "zod";
import type { Result } from "@/lib/result";
import type { AgentCreditPurchaseRecords } from "@/lib/agent/credit-purchase-builder";
import type { ArsRateTypeValue } from "@/lib/currency/currencies";
import type { MoneyFields } from "@/lib/currency/money";
import type { CardNetwork, Investment as InvestmentRow } from "@/types/database";

// What the agent's tools read and write of a person's money, as AUREN's tracking-ports. The
// app's implementation is the database, through the person's own client (supabase-finance);
// the tests and the evals use in-memory-finance. Every method takes the id of the signed-in
// person and never reaches the rows of anybody else.

export interface StorageFailure {
  code: "unavailable";
}

export type Stored<T> = Promise<Result<T, StorageFailure>>;

export const MOVEMENT_TYPES = ["income", "expense", "credit"] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const INVESTMENT_TYPES = [
  "plazo_fijo",
  "fci",
  "bonos",
  "acciones",
  "crypto",
  "letras",
  "cedears",
  "cauciones",
  "fondos_comunes_inversion",
  "compra_divisas",
] as const satisfies readonly InvestmentRow["investment_type"][];
export type InvestmentType = (typeof INVESTMENT_TYPES)[number];

export interface FinanceSettings {
  baseCurrency: string;
  rateType: ArsRateTypeValue;
}

export interface Movement {
  id: string;
  type: MovementType;
  /** In the base currency of the person. */
  amount: number;
  /** In `currency`, as it was paid. */
  originalAmount: number;
  currency: string;
  category: string;
  description: string;
  date: string;
}

export interface NewMovement {
  type: "income" | "expense";
  money: MoneyFields;
  category: string;
  description: string;
  date: string;
}

/** What an income or an expense becomes. The money comes whole, or not at all. */
export interface MovementUpdate {
  type: "income" | "expense";
  /** Null: the stored money stays as it is, so that a rate is never looked up again. */
  money: MoneyFields | null;
  category: string;
  description: string;
  date: string;
}

export interface MovementQuery extends TotalsQuery {
  limit: number;
}

export interface TotalsQuery {
  from: string;
  to: string;
  type: MovementType | null;
  category: string | null;
  /** Part of the description, whatever its case. */
  text: string | null;
}

/** What the movements of a period add up to. The store adds them up, never the model. */
export interface PeriodTotals {
  from: string;
  to: string;
  count: number;
  /** In the base currency. */
  byType: { type: MovementType; total: number }[];
  /** In the currency of each movement, as it was paid. */
  byCurrency: { type: MovementType; currency: string; total: number }[];
  /** In the base currency. */
  byCategory: { type: MovementType; category: string; total: number }[];
  /** In the base currency, YYYY-MM. */
  byMonth: { month: string; type: MovementType; total: number }[];
}

export interface Card {
  id: string;
  name: string;
  network: CardNetwork;
  lastFour: string | null;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  currency: string;
  deadline: string;
  category: string;
}

export interface NewSavingsGoal {
  name: string;
  targetAmount: number;
  currency: string;
  deadline: string;
  category: string;
}

export interface Investment {
  id: string;
  type: InvestmentType;
  description: string;
  /** In the base currency. */
  amount: number;
  originalAmount: number;
  currency: string;
  startDate: string;
  isLiquidated: boolean;
}

export interface NewInvestment {
  type: InvestmentType;
  description: string;
  money: MoneyFields;
  startDate: string;
}

export interface CreditPurchase {
  id: string;
  description: string;
  category: string;
  totalAmount: number;
  installments: number;
  monthlyAmount: number;
  startDate: string;
  currency: string;
  cardId: string | null;
}

/** An installment of a card purchase that is not paid yet. */
export interface Installment {
  purchaseId: string;
  description: string;
  number: number;
  of: number;
  dueDate: string;
  amount: number;
  currency: string;
}

const uuid = z.uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currencyCode = z.string().regex(/^[A-Z]{3}$/);

/** An income or an expense as it was before the agent changed it. */
export const movementSnapshotSchema = z.strictObject({
  type: z.enum(["income", "expense"]),
  amount: z.number().nonnegative(),
  original_amount: z.number().nonnegative(),
  currency: currencyCode,
  exchange_rate: z.number().positive(),
  rate_source: z.enum(["auto", "manual"]),
  base_currency: currencyCode,
  category: z.string().min(1).max(100),
  description: z.string().max(2000),
  date: day,
});
export type MovementSnapshot = z.infer<typeof movementSnapshotSchema>;

const SNAPSHOT_KEYS = movementSnapshotSchema.keyof().options;

/** Whether a movement holds what a snapshot says, field by field. */
export function sameSnapshot(a: MovementSnapshot, b: MovementSnapshot): boolean {
  return SNAPSHOT_KEYS.every((key) => a[key] === b[key]);
}

/** The whole row of a movement that the agent deleted: what puts it back as it was. */
export const deletedMovementSchema = movementSnapshotSchema.extend({
  created_at: z.string().max(40).nullable(),
  is_recurring: z.boolean().nullable(),
  paid: z.boolean().nullable(),
  due_date: day.nullable(),
  installments: z.int().nullable(),
  current_installment: z.int().nullable(),
});
export type DeletedMovement = z.infer<typeof deletedMovementSchema>;

export const FINANCE_TABLES = ["transactions", "credit_purchases", "expense_plans", "investments"] as const;
export type FinanceTable = (typeof FINANCE_TABLES)[number];

/**
 * One record that a tool created or changed, with what undoes it. It goes to the person's
 * browser and may come back: `undoChanges` reads it with this schema and only for its owner.
 */
export const changeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("created"), table: z.enum(FINANCE_TABLES), id: uuid }),
  z.strictObject({
    kind: z.literal("movement_updated"),
    table: z.literal("transactions"),
    id: uuid,
    previous: movementSnapshotSchema,
    /** What the change left: it is undone only while the movement still holds it. */
    current: movementSnapshotSchema,
  }),
  z.strictObject({
    kind: z.literal("movement_deleted"),
    table: z.literal("transactions"),
    id: uuid,
    /** Whose it was: nobody else puts it back. */
    owner: uuid,
    previous: deletedMovementSchema,
  }),
  z.strictObject({
    kind: z.literal("goal_deposited"),
    table: z.literal("expense_plans"),
    id: uuid,
    /** What was deposited: undoing it takes away this, and keeps what came after. */
    amount: z.number().positive().max(1e12),
  }),
]);
export type Change = z.infer<typeof changeSchema>;

/** At most the writes of one turn, and some more. */
export const changesSchema = z.array(changeSchema).max(100);

/** What a write stored, with what undoes it. */
export interface Written<T> {
  value: T;
  change: Change;
}

/** Why a change was not undone, for the person. */
export const REFUSALS = {
  notYours: "No existe o no es tuyo.",
  changedSince: "Cambió después: no se deshizo para no pisar lo nuevo.",
  idTaken: "Ya hay un movimiento con ese id.",
  notEnough: "La meta ya no tiene ese monto para restar.",
} as const;

/** Of a revert: done, or why not. A refusal changed nothing. */
export type Reverted = { status: "reverted" } | { status: "refused"; reason: string };

export const REVERTED: Reverted = { status: "reverted" };

export function refused(reason: string): Reverted {
  return { status: "refused", reason };
}

/** Of the money of a goal, in whole cents. */
export function centsOf(amount: number): number {
  return Math.round(amount * 100);
}

export interface FinanceStore {
  settings(userId: string): Stored<FinanceSettings>;
  /** Newest first, at most `limit`. */
  movements(userId: string, query: MovementQuery): Stored<Movement[]>;
  totals(userId: string, query: TotalsQuery): Stored<PeriodTotals>;
  cards(userId: string): Stored<Card[]>;
  savingsGoals(userId: string): Stored<SavingsGoal[]>;
  investments(userId: string): Stored<Investment[]>;
  creditPurchases(userId: string): Stored<CreditPurchase[]>;
  /** Not paid, due in the period, the earliest first. */
  installmentsDue(userId: string, from: string, to: string): Stored<Installment[]>;

  findMovement(userId: string, id: string): Stored<Movement | null>;
  /**
   * Why the agent may not change or delete it: another table points at it, or it is not an
   * income nor an expense. Null: it may.
   */
  lockOf(userId: string, id: string): Stored<string | null>;
  addMovement(userId: string, movement: NewMovement): Stored<Written<Movement>>;
  /** Null: there is no such movement of the person. */
  updateMovement(userId: string, id: string, update: MovementUpdate): Stored<Written<Movement> | null>;
  deleteMovement(userId: string, id: string): Stored<Written<Movement> | null>;
  addCreditPurchase(userId: string, records: AgentCreditPurchaseRecords): Stored<Written<CreditPurchase>>;
  addSavingsGoal(userId: string, goal: NewSavingsGoal): Stored<Written<SavingsGoal>>;
  /** Adds the amount to what the goal has. Null: there is no such goal of the person. */
  depositToGoal(userId: string, goalId: string, amount: number): Stored<Written<SavingsGoal> | null>;
  addInvestment(userId: string, investment: NewInvestment): Stored<Written<Investment>>;
  /** Undoes one change of the person's own records. */
  revert(userId: string, change: Change): Stored<Reverted>;
}
