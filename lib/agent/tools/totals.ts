import { MOVEMENT_TYPES } from "./finance-ports";
import type { MovementType, PeriodTotals } from "./finance-ports";

// What the movements of a period add up to, in whole cents, so that no float error reaches
// what the person reads. The memory adds up its rows here; the database adds up its own
// (public.month_totals), and they are ordered here the same way. The model never adds up.

/** What the database added up, in whole cents: in the base currency, or as paid by currency. */
export interface TotalsInCents {
  count: number;
  byType: { type: MovementType; cents: number }[];
  byCurrency: { type: MovementType; currency: string; cents: number }[];
  byCategory: { type: MovementType; category: string; cents: number }[];
  byMonth: { type: MovementType; month: string; cents: number }[];
}

export interface TotalsRow {
  type: MovementType;
  /** In the base currency. */
  amount: number;
  originalAmount: number;
  currency: string;
  category: string;
  date: string;
}

const cents = (amount: number): number => Math.round(amount * 100);
const fromCents = (total: number): number => total / 100;

function add(totals: Map<string, number>, key: string, amount: number): void {
  totals.set(key, (totals.get(key) ?? 0) + cents(amount));
}

const typeOrder = (type: MovementType): number => MOVEMENT_TYPES.indexOf(type);

/** The same in every process, whatever its language. */
function byText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function isMovementType(value: string): value is MovementType {
  return MOVEMENT_TYPES.some((type) => type === value);
}

function split(key: string): [MovementType, string] {
  const [type = "", rest = ""] = key.split("\u0000");
  return [isMovementType(type) ? type : "expense", rest];
}

export function totalsOf(rows: readonly TotalsRow[], from: string, to: string): PeriodTotals {
  const types = new Map<string, number>();
  const currencies = new Map<string, number>();
  const categories = new Map<string, number>();
  const months = new Map<string, number>();
  for (const row of rows) {
    add(types, row.type, row.amount);
    add(currencies, `${row.type}\u0000${row.currency}`, row.originalAmount);
    add(categories, `${row.type}\u0000${row.category}`, row.amount);
    add(months, `${row.type}\u0000${row.date.slice(0, 7)}`, row.amount);
  }
  return ordered({ count: rows.length, types, currencies, categories, months }, from, to);
}

/** The totals that the database added up, in the order of the app. */
export function totalsOfCents(sums: TotalsInCents, from: string, to: string): PeriodTotals {
  const keyed = <T>(rows: readonly T[], key: (row: T) => string, cents: (row: T) => number): Map<string, number> =>
    new Map(rows.map((row) => [key(row), cents(row)]));
  return ordered(
    {
      count: sums.count,
      types: keyed(sums.byType, ({ type }) => type, ({ cents }) => cents),
      currencies: keyed(sums.byCurrency, ({ type, currency }) => `${type}\u0000${currency}`, ({ cents }) => cents),
      categories: keyed(sums.byCategory, ({ type, category }) => `${type}\u0000${category}`, ({ cents }) => cents),
      months: keyed(sums.byMonth, ({ type, month }) => `${type}\u0000${month}`, ({ cents }) => cents),
    },
    from,
    to,
  );
}

/** In whole cents, by key. */
interface Sums {
  count: number;
  types: Map<string, number>;
  currencies: Map<string, number>;
  categories: Map<string, number>;
  months: Map<string, number>;
}

function ordered({ count, types, currencies, categories, months }: Sums, from: string, to: string): PeriodTotals {
  const byType = MOVEMENT_TYPES.flatMap((type) => {
    const total = types.get(type);
    return total === undefined ? [] : [{ type, total: fromCents(total) }];
  });
  const byCurrency = [...currencies]
    .map(([key, total]) => {
      const [type, currency] = split(key);
      return { type, currency, total: fromCents(total) };
    })
    .sort((a, b) => typeOrder(a.type) - typeOrder(b.type) || byText(a.currency, b.currency));
  const byCategory = [...categories]
    .map(([key, total]) => {
      const [type, category] = split(key);
      return { type, category, total: fromCents(total) };
    })
    .sort(
      (a, b) =>
        typeOrder(a.type) - typeOrder(b.type) || b.total - a.total || byText(a.category, b.category),
    );
  const byMonth = [...months]
    .map(([key, total]) => {
      const [type, month] = split(key);
      return { month, type, total: fromCents(total) };
    })
    .sort((a, b) => byText(a.month, b.month) || typeOrder(a.type) - typeOrder(b.type));

  return { from, to, count, byType, byCurrency, byCategory, byMonth };
}
