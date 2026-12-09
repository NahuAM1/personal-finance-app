import { err, ok } from "@/lib/result";
import type { AgentCreditPurchaseRecords } from "@/lib/agent/credit-purchase-builder";
import type {
  Card,
  Change,
  CreditPurchase,
  DeletedMovement,
  FinanceSettings,
  FinanceStore,
  Installment,
  Investment,
  Movement,
  MovementQuery,
  MovementSnapshot,
  MovementType,
  NewInvestment,
  NewMovement,
  NewSavingsGoal,
  PeriodTotals,
  SavingsGoal,
  StorageFailure,
  Stored,
  TotalsQuery,
  Reverted,
  Written,
} from "./finance-ports";
import { REFUSALS, REVERTED, centsOf, refused, sameSnapshot } from "./finance-ports";
import { totalsOf } from "./totals";

// The finances of the tests and of the evals, as AUREN's in-memory-tracking. The one of the
// app is the database (supabase-finance). Every read and write names the person.

interface Owned<T> {
  userId: string;
  value: T;
}

interface MovementRow extends Omit<DeletedMovement, "type"> {
  id: string;
  type: MovementType;
  /** Why the agent may not change it, as `FinanceStore.lockOf`. */
  lock: string | null;
}

export interface MovementSeed {
  type?: MovementType;
  /** In the base currency. */
  amount: number;
  currency?: string;
  /** Without it, the amount: the currency is the base one. */
  originalAmount?: number;
  category?: string;
  description?: string;
  date: string;
  lock?: string | null;
}

const DEFAULT_SETTINGS: FinanceSettings = { baseCurrency: "ARS", rateType: "oficial" };
const UNAVAILABLE: StorageFailure = { code: "unavailable" };

function toMovement({ id, type, amount, original_amount, currency, category, description, date }: MovementRow): Movement {
  return { id, type, amount, originalAmount: original_amount, currency, category, description, date };
}

function byNewest(a: MovementRow, b: MovementRow): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  const created = (b.created_at ?? "").localeCompare(a.created_at ?? "");
  return created || b.id.localeCompare(a.id);
}

export class InMemoryFinance implements FinanceStore {
  private readonly settingsOf = new Map<string, FinanceSettings>();
  private readonly rows: Owned<MovementRow>[] = [];
  private readonly cardRows: Owned<Card>[] = [];
  private readonly goalRows: Owned<SavingsGoal>[] = [];
  private readonly investmentRows: Owned<Investment>[] = [];
  private readonly purchaseRows: Owned<CreditPurchase>[] = [];
  private readonly installmentRows: Installment[] = [];
  private sequence = 0;
  private broken = false;

  /** From now on, every read and write fails as a database that does not answer. */
  breakDown(): void {
    this.broken = true;
  }

  setSettings(userId: string, settings: FinanceSettings): void {
    this.settingsOf.set(userId, settings);
  }

  seedMovement(userId: string, seed: MovementSeed): Movement {
    const settings = this.settingsOf.get(userId) ?? DEFAULT_SETTINGS;
    const currency = seed.currency ?? settings.baseCurrency;
    const originalAmount = seed.originalAmount ?? seed.amount;
    const row: MovementRow = {
      id: crypto.randomUUID(),
      type: seed.type ?? "expense",
      amount: seed.amount,
      original_amount: originalAmount,
      currency,
      exchange_rate: originalAmount === 0 ? 1 : seed.amount / originalAmount,
      rate_source: "auto",
      base_currency: settings.baseCurrency,
      category: seed.category ?? "Otros",
      description: seed.description ?? "",
      date: seed.date,
      ...this.createdNow(),
      lock: seed.lock ?? null,
    };
    this.rows.push({ userId, value: row });
    return toMovement(row);
  }

  seedCard(userId: string, card: Omit<Card, "id">): Card {
    const value = { id: crypto.randomUUID(), ...card };
    this.cardRows.push({ userId, value });
    return value;
  }

  seedGoal(userId: string, goal: Omit<SavingsGoal, "id">): SavingsGoal {
    const value = { id: crypto.randomUUID(), ...goal };
    this.goalRows.push({ userId, value });
    return value;
  }

  movementsOf(userId: string): Movement[] {
    return this.own(this.rows, userId).map(toMovement);
  }

  goalsOf(userId: string): SavingsGoal[] {
    return this.own(this.goalRows, userId);
  }

  investmentsOf(userId: string): Investment[] {
    return this.own(this.investmentRows, userId);
  }

  purchasesOf(userId: string): CreditPurchase[] {
    return this.own(this.purchaseRows, userId);
  }

  installmentsOf(purchaseId: string): Installment[] {
    return this.installmentRows.filter((one) => one.purchaseId === purchaseId);
  }

  async settings(userId: string): Stored<FinanceSettings> {
    return this.answer(() => this.settingsOf.get(userId) ?? DEFAULT_SETTINGS);
  }

  async movements(userId: string, query: MovementQuery): Stored<Movement[]> {
    return this.answer(() =>
      this.matching(userId, query)
        .sort(byNewest)
        .slice(0, query.limit)
        .map(toMovement),
    );
  }

  async totals(userId: string, query: TotalsQuery): Stored<PeriodTotals> {
    return this.answer(() => {
      const rows = this.matching(userId, query).map((row) => ({
        type: row.type,
        amount: row.amount,
        originalAmount: row.original_amount,
        currency: row.currency,
        category: row.category,
        date: row.date,
      }));
      return totalsOf(rows, query.from, query.to);
    });
  }

  async cards(userId: string): Stored<Card[]> {
    return this.answer(() => this.own(this.cardRows, userId));
  }

  async savingsGoals(userId: string): Stored<SavingsGoal[]> {
    return this.answer(() => this.own(this.goalRows, userId));
  }

  async investments(userId: string): Stored<Investment[]> {
    return this.answer(() => this.own(this.investmentRows, userId));
  }

  async creditPurchases(userId: string): Stored<CreditPurchase[]> {
    return this.answer(() => this.own(this.purchaseRows, userId));
  }

  async installmentsDue(userId: string, from: string, to: string): Stored<Installment[]> {
    return this.answer(() => {
      const ids = new Set(this.own(this.purchaseRows, userId).map(({ id }) => id));
      return this.installmentRows
        .filter((one) => ids.has(one.purchaseId) && one.dueDate >= from && one.dueDate <= to)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    });
  }

  async findMovement(userId: string, id: string): Stored<Movement | null> {
    return this.answer(() => {
      const row = this.movementRow(userId, id);
      return row ? toMovement(row) : null;
    });
  }

  async lockOf(userId: string, id: string): Stored<string | null> {
    return this.answer(() => {
      const row = this.movementRow(userId, id);
      if (!row) return null;
      if (row.type === "credit") return "Solo se pueden cambiar ingresos y gastos.";
      return row.lock;
    });
  }

  async addMovement(userId: string, movement: NewMovement): Stored<Written<Movement>> {
    return this.answer(() => {
      const row: MovementRow = {
        id: crypto.randomUUID(),
        type: movement.type,
        ...movement.money,
        category: movement.category,
        description: movement.description,
        date: movement.date,
        ...this.createdNow(),
        lock: null,
      };
      this.rows.push({ userId, value: row });
      return { value: toMovement(row), change: { kind: "created", table: "transactions", id: row.id } };
    });
  }

  async updateMovement(
    userId: string,
    id: string,
    update: Parameters<FinanceStore["updateMovement"]>[2],
  ): Stored<Written<Movement> | null> {
    return this.answer(() => {
      const row = this.movementRow(userId, id);
      if (!row || row.type === "credit") return null;
      const previous = { ...snapshotOf(row), type: row.type };
      Object.assign(row, {
        type: update.type,
        ...(update.money ?? {}),
        category: update.category,
        description: update.description,
        date: update.date,
      });
      const current = { ...snapshotOf(row), type: update.type };
      return { value: toMovement(row), change: { kind: "movement_updated", table: "transactions", id, previous, current } };
    });
  }

  async deleteMovement(userId: string, id: string): Stored<Written<Movement> | null> {
    return this.answer(() => {
      const index = this.rows.findIndex((one) => one.userId === userId && one.value.id === id);
      const row = this.rows[index]?.value;
      if (!row || row.type === "credit") return null;
      this.rows.splice(index, 1);
      const previous: DeletedMovement = {
        ...snapshotOf(row),
        type: row.type,
        created_at: row.created_at,
        is_recurring: row.is_recurring,
        paid: row.paid,
        due_date: row.due_date,
        installments: row.installments,
        current_installment: row.current_installment,
      };
      return { value: toMovement(row), change: { kind: "movement_deleted", table: "transactions", id, owner: userId, previous } };
    });
  }

  async addCreditPurchase(userId: string, { purchase, installments }: AgentCreditPurchaseRecords): Stored<Written<CreditPurchase>> {
    return this.answer(() => {
      const settings = this.settingsOf.get(userId) ?? DEFAULT_SETTINGS;
      const value: CreditPurchase = {
        id: crypto.randomUUID(),
        description: purchase.description,
        category: purchase.category,
        totalAmount: purchase.total_amount,
        installments: purchase.installments,
        monthlyAmount: purchase.monthly_amount,
        startDate: purchase.start_date,
        currency: settings.baseCurrency,
        cardId: purchase.card_id,
      };
      this.purchaseRows.push({ userId, value });
      for (const one of installments) {
        this.installmentRows.push({
          purchaseId: value.id,
          description: value.description,
          number: one.installment_number,
          of: value.installments,
          dueDate: one.due_date,
          amount: one.amount,
          currency: value.currency,
        });
      }
      return { value, change: { kind: "created", table: "credit_purchases", id: value.id } };
    });
  }

  async addSavingsGoal(userId: string, goal: NewSavingsGoal): Stored<Written<SavingsGoal>> {
    return this.answer(() => {
      const value: SavingsGoal = { id: crypto.randomUUID(), ...goal, currentAmount: 0 };
      this.goalRows.push({ userId, value });
      return { value, change: { kind: "created", table: "expense_plans", id: value.id } };
    });
  }

  async depositToGoal(userId: string, goalId: string, amount: number): Stored<Written<SavingsGoal> | null> {
    return this.answer(() => {
      const goal = this.own(this.goalRows, userId).find(({ id }) => id === goalId);
      if (!goal) return null;
      goal.currentAmount = (centsOf(goal.currentAmount) + centsOf(amount)) / 100;
      return { value: { ...goal }, change: { kind: "goal_deposited", table: "expense_plans", id: goalId, amount } };
    });
  }

  async addInvestment(userId: string, investment: NewInvestment): Stored<Written<Investment>> {
    return this.answer(() => {
      const value: Investment = {
        id: crypto.randomUUID(),
        type: investment.type,
        description: investment.description,
        amount: investment.money.amount,
        originalAmount: investment.money.original_amount,
        currency: investment.money.currency,
        startDate: investment.startDate,
        isLiquidated: false,
      };
      this.investmentRows.push({ userId, value });
      return { value, change: { kind: "created", table: "investments", id: value.id } };
    });
  }

  async revert(userId: string, change: Change): Stored<Reverted> {
    return this.answer(() => this.undo(userId, change));
  }

  private undo(userId: string, change: Change): Reverted {
    switch (change.kind) {
      case "created":
        return this.removeCreated(userId, change.table, change.id) ? REVERTED : refused(REFUSALS.notYours);
      case "movement_updated": {
        const row = this.movementRow(userId, change.id);
        if (!row || row.type === "credit") return refused(REFUSALS.notYours);
        const now = { ...snapshotOf(row), type: row.type };
        if (!sameSnapshot(now, change.current)) return refused(REFUSALS.changedSince);
        Object.assign(row, change.previous);
        return REVERTED;
      }
      case "movement_deleted": {
        if (change.owner !== userId) return refused(REFUSALS.notYours);
        if (this.rows.some(({ value }) => value.id === change.id)) return refused(REFUSALS.idTaken);
        this.rows.push({ userId, value: { ...change.previous, id: change.id, lock: null } });
        return REVERTED;
      }
      case "goal_deposited": {
        const goal = this.own(this.goalRows, userId).find(({ id }) => id === change.id);
        if (!goal) return refused(REFUSALS.notYours);
        const left = centsOf(goal.currentAmount) - centsOf(change.amount);
        if (left < 0) return refused(REFUSALS.notEnough);
        goal.currentAmount = left / 100;
        return REVERTED;
      }
    }
  }

  private removeCreated(userId: string, table: Change["table"], id: string): boolean {
    const remove = <T extends { id: string }>(rows: Owned<T>[]): boolean => {
      const index = rows.findIndex((one) => one.userId === userId && one.value.id === id);
      if (index < 0) return false;
      rows.splice(index, 1);
      return true;
    };
    switch (table) {
      case "transactions":
        return remove(this.rows);
      case "expense_plans":
        return remove(this.goalRows);
      case "investments":
        return remove(this.investmentRows);
      case "credit_purchases": {
        if (!remove(this.purchaseRows)) return false;
        const left = this.installmentRows.filter((one) => one.purchaseId !== id);
        this.installmentRows.splice(0, this.installmentRows.length, ...left);
        return true;
      }
    }
  }

  private matching(userId: string, query: TotalsQuery): MovementRow[] {
    const text = query.text?.toLowerCase() ?? null;
    return this.own(this.rows, userId).filter(
      (row) =>
        row.date >= query.from &&
        row.date <= query.to &&
        (query.type === null || row.type === query.type) &&
        (query.category === null || row.category === query.category) &&
        (text === null || row.description.toLowerCase().includes(text)),
    );
  }

  private movementRow(userId: string, id: string): MovementRow | null {
    return this.rows.find((one) => one.userId === userId && one.value.id === id)?.value ?? null;
  }

  private own<T>(rows: Owned<T>[], userId: string): T[] {
    return rows.filter((one) => one.userId === userId).map(({ value }) => value);
  }

  private createdNow(): Pick<MovementRow, "created_at" | "is_recurring" | "paid" | "due_date" | "installments" | "current_installment"> {
    this.sequence += 1;
    return {
      created_at: new Date(Date.UTC(2000, 0, 1) + this.sequence * 1000).toISOString(),
      is_recurring: null,
      paid: null,
      due_date: null,
      installments: null,
      current_installment: null,
    };
  }

  private answer<T>(read: () => T): Stored<T> {
    return Promise.resolve(this.broken ? err(UNAVAILABLE) : ok(read()));
  }
}

function snapshotOf(row: MovementRow): Omit<MovementSnapshot, "type"> {
  const { amount, original_amount, currency, exchange_rate, rate_source, base_currency, category, description, date } = row;
  return { amount, original_amount, currency, exchange_rate, rate_source, base_currency, category, description, date };
}
