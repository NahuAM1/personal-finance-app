import type { MoneyFields } from '@/lib/currency/money';
import type { Transaction } from '@/types/database';

/**
 * Editing a movement from Movimientos.
 *
 * Any income or expense can be edited. When another table points at the movement (a service payment,
 * a loan payment, an investment, a trip expense, a scanned ticket, a card installment), its amount,
 * date and type belong to that module: only the category and the description can change here.
 * Every edit is followed by a recomputation of the running balance of the later movements.
 */

export type MovementLink =
  | 'service'
  | 'credit-installment'
  | 'investment'
  | 'loan'
  | 'loan-payment'
  | 'trip-expense'
  | 'ticket'
  | 'parent';

export interface MovementEditLock {
  /** Why the amount, date and type cannot change, and where to change them. */
  reason: string;
}

export interface MovementChanges {
  type: 'income' | 'expense';
  category: string;
  description: string;
  /** yyyy-MM-dd */
  date: string;
  money: MoneyFields;
}

export type MovementUpdate = Partial<
  Pick<
    Transaction,
    | 'type'
    | 'category'
    | 'description'
    | 'date'
    | 'amount'
    | 'original_amount'
    | 'currency'
    | 'exchange_rate'
    | 'rate_source'
    | 'base_currency'
  >
>;

export function canEditMovement(movement: Pick<Transaction, 'type'>): boolean {
  return movement.type === 'income' || movement.type === 'expense';
}

const LINK_LABELS: Record<MovementLink, { what: string; where: string }> = {
  service: { what: 'un pago de servicio', where: 'Servicios' },
  'credit-installment': { what: 'un pago de cuota', where: 'Cuotas' },
  investment: { what: 'un movimiento de inversión', where: 'Inversiones' },
  loan: { what: 'un préstamo', where: 'Cuotas' },
  'loan-payment': { what: 'un pago de préstamo', where: 'Cuotas' },
  'trip-expense': { what: 'un gasto de viaje', where: 'Viajes' },
  ticket: { what: 'un ticket escaneado', where: 'SmartPocket' },
  parent: { what: 'parte de una compra en cuotas', where: 'Cuotas' },
};

export function lockForLinks(links: readonly MovementLink[]): MovementEditLock | null {
  const first = links[0];
  if (!first) return null;
  const { what, where } = LINK_LABELS[first];
  return { reason: `Este movimiento es ${what}: el monto, la fecha y el tipo se cambian desde ${where}.` };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The row update to save. Throws a Spanish message for invalid input. */
export function buildMovementUpdate(changes: MovementChanges, lock: MovementEditLock | null): MovementUpdate {
  const description = changes.description.trim();
  if (!description) throw new Error('Ingresá una descripción.');
  if (!changes.category) throw new Error('Elegí una categoría.');

  if (lock) return { category: changes.category, description };

  if (!ISO_DATE.test(changes.date) || Number.isNaN(Date.parse(changes.date))) {
    throw new Error('Ingresá una fecha válida.');
  }

  return {
    type: changes.type,
    category: changes.category,
    description,
    date: changes.date,
    ...changes.money,
  };
}
