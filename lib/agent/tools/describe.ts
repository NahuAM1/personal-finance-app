import type { JsonObject } from "@/lib/ai/chat-message";
import type {
  Card,
  CreditPurchase,
  Installment,
  Investment,
  Movement,
  PeriodTotals,
  SavingsGoal,
} from "./finance-ports";

// What the model reads of each record, as AUREN's describe-entry: the same shape in the
// blocks of the context and in the answers of the tools. Every number comes from the store.

export function describeMovement(movement: Movement, baseCurrency: string): JsonObject {
  const { id, type, date, amount, originalAmount, currency, category, description } = movement;
  const foreign = currency !== baseCurrency;
  return {
    id,
    type,
    date,
    amount,
    ...(foreign ? { original_amount: originalAmount, original_currency: currency } : {}),
    category,
    description,
  };
}

/** Within a percent, from what the store says. */
function progressOf({ currentAmount, targetAmount }: SavingsGoal): number {
  if (targetAmount <= 0) return 0;
  return Math.round((currentAmount / targetAmount) * 100);
}

export function describeGoal(goal: SavingsGoal): JsonObject {
  const { id, name, targetAmount, currentAmount, currency, deadline, category } = goal;
  return {
    id,
    name,
    target_amount: targetAmount,
    current_amount: currentAmount,
    progress_percent: progressOf(goal),
    currency,
    deadline,
    category,
  };
}

export function describeCard({ id, name, network, lastFour }: Card): JsonObject {
  return { id, name, network, ...(lastFour === null ? {} : { last_four: lastFour }) };
}

export function describeInvestment(investment: Investment): JsonObject {
  const { id, type, description, amount, originalAmount, currency, startDate, isLiquidated } = investment;
  return {
    id,
    type,
    description,
    amount,
    original_amount: originalAmount,
    currency,
    start_date: startDate,
    liquidated: isLiquidated,
  };
}

export function describePurchase(purchase: CreditPurchase): JsonObject {
  const { id, description, category, totalAmount, installments, monthlyAmount, startDate, currency, cardId } = purchase;
  return {
    id,
    description,
    category,
    total_amount: totalAmount,
    installments,
    monthly_amount: monthlyAmount,
    start_date: startDate,
    currency,
    card_id: cardId,
  };
}

export function describeInstallment(installment: Installment): JsonObject {
  const { purchaseId, description, number, of, dueDate, amount, currency } = installment;
  return { purchase_id: purchaseId, description, number, of, due_date: dueDate, amount, currency };
}

/** The totals of a period: by type and by category in the base currency, and as they were paid. */
export function describeTotals(totals: PeriodTotals, withMonths = true): JsonObject {
  const months = new Set(totals.byMonth.map(({ month }) => month));
  return {
    from: totals.from,
    to: totals.to,
    movements: totals.count,
    by_type: totals.byType.map(({ type, total }) => ({ type, total })),
    paid_in: totals.byCurrency.map(({ type, currency, total }) => ({ type, currency, total })),
    by_category: totals.byCategory.map(({ type, category, total }) => ({ type, category, total })),
    ...(withMonths && months.size > 1
      ? { by_month: totals.byMonth.map(({ month, type, total }) => ({ month, type, total })) }
      : {}),
  };
}
