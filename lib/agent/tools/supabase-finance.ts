import "server-only";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Failure, Result } from "@/lib/result";
import type { AgentCreditPurchaseRecords } from "@/lib/agent/credit-purchase-builder";
import { syncBalances } from "@/lib/balances";
import { isArsRateType } from "@/lib/currency/currencies";
import { canEditMovement, lockForLinks } from "@/lib/movement-edit";
import type { MovementLink } from "@/lib/movement-edit";
import type { Database } from "@/types/database";
import {
  INVESTMENT_TYPES,
  MOVEMENT_TYPES,
  REFUSALS,
  REVERTED,
  centsOf,
  deletedMovementSchema,
  movementSnapshotSchema,
  refused,
} from "./finance-ports";
import type {
  Card,
  Change,
  CreditPurchase,
  FinanceSettings,
  FinanceTable,
  FinanceStore,
  Installment,
  Investment,
  Movement,
  MovementQuery,
  MovementSnapshot,
  MovementUpdate,
  NewInvestment,
  NewMovement,
  NewSavingsGoal,
  PeriodTotals,
  Reverted,
  SavingsGoal,
  StorageFailure,
  Stored,
  TotalsQuery,
  Written,
} from "./finance-ports";
import { totalsOfCents } from "./totals";

// The finances of a person in the database, through their own client: the policies of every
// table apply, and every query names them too. It reuses the helpers of the app that take a
// client (lib/balances, lib/movement-edit); those of lib/database-api use the client of the
// browser, which a server has not.

type Client = SupabaseClient<Database>;
type TransactionUpdate = Database["public"]["Tables"]["transactions"]["Update"];

const STORAGE_MS = 8_000;
const MAX_RECORDS = 500;

const MOVEMENT_COLUMNS = "id, type, amount, original_amount, currency, category, description, date";
const SNAPSHOT_COLUMNS =
  "type, amount, original_amount, currency, exchange_rate, rate_source, base_currency, category, description, date";
const DELETED_COLUMNS = `${SNAPSHOT_COLUMNS}, created_at, is_recurring, paid, due_date, installments, current_installment`;
const GOAL_COLUMNS = "id, name, target_amount, current_amount, currency, deadline, category";
const INVESTMENT_COLUMNS =
  "id, investment_type, description, amount, original_amount, currency, start_date, is_liquidated";
const PURCHASE_COLUMNS =
  "id, description, category, total_amount, installments, monthly_amount, start_date, currency, card_id";

const money = z.number();

const movementRow = z.object({
  id: z.string(),
  type: z.enum(MOVEMENT_TYPES),
  amount: money,
  original_amount: money,
  currency: z.string(),
  category: z.string(),
  description: z.string(),
  date: z.string(),
});

const movementType = z.enum(MOVEMENT_TYPES);
const cents = z.int();
/** What public.month_totals answers. */
const totalsAnswer = z
  .object({
    count: z.int().nonnegative(),
    by_type: z.array(z.object({ type: movementType, cents })),
    by_currency: z.array(z.object({ type: movementType, currency: z.string(), cents })),
    by_category: z.array(z.object({ type: movementType, category: z.string(), cents })),
    by_month: z.array(z.object({ type: movementType, month: z.string(), cents })),
  })
  .transform(({ count, by_type: byType, by_currency: byCurrency, by_category: byCategory, by_month: byMonth }) => ({
    count,
    byType,
    byCurrency,
    byCategory,
    byMonth,
  }));

const goalRow = z.object({
  id: z.string(),
  name: z.string(),
  target_amount: money,
  current_amount: money.nullable(),
  currency: z.string(),
  deadline: z.string(),
  category: z.string(),
});

const investmentRow = z.object({
  id: z.string(),
  investment_type: z.enum(INVESTMENT_TYPES),
  description: z.string(),
  amount: money,
  original_amount: money,
  currency: z.string(),
  start_date: z.string(),
  is_liquidated: z.boolean(),
});

const purchaseRow = z.object({
  id: z.string(),
  description: z.string(),
  category: z.string(),
  total_amount: money,
  installments: z.int(),
  monthly_amount: money,
  start_date: z.string(),
  currency: z.string(),
  card_id: z.string().nullable(),
});

const installmentRow = z.object({
  credit_purchase_id: z.string(),
  installment_number: z.int(),
  due_date: z.string(),
  amount: money,
  currency: z.string(),
  credit_purchases: z.object({ description: z.string(), installments: z.int() }),
});

const cardRow = z.object({
  id: z.string(),
  name: z.string(),
  network: z.enum(["visa", "mastercard", "amex", "cabal", "naranja", "other"]),
  last_four: z.string().nullable(),
});

const settingsRow = z.object({ base_currency: z.string(), ars_rate_type: z.string() });
const linkRow = z.object({
  type: z.enum(MOVEMENT_TYPES),
  service_id: z.string().nullable(),
  ticket_id: z.string().nullable(),
  parent_transaction_id: z.string().nullable(),
});
const typeRow = z.object({ type: z.enum(MOVEMENT_TYPES) });
/** What an update left, with its id. */
const changedRow = movementSnapshotSchema.extend({ id: z.string() });
const idRow = z.object({ id: z.string() });

/** Postgres: the key is taken. */
const UNIQUE_VIOLATION = "23505";

function budget(): AbortSignal {
  return AbortSignal.timeout(STORAGE_MS);
}

/** Logs what identifies the failure: the details of an error can hold the whole row. */
function failed(operation: string, error: Pick<PostgrestError, "code"> | null): Failure<StorageFailure> {
  console.error("Finance: the database did not do it", { operation, code: error?.code ?? null });
  return err({ code: "unavailable" });
}

/** The rows that a query answered, as the schema reads them. Null: one is not as expected. */
function rowsOf<T>(schema: z.ZodType<T>, data: object | null): T[] | null {
  const parsed = z.array(schema).safeParse(data ?? []);
  return parsed.success ? parsed.data : null;
}

/** `%`, `_` and `\` mean something in a pattern, and PostgREST reads `*` as `%`. */
function likePattern(text: string): string {
  return `%${text.replace(/\*/g, " ").replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

function toMovement(row: z.infer<typeof movementRow>): Movement {
  const { id, type, amount, original_amount: originalAmount, currency, category, description, date } = row;
  return { id, type, amount, originalAmount, currency, category, description, date };
}

function toGoal(row: z.infer<typeof goalRow>): SavingsGoal {
  const { id, name, target_amount: targetAmount, current_amount: current, currency, deadline, category } = row;
  return { id, name, targetAmount, currentAmount: current ?? 0, currency, deadline, category };
}

function toInvestment(row: z.infer<typeof investmentRow>): Investment {
  return {
    id: row.id,
    type: row.investment_type,
    description: row.description,
    amount: row.amount,
    originalAmount: row.original_amount,
    currency: row.currency,
    startDate: row.start_date,
    isLiquidated: row.is_liquidated,
  };
}

function toPurchase(row: z.infer<typeof purchaseRow>): CreditPurchase {
  return {
    id: row.id,
    description: row.description,
    category: row.category,
    totalAmount: row.total_amount,
    installments: row.installments,
    monthlyAmount: row.monthly_amount,
    startDate: row.start_date,
    currency: row.currency,
    cardId: row.card_id,
  };
}

function addCents(a: number, b: number): number {
  return (Math.round(a * 100) + Math.round(b * 100)) / 100;
}

export class SupabaseFinance implements FinanceStore {
  private readonly client: Client;

  constructor(client: Client) {
    this.client = client;
  }

  async settings(userId: string): Stored<FinanceSettings> {
    return this.guard("read the settings", async () => {
      const { data, error } = await this.client
        .from("user_settings")
        .select("base_currency, ars_rate_type")
        .eq("user_id", userId)
        .abortSignal(budget());
      if (error) return failed("read the settings", error);
      const [row] = rowsOf(settingsRow, data) ?? [];
      if (!row) return ok({ baseCurrency: "ARS", rateType: "oficial" });
      const rateType = isArsRateType(row.ars_rate_type) ? row.ars_rate_type : "oficial";
      return ok({ baseCurrency: row.base_currency, rateType });
    });
  }

  async movements(userId: string, query: MovementQuery): Stored<Movement[]> {
    return this.guard("read movements", async () => {
      const { data, error } = await this.filtered(MOVEMENT_COLUMNS, userId, query)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(query.limit)
        .abortSignal(budget());
      if (error) return failed("read movements", error);
      const rows = rowsOf(movementRow, data);
      return rows ? ok(rows.map(toMovement)) : failed("understand movements", null);
    });
  }

  /**
   * Added up by the database (public.month_totals), in whole cents, over the movements of the
   * person of the session: `userId` is that person, as everywhere here.
   */
  async totals(_userId: string, query: TotalsQuery): Stored<PeriodTotals> {
    return this.guard("add up movements", async () => {
      const { data, error } = await this.client
        .rpc("month_totals", {
          period_from: query.from,
          period_to: query.to,
          movement_type: query.type,
          movement_category: query.category,
          description_text: query.text,
        })
        .abortSignal(budget());
      if (error) return failed("add up movements", error);
      const sums = totalsAnswer.safeParse(data);
      return sums.success ? ok(totalsOfCents(sums.data, query.from, query.to)) : failed("understand the totals", null);
    });
  }

  async cards(userId: string): Stored<Card[]> {
    return this.guard("read cards", async () => {
      const { data, error } = await this.client
        .from("cards")
        .select("id, name, network, last_four")
        .eq("user_id", userId)
        .order("name", { ascending: true })
        .limit(MAX_RECORDS)
        .abortSignal(budget());
      if (error) return failed("read cards", error);
      const rows = rowsOf(cardRow, data);
      if (!rows) return failed("understand cards", null);
      return ok(rows.map(({ id, name, network, last_four: lastFour }) => ({ id, name, network, lastFour })));
    });
  }

  async savingsGoals(userId: string): Stored<SavingsGoal[]> {
    return this.guard("read savings goals", async () => {
      const { data, error } = await this.client
        .from("expense_plans")
        .select(GOAL_COLUMNS)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("deadline", { ascending: true })
        .limit(MAX_RECORDS)
        .abortSignal(budget());
      if (error) return failed("read savings goals", error);
      const rows = rowsOf(goalRow, data);
      return rows ? ok(rows.map(toGoal)) : failed("understand savings goals", null);
    });
  }

  async investments(userId: string): Stored<Investment[]> {
    return this.guard("read investments", async () => {
      const { data, error } = await this.client
        .from("investments")
        .select(INVESTMENT_COLUMNS)
        .eq("user_id", userId)
        .order("start_date", { ascending: false })
        .limit(MAX_RECORDS)
        .abortSignal(budget());
      if (error) return failed("read investments", error);
      const rows = rowsOf(investmentRow, data);
      return rows ? ok(rows.map(toInvestment)) : failed("understand investments", null);
    });
  }

  async creditPurchases(userId: string): Stored<CreditPurchase[]> {
    return this.guard("read card purchases", async () => {
      const { data, error } = await this.client
        .from("credit_purchases")
        .select(PURCHASE_COLUMNS)
        .eq("user_id", userId)
        .order("start_date", { ascending: false })
        .limit(MAX_RECORDS)
        .abortSignal(budget());
      if (error) return failed("read card purchases", error);
      const rows = rowsOf(purchaseRow, data);
      return rows ? ok(rows.map(toPurchase)) : failed("understand card purchases", null);
    });
  }

  async installmentsDue(userId: string, from: string, to: string): Stored<Installment[]> {
    return this.guard("read installments", async () => {
      const { data, error } = await this.client
        .from("credit_installments")
        .select(
          "credit_purchase_id, installment_number, due_date, amount, currency, credit_purchases!inner(user_id, description, installments)",
        )
        .eq("credit_purchases.user_id", userId)
        .eq("paid", false)
        .gte("due_date", from)
        .lte("due_date", to)
        .order("due_date", { ascending: true })
        .limit(MAX_RECORDS)
        .abortSignal(budget());
      if (error) return failed("read installments", error);
      const rows = rowsOf(installmentRow, data);
      if (!rows) return failed("understand installments", null);
      return ok(
        rows.map((row) => ({
          purchaseId: row.credit_purchase_id,
          description: row.credit_purchases.description,
          number: row.installment_number,
          of: row.credit_purchases.installments,
          dueDate: row.due_date,
          amount: row.amount,
          currency: row.currency,
        })),
      );
    });
  }

  async findMovement(userId: string, id: string): Stored<Movement | null> {
    return this.guard("read a movement", async () => {
      const { data, error } = await this.client
        .from("transactions")
        .select(MOVEMENT_COLUMNS)
        .eq("id", id)
        .eq("user_id", userId)
        .abortSignal(budget());
      // An id that is not a uuid is a movement that does not exist.
      if (error?.code === "22P02") return ok(null);
      if (error) return failed("read a movement", error);
      const rows = rowsOf(movementRow, data);
      if (!rows) return failed("understand a movement", null);
      const [row] = rows;
      return ok(row ? toMovement(row) : null);
    });
  }

  async lockOf(userId: string, id: string): Stored<string | null> {
    return this.guard("read the links of a movement", async () => {
      const { data, error } = await this.client
        .from("transactions")
        .select("type, service_id, ticket_id, parent_transaction_id")
        .eq("id", id)
        .eq("user_id", userId)
        .abortSignal(budget());
      if (error?.code === "22P02") return ok(null);
      if (error) return failed("read the links of a movement", error);
      const [row] = rowsOf(linkRow, data) ?? [];
      if (!row) return ok(null);
      if (!canEditMovement(row)) return ok("Solo se pueden cambiar ingresos y gastos.");

      const links: MovementLink[] = [];
      if (row.service_id) links.push("service");
      if (row.ticket_id) links.push("ticket");
      if (row.parent_transaction_id) links.push("parent");
      const pointing = await this.pointingAt(userId, id);
      if (!pointing.ok) return pointing;
      return ok(lockForLinks([...links, ...pointing.value])?.reason ?? null);
    });
  }

  async addMovement(userId: string, movement: NewMovement): Stored<Written<Movement>> {
    return this.guard("save a movement", async () => {
      const { data, error } = await this.client
        .from("transactions")
        .insert({
          user_id: userId,
          type: movement.type,
          ...movement.money,
          category: movement.category,
          description: movement.description,
          date: movement.date,
        })
        .select(MOVEMENT_COLUMNS)
        .abortSignal(budget());
      if (error) return failed("save a movement", error);
      const [row] = rowsOf(movementRow, data) ?? [];
      if (!row) return failed("understand a saved movement", null);
      await this.resync(userId, movement.date);
      return ok({ value: toMovement(row), change: { kind: "created", table: "transactions", id: row.id } });
    });
  }

  async updateMovement(userId: string, id: string, update: MovementUpdate): Stored<Written<Movement> | null> {
    return this.guard("change a movement", async () => {
      const before = await this.snapshot(userId, id, SNAPSHOT_COLUMNS, movementSnapshotSchema);
      if (!before.ok) return before;
      if (!before.value) return ok(null);
      const previous = before.value;

      const values = {
        type: update.type,
        ...(update.money ?? {}),
        category: update.category,
        description: update.description,
        date: update.date,
      };
      // Over what was read: a change in the app at the same time is not lost.
      const { data, error } = await this.updateHolding(userId, id, previous, values, `id, ${SNAPSHOT_COLUMNS}`);
      if (error) return failed("change a movement", error);
      const [row] = rowsOf(changedRow, data) ?? [];
      if (!row) return ok(null);
      const { id: changedId, ...current } = row;
      await this.resync(userId, previous.date < update.date ? previous.date : update.date);
      const value: Movement = {
        id: changedId,
        type: current.type,
        amount: current.amount,
        originalAmount: current.original_amount,
        currency: current.currency,
        category: current.category,
        description: current.description,
        date: current.date,
      };
      return ok({ value, change: { kind: "movement_updated", table: "transactions", id, previous, current } });
    });
  }

  async deleteMovement(userId: string, id: string): Stored<Written<Movement> | null> {
    return this.guard("delete a movement", async () => {
      const before = await this.snapshot(userId, id, DELETED_COLUMNS, deletedMovementSchema);
      if (!before.ok) return before;
      if (!before.value) return ok(null);
      const previous = before.value;

      const { data, error } = await this.client
        .from("transactions")
        .delete()
        .eq("id", id)
        .eq("user_id", userId)
        .in("type", ["income", "expense"])
        .select(MOVEMENT_COLUMNS)
        .abortSignal(budget());
      if (error) return failed("delete a movement", error);
      const [row] = rowsOf(movementRow, data) ?? [];
      if (!row) return ok(null);
      await this.resync(userId, previous.date);
      return ok({ value: toMovement(row), change: { kind: "movement_deleted", table: "transactions", id, owner: userId, previous } });
    });
  }

  async addCreditPurchase(
    userId: string,
    { purchase, installments }: AgentCreditPurchaseRecords,
  ): Stored<Written<CreditPurchase>> {
    return this.guard("save a card purchase", async () => {
      const { data, error } = await this.client
        .from("credit_purchases")
        .insert({ ...purchase, user_id: userId })
        .select(PURCHASE_COLUMNS)
        .abortSignal(budget());
      if (error) return failed("save a card purchase", error);
      const [row] = rowsOf(purchaseRow, data) ?? [];
      if (!row) return failed("understand a saved card purchase", null);

      // The installments take the currency and the rate of their purchase (fill_money_defaults).
      const { error: installmentsError } = await this.client
        .from("credit_installments")
        .insert(installments.map((one) => ({ ...one, credit_purchase_id: row.id })))
        .abortSignal(budget());
      if (installmentsError) {
        await this.client.from("credit_purchases").delete().eq("id", row.id).eq("user_id", userId);
        return failed("save the installments of a card purchase", installmentsError);
      }
      return ok({ value: toPurchase(row), change: { kind: "created", table: "credit_purchases", id: row.id } });
    });
  }

  async addSavingsGoal(userId: string, goal: NewSavingsGoal): Stored<Written<SavingsGoal>> {
    return this.guard("save a savings goal", async () => {
      const { data, error } = await this.client
        .from("expense_plans")
        .insert({
          user_id: userId,
          name: goal.name,
          target_amount: goal.targetAmount,
          current_amount: 0,
          currency: goal.currency,
          deadline: goal.deadline,
          category: goal.category,
        })
        .select(GOAL_COLUMNS)
        .abortSignal(budget());
      if (error) return failed("save a savings goal", error);
      const [row] = rowsOf(goalRow, data) ?? [];
      if (!row) return failed("understand a saved savings goal", null);
      return ok({ value: toGoal(row), change: { kind: "created", table: "expense_plans", id: row.id } });
    });
  }

  async depositToGoal(userId: string, goalId: string, amount: number): Stored<Written<SavingsGoal> | null> {
    return this.guard("deposit to a savings goal", async () => {
      const { data: found, error: readError } = await this.client
        .from("expense_plans")
        .select(GOAL_COLUMNS)
        .eq("id", goalId)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .abortSignal(budget());
      if (readError?.code === "22P02") return ok(null);
      if (readError) return failed("read a savings goal", readError);
      const [goal] = rowsOf(goalRow, found) ?? [];
      if (!goal) return ok(null);
      const current = goal.current_amount ?? 0;

      // Only over what was read: a deposit at the same time is not lost.
      const { data, error } = await this.client
        .from("expense_plans")
        .update({ current_amount: addCents(current, amount) })
        .eq("id", goalId)
        .eq("user_id", userId)
        .eq("current_amount", current)
        .select(GOAL_COLUMNS)
        .abortSignal(budget());
      if (error) return failed("deposit to a savings goal", error);
      const [row] = rowsOf(goalRow, data) ?? [];
      if (!row) return failed("deposit to a savings goal that changed", null);
      return ok({ value: toGoal(row), change: { kind: "goal_deposited", table: "expense_plans", id: goalId, amount } });
    });
  }

  async addInvestment(userId: string, investment: NewInvestment): Stored<Written<Investment>> {
    return this.guard("save an investment", async () => {
      const { data, error } = await this.client
        .from("investments")
        .insert({
          user_id: userId,
          investment_type: investment.type,
          description: investment.description,
          ...investment.money,
          start_date: investment.startDate,
          maturity_date: null,
          annual_rate: null,
          estimated_return: 0,
          is_liquidated: false,
          liquidation_date: null,
          actual_return: null,
          transaction_id: null,
        })
        .select(INVESTMENT_COLUMNS)
        .abortSignal(budget());
      if (error) return failed("save an investment", error);
      const [row] = rowsOf(investmentRow, data) ?? [];
      if (!row) return failed("understand a saved investment", null);
      return ok({ value: toInvestment(row), change: { kind: "created", table: "investments", id: row.id } });
    });
  }

  async revert(userId: string, change: Change): Stored<Reverted> {
    return this.guard("undo a change", async () => {
      const done = await this.undo(userId, change);
      if (done.ok && done.value.status === "reverted" && change.table === "transactions") await this.resync(userId);
      return done;
    });
  }

  private async undo(userId: string, change: Change): Stored<Reverted> {
    const { client } = this;
    switch (change.kind) {
      case "created":
        return this.removeCreated(userId, change.table, change.id);
      case "movement_updated": {
        // Only while it holds what the change left: what the person changed later stays.
        const { data, error } = await this.updateHolding(userId, change.id, change.current, change.previous, "id");
        const done = this.answered("undo a change of a movement", data, error);
        if (!done.ok || done.value.status === "reverted") return done;
        const found = await this.snapshot(userId, change.id, SNAPSHOT_COLUMNS, movementSnapshotSchema);
        if (!found.ok) return found;
        return ok(refused(found.value ? REFUSALS.changedSince : REFUSALS.notYours));
      }
      case "movement_deleted": {
        if (change.owner !== userId) return ok(refused(REFUSALS.notYours));
        const { created_at: createdAt, ...rest } = change.previous;
        const { error } = await client
          .from("transactions")
          .insert({ ...rest, ...(createdAt === null ? {} : { created_at: createdAt }), id: change.id, user_id: userId })
          .abortSignal(budget());
        // The id is taken: by the movement itself, or by somebody else's.
        if (error?.code === UNIQUE_VIOLATION) return ok(refused(REFUSALS.idTaken));
        return error ? failed("undo a deletion", error) : ok(REVERTED);
      }
      case "goal_deposited":
        return this.takeOut(userId, change.id, change.amount);
    }
  }

  /** What a tool created, only if it is the person's. */
  private async removeCreated(userId: string, table: FinanceTable, id: string): Stored<Reverted> {
    const { client } = this;
    const operation = "undo a creation";
    switch (table) {
      case "transactions": {
        const { data, error } = await client.from(table).delete().eq("id", id).eq("user_id", userId).select("id").abortSignal(budget());
        return this.answered(operation, data, error);
      }
      case "credit_purchases": {
        // Its installments go with it (on delete cascade).
        const { data, error } = await client.from(table).delete().eq("id", id).eq("user_id", userId).select("id").abortSignal(budget());
        return this.answered(operation, data, error);
      }
      case "investments": {
        const { data, error } = await client.from(table).delete().eq("id", id).eq("user_id", userId).select("id").abortSignal(budget());
        return this.answered(operation, data, error);
      }
      case "expense_plans": {
        // As the app removes a goal: it is marked deleted.
        const { data, error } = await client
          .from(table)
          .update({ deleted_at: new Date().toISOString() })
          .eq("id", id)
          .eq("user_id", userId)
          .is("deleted_at", null)
          .select("id")
          .abortSignal(budget());
        return this.answered(operation, data, error);
      }
    }
  }

  private answered(
    operation: string,
    data: object | null,
    error: PostgrestError | null,
  ): Result<Reverted, StorageFailure> {
    if (error?.code === "22P02") return ok(refused(REFUSALS.notYours));
    if (error) return failed(operation, error);
    const rows = rowsOf(idRow, data);
    return ok(rows && rows.length > 0 ? REVERTED : refused(REFUSALS.notYours));
  }

  /**
   * Takes a deposit out of a goal: exactly its amount, so the later deposits stay. Over what
   * was read, as a deposit: a change at the same time is not lost.
   */
  private async takeOut(userId: string, goalId: string, amount: number): Stored<Reverted> {
    const { data: found, error: readError } = await this.client
      .from("expense_plans")
      .select(GOAL_COLUMNS)
      .eq("id", goalId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .abortSignal(budget());
    if (readError?.code === "22P02") return ok(refused(REFUSALS.notYours));
    if (readError) return failed("read a savings goal", readError);
    const [goal] = rowsOf(goalRow, found) ?? [];
    if (!goal) return ok(refused(REFUSALS.notYours));
    const current = goal.current_amount ?? 0;
    const left = centsOf(current) - centsOf(amount);
    if (left < 0) return ok(refused(REFUSALS.notEnough));

    const { data, error } = await this.client
      .from("expense_plans")
      .update({ current_amount: left / 100 })
      .eq("id", goalId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .eq("current_amount", current)
      .select("id")
      .abortSignal(budget());
    if (error) return failed("undo a deposit", error);
    const [row] = rowsOf(idRow, data) ?? [];
    return ok(row ? REVERTED : refused(REFUSALS.changedSince));
  }

  /**
   * Changes an income or an expense of the person only while it holds `holding`, in one
   * conditional write: nothing that changed in between is overwritten.
   */
  private async updateHolding(
    userId: string,
    id: string,
    holding: MovementSnapshot,
    values: TransactionUpdate,
    columns: string,
  ): Promise<{ data: object | null; error: PostgrestError | null }> {
    const { data, error } = await this.client
      .from("transactions")
      .update(values)
      .eq("id", id)
      .eq("user_id", userId)
      .in("type", ["income", "expense"])
      .eq("type", holding.type)
      .eq("amount", holding.amount)
      .eq("original_amount", holding.original_amount)
      .eq("currency", holding.currency)
      .eq("exchange_rate", holding.exchange_rate)
      .eq("rate_source", holding.rate_source)
      .eq("base_currency", holding.base_currency)
      .eq("category", holding.category)
      .eq("description", holding.description)
      .eq("date", holding.date)
      .select(columns)
      .abortSignal(budget());
    return { data, error };
  }

  /** The row of an income or an expense of the person as the schema reads it. Null: none. */
  private async snapshot<T>(
    userId: string,
    id: string,
    columns: string,
    schema: z.ZodType<T>,
  ): Stored<T | null> {
    const { data, error } = await this.client
      .from("transactions")
      .select(columns)
      .eq("id", id)
      .eq("user_id", userId)
      .abortSignal(budget());
    if (error?.code === "22P02") return ok(null);
    if (error) return failed("read a movement", error);
    const [row] = rowsOf(z.json(), data) ?? [];
    if (row === undefined) return ok(null);
    const kind = typeRow.safeParse(row);
    if (!kind.success) return failed("understand a movement", null);
    if (kind.data.type === "credit") return ok(null);
    const parsed = schema.safeParse(row);
    return parsed.success ? ok(parsed.data) : failed("understand a movement", null);
  }

  /**
   * The records of the person that point at a movement, as lib/database-api getMovementLinks.
   * Installments and loan payments are theirs through their purchase and their loan. A trip
   * expense may be of another member of the trip, so all of them count: one that nobody sees
   * would let a movement that it needs be deleted.
   */
  private async pointingAt(userId: string, id: string): Stored<MovementLink[]> {
    const head = { count: "exact", head: true } as const;
    const { client } = this;
    const counted = await Promise.all([
      client
        .from("credit_installments")
        .select("id, credit_purchases!inner(user_id)", head)
        .eq("transaction_id", id)
        .eq("credit_purchases.user_id", userId)
        .abortSignal(budget()),
      client.from("investments").select("id", head).eq("transaction_id", id).eq("user_id", userId).abortSignal(budget()),
      client.from("loans").select("id", head).eq("transaction_id", id).eq("user_id", userId).abortSignal(budget()),
      client
        .from("loan_payments")
        .select("id, loans!inner(user_id)", head)
        .eq("transaction_id", id)
        .eq("loans.user_id", userId)
        .abortSignal(budget()),
      client.from("trip_expenses").select("id", head).eq("transaction_id", id).abortSignal(budget()),
    ]);
    const names: MovementLink[] = ["credit-installment", "investment", "loan", "loan-payment", "trip-expense"];
    const links: MovementLink[] = [];
    for (const [index, { count, error }] of counted.entries()) {
      if (error) return failed("read the links of a movement", error);
      const link = names[index];
      if (link && (count ?? 0) > 0) links.push(link);
    }
    return ok(links);
  }

  /** Movements of the person in a period, with the filters of a question. */
  private filtered(columns: string, userId: string, { from, to, type, category, text }: TotalsQuery) {
    let query = this.client
      .from("transactions")
      .select(columns)
      .eq("user_id", userId)
      .gte("date", from)
      .lte("date", to);
    if (type !== null) query = query.eq("type", type);
    if (category !== null) query = query.eq("category", category);
    if (text !== null) query = query.ilike("description", likePattern(text));
    return query;
  }

  /**
   * The running balance of the later movements, as the forms keep it. A sync that fails is
   * logged: the movement is saved, and the next one repairs the balance.
   */
  private async resync(userId: string, fromDate?: string): Promise<void> {
    try {
      await syncBalances(userId, this.client, fromDate);
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : null;
      console.error("Finance: the balances were not synced", { code });
    }
  }

  /** A query that throws is a database that is not available. */
  private async guard<T>(operation: string, run: () => Stored<T>): Stored<T> {
    try {
      return await run();
    } catch (error) {
      console.error("Finance: the database did not answer", {
        operation,
        reason: error instanceof Error ? error.name : "unknown",
      });
      return err({ code: "unavailable" });
    }
  }
}
