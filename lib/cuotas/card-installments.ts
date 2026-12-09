import { format, subMonths } from 'date-fns';
import { es } from 'date-fns/locale/es';
import type { Card, CreditInstallment, CreditPurchase } from '@/types/database';
import { formatCardLabel } from '@/lib/cards';
import { getPeriodKey } from '@/lib/services';

const NO_CARD_NAME = 'Sin tarjeta';

/**
 * How an unpaid installment relates to the billed month: installments due the month before are
 * paid now (same rule as Gasto esperado), earlier ones are overdue, later ones are upcoming.
 */
export type InstallmentDueState = 'overdue' | 'due' | 'upcoming';

export interface CuotasMonth {
  /** Month the user is paying ("yyyy-MM" of the reference date). */
  periodKey: string;
  /** Due month of the installments paid this month ("yyyy-MM", one month earlier). */
  billedPeriodKey: string;
  /** Capitalized Spanish month name of `periodKey` ("Diciembre"). */
  monthName: string;
}

export interface CardInstallmentsInput {
  purchases: readonly CreditPurchase[];
  installments: readonly CreditInstallment[];
  cards: readonly Card[];
}

/** One row of "Cuotas del mes". Amounts are in the base currency, `originalAmount` in `currency`. */
export interface MonthInstallmentRow {
  installmentId: string;
  purchaseId: string;
  description: string;
  /** Known card of the purchase; null when it has none or the card no longer exists. */
  cardId: string | null;
  cardName: string | null;
  installmentNumber: number;
  installmentsCount: number;
  amount: number;
  originalAmount: number;
  currency: string;
  dueDate: string;
  paid: boolean;
  overdue: boolean;
  /** Paid installments of the purchase. */
  paidCount: number;
  /** Paid installments over the purchase installments, 0 to 100. */
  progress: number;
}

/** Per-card summary tile of the Tarjetas panel. `cardId` null groups purchases without a card. */
export interface CardTile {
  cardId: string | null;
  name: string;
  /** Full card label (name, network and last digits) for screen readers and tooltips. */
  label: string;
  /** Installments of the month for this card, paid or not. */
  monthTotal: number;
  /** Earliest unpaid due date of the card, any month. Cards have no due day of their own. */
  nextDueDate: string | null;
  dueState: InstallmentDueState | null;
}

export function cuotasMonth(ref: Date): CuotasMonth {
  const monthName: string = format(ref, 'MMMM', { locale: es });
  return {
    periodKey: getPeriodKey(ref),
    billedPeriodKey: getPeriodKey(subMonths(ref, 1)),
    monthName: monthName.charAt(0).toUpperCase() + monthName.slice(1),
  };
}

export function dueStateOf(dueDate: string, billedPeriodKey: string): InstallmentDueState {
  const dueMonth: string = dueDate.slice(0, 7);
  if (dueMonth < billedPeriodKey) return 'overdue';
  if (dueMonth === billedPeriodKey) return 'due';
  return 'upcoming';
}

// Same selection as the cards bucket of computeExpectedMonthSpend: everything due in the billed
// month, plus what is still unpaid from earlier months.
function isInMonth(installment: CreditInstallment, billedPeriodKey: string): boolean {
  const state: InstallmentDueState = dueStateOf(installment.due_date, billedPeriodKey);
  return state === 'due' || (state === 'overdue' && !installment.paid);
}

function knownCard(purchase: CreditPurchase, cards: readonly Card[]): Card | null {
  if (purchase.card_id === null) return null;
  return cards.find((card: Card) => card.id === purchase.card_id) ?? null;
}

function compareRows(a: MonthInstallmentRow, b: MonthInstallmentRow): number {
  if (a.paid !== b.paid) return a.paid ? 1 : -1;
  if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  return a.description.localeCompare(b.description);
}

export function buildMonthInstallments(input: CardInstallmentsInput, ref: Date = new Date()): MonthInstallmentRow[] {
  const { billedPeriodKey } = cuotasMonth(ref);
  const purchasesById: ReadonlyMap<string, CreditPurchase> = new Map(
    input.purchases.map((purchase: CreditPurchase) => [purchase.id, purchase])
  );
  const paidCountByPurchase: Map<string, number> = new Map();
  for (const installment of input.installments) {
    if (!installment.paid) continue;
    const current: number = paidCountByPurchase.get(installment.credit_purchase_id) ?? 0;
    paidCountByPurchase.set(installment.credit_purchase_id, current + 1);
  }

  const rows: MonthInstallmentRow[] = [];
  for (const installment of input.installments) {
    if (!isInMonth(installment, billedPeriodKey)) continue;
    const purchase: CreditPurchase | undefined = purchasesById.get(installment.credit_purchase_id);
    if (!purchase) continue;
    const card: Card | null = knownCard(purchase, input.cards);
    const paidCount: number = paidCountByPurchase.get(purchase.id) ?? 0;
    rows.push({
      installmentId: installment.id,
      purchaseId: purchase.id,
      description: purchase.description,
      cardId: card?.id ?? null,
      cardName: card?.name ?? null,
      installmentNumber: installment.installment_number,
      installmentsCount: purchase.installments,
      amount: installment.amount,
      originalAmount: installment.original_amount,
      currency: installment.currency,
      dueDate: installment.due_date,
      paid: installment.paid,
      overdue: !installment.paid && dueStateOf(installment.due_date, billedPeriodKey) === 'overdue',
      paidCount,
      progress: purchase.installments > 0 ? (paidCount / purchase.installments) * 100 : 0,
    });
  }
  return rows.sort(compareRows);
}

interface TileAccumulator {
  card: Card | null;
  monthTotal: number;
  hasMonthRows: boolean;
  nextDueDate: string | null;
}

function compareTiles(a: CardTile, b: CardTile): number {
  if ((a.cardId === null) !== (b.cardId === null)) return a.cardId === null ? 1 : -1;
  if (a.nextDueDate !== b.nextDueDate) {
    if (a.nextDueDate === null) return 1;
    if (b.nextDueDate === null) return -1;
    return a.nextDueDate < b.nextDueDate ? -1 : 1;
  }
  return a.name.localeCompare(b.name);
}

export function buildCardTiles(input: CardInstallmentsInput, ref: Date = new Date()): CardTile[] {
  const { billedPeriodKey } = cuotasMonth(ref);
  const purchasesById: ReadonlyMap<string, CreditPurchase> = new Map(
    input.purchases.map((purchase: CreditPurchase) => [purchase.id, purchase])
  );
  const groups: Map<string, TileAccumulator> = new Map();
  const noCardKey = '';

  for (const installment of input.installments) {
    const purchase: CreditPurchase | undefined = purchasesById.get(installment.credit_purchase_id);
    if (!purchase) continue;
    const card: Card | null = knownCard(purchase, input.cards);
    const key: string = card?.id ?? noCardKey;
    const group: TileAccumulator = groups.get(key) ?? { card, monthTotal: 0, hasMonthRows: false, nextDueDate: null };

    if (isInMonth(installment, billedPeriodKey)) {
      group.monthTotal += installment.amount;
      group.hasMonthRows = true;
    }
    if (!installment.paid && (group.nextDueDate === null || installment.due_date < group.nextDueDate)) {
      group.nextDueDate = installment.due_date;
    }
    groups.set(key, group);
  }

  return Array.from(groups.values())
    .filter((group: TileAccumulator) => group.hasMonthRows || group.nextDueDate !== null)
    .map(
      (group: TileAccumulator): CardTile => ({
        cardId: group.card?.id ?? null,
        name: group.card?.name ?? NO_CARD_NAME,
        label: group.card ? formatCardLabel(group.card) : NO_CARD_NAME,
        monthTotal: group.monthTotal,
        nextDueDate: group.nextDueDate,
        dueState: group.nextDueDate === null ? null : dueStateOf(group.nextDueDate, billedPeriodKey),
      })
    )
    .sort(compareTiles);
}
