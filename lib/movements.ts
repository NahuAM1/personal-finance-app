import { addDays, format, isValid, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';
import type { Investment, Transaction } from '@/types/database';

/** Type chips of the Movimientos screen. "expense" also covers credit movements. */
export type MovementTypeFilter = 'all' | 'income' | 'expense';

export interface MovementFilters {
  query: string;
  type: MovementTypeFilter;
  /** Month as yyyy-MM, or null for every month. */
  month: string | null;
}

export interface MovementDayGroup {
  /** Day as yyyy-MM-dd. */
  dateKey: string;
  movements: Transaction[];
  /** Income minus expenses and credit of the day. */
  net: number;
}

const DATE_KEY = 'yyyy-MM-dd';

/** Lowercase, accent-free and trimmed, for search matching. */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export function isIncome(transaction: Pick<Transaction, 'type'>): boolean {
  return transaction.type === 'income';
}

function matchesType(transaction: Transaction, type: MovementTypeFilter): boolean {
  if (type === 'all') return true;
  if (type === 'income') return isIncome(transaction);
  return !isIncome(transaction);
}

function matchesQuery(transaction: Transaction, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  return (
    normalizeText(transaction.description).includes(normalizedQuery) ||
    normalizeText(transaction.category).includes(normalizedQuery)
  );
}

/** Search (description or category), type chip and month filter of the Movimientos screen. */
export function filterMovements(transactions: Transaction[], filters: MovementFilters): Transaction[] {
  const normalizedQuery = normalizeText(filters.query);
  return transactions.filter(
    (transaction) =>
      matchesType(transaction, filters.type) &&
      matchesQuery(transaction, normalizedQuery) &&
      (filters.month === null || transaction.date.slice(0, 7) === filters.month)
  );
}

function createdAtTime(transaction: Transaction): number {
  const time = new Date(transaction.created_at).getTime();
  return Number.isNaN(time) ? 0 : time;
}

/** Day groups, newest day first; inside a day the latest registered movement comes first. */
export function groupMovementsByDay(transactions: Transaction[]): MovementDayGroup[] {
  const byDay = new Map<string, Transaction[]>();
  for (const transaction of transactions) {
    const dateKey = transaction.date.slice(0, 10);
    const day = byDay.get(dateKey);
    if (day) day.push(transaction);
    else byDay.set(dateKey, [transaction]);
  }

  return Array.from(byDay.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dateKey, movements]) => ({
      dateKey,
      movements: [...movements].sort((a, b) => createdAtTime(b) - createdAtTime(a)),
      net: movements.reduce(
        (sum, movement) => sum + (isIncome(movement) ? movement.amount : -movement.amount),
        0
      ),
    }));
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Day group heading: "Hoy · 07 dic", "Ayer · 06 dic", "Sábado · 05 dic" (+ year when not this year). */
export function formatDayLabel(dateKey: string, today: Date = new Date()): string {
  const day = parseISO(dateKey);
  const dayMonth = format(day, 'dd MMM', { locale: es });

  if (dateKey === format(today, DATE_KEY)) return `Hoy · ${dayMonth}`;
  if (dateKey === format(addDays(today, -1), DATE_KEY)) return `Ayer · ${dayMonth}`;

  const weekday = capitalize(format(day, 'EEEE', { locale: es }));
  const year = day.getFullYear() === today.getFullYear() ? '' : ` ${day.getFullYear()}`;
  return `${weekday} · ${dayMonth}${year}`;
}

/** Month chip label: "Diciembre" for this year, "Noviembre 2025" otherwise. */
export function formatMonthLabel(monthKey: string, today: Date = new Date()): string {
  const month = parseISO(`${monthKey}-01`);
  const name = capitalize(format(month, 'LLLL', { locale: es }));
  return month.getFullYear() === today.getFullYear() ? name : `${name} ${month.getFullYear()}`;
}

/** Distinct months (yyyy-MM) that have movements, newest first. */
export function listMovementMonths(transactions: Transaction[]): string[] {
  return Array.from(new Set(transactions.map((transaction) => transaction.date.slice(0, 7)))).sort(
    (a, b) => b.localeCompare(a)
  );
}

/**
 * Time of day ("HH:mm") of a movement. Only `created_at` has a time, so it is shown only when the
 * movement was registered on its own date; otherwise it would be the registration time, not the movement's.
 */
export function getMovementTime(transaction: Transaction): string | null {
  const createdAt = new Date(transaction.created_at);
  if (!isValid(createdAt)) return null;
  if (format(createdAt, DATE_KEY) !== transaction.date.slice(0, 10)) return null;
  return format(createdAt, 'HH:mm');
}

/** Sum of the investments that were active at the movement date (feeds "Balance Líquido"). */
export function activeInvestmentsAt(
  investments: Investment[],
  date: string,
  now: Date = new Date()
): number {
  const transactionDate = new Date(date);
  return investments
    .filter((investment) => {
      const startDate = new Date(investment.start_date);
      const endDate = investment.liquidation_date ? new Date(investment.liquidation_date) : now;
      return startDate <= transactionDate && transactionDate <= endDate && !investment.is_liquidated;
    })
    .reduce((sum, investment) => sum + investment.amount, 0);
}
