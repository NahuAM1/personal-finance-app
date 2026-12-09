import { format } from 'date-fns';
import { es } from 'date-fns/locale/es';
import type { MoneyFields } from '@/lib/currency/money';
import { formatRateInput, type MoneyInputState } from '@/lib/currency/money-input';
import type { OmitNew, Transaction } from '@/types/database';

export type MovementKind = 'expense' | 'income';

export type NewTransaction = OmitNew<Transaction, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

export type DraftField = 'amount' | 'category' | 'description' | 'date';

export interface DraftValues {
  amount: string;
  category: string;
  description: string;
  date?: string;
}

/** Required fields still empty, in form order. The date is only required when editing. */
export function missingDraftFields(
  draft: DraftValues,
  options: { requireDate?: boolean } = {}
): DraftField[] {
  const missing: DraftField[] = [];
  if (!draft.amount) missing.push('amount');
  if (!draft.category) missing.push('category');
  if (!draft.description) missing.push('description');
  if (options.requireDate && !draft.date) missing.push('date');
  return missing;
}

/**
 * Category chips to show. A category outside the list (set by voice, or saved earlier) is kept
 * as the first chip so the selection is always visible.
 */
export function categoryOptions(categories: readonly string[], current: string): string[] {
  if (!current || categories.includes(current)) return [...categories];
  return [current, ...categories];
}

/** The row the sheet saves for a new income or expense (same fields the old forms sent). */
export function buildMovementTransaction(input: {
  kind: MovementKind;
  money: MoneyFields;
  category: string;
  description: string;
  date: string;
}): NewTransaction {
  return {
    type: input.kind,
    ...input.money,
    category: input.category,
    description: input.description,
    date: input.date,
    is_recurring: null,
    installments: null,
    current_installment: null,
    paid: null,
    parent_transaction_id: null,
    due_date: null,
    balance_total: null,
    ticket_id: null,
    service_id: null,
  };
}

/** Read-only date of a new movement: "Hoy, 07 dic 2026". */
export function formatTodayLabel(today: Date): string {
  return `Hoy, ${format(today, 'dd MMM yyyy', { locale: es })}`;
}

/** Inverse of moneyInputToFields: the money input that reproduces a saved row. */
export function moneyInputFromTransaction(
  row: Pick<Transaction, 'amount' | 'original_amount' | 'currency' | 'exchange_rate' | 'rate_source'>,
  base: string
): MoneyInputState {
  const currency = row.currency ?? base;
  const original = row.original_amount ?? row.amount;
  const amount = formatRateInput(original);
  if (currency === base) {
    return { amount, currency: null, rate: '', rateSource: 'auto' };
  }
  return {
    amount,
    currency,
    rate: formatRateInput(row.exchange_rate),
    rateSource: row.rate_source === 'manual' ? 'manual' : 'auto',
  };
}

export interface EditDraft {
  kind: MovementKind;
  money: MoneyInputState;
  category: string;
  description: string;
  /** yyyy-MM-dd */
  date: string;
}

/** Edit-mode draft prefilled from the movement being edited. */
export function editDraftFromTransaction(row: Transaction, base: string): EditDraft {
  return {
    kind: row.type === 'income' ? 'income' : 'expense',
    money: moneyInputFromTransaction(row, base),
    category: row.category,
    description: row.description,
    date: row.date.slice(0, 10),
  };
}
