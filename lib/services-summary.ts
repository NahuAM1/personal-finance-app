import { addDays, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import type { ServiceWithStatus } from '@/lib/services';

/** Month totals of the active services, as the Stitch "Total {Mes}" card shows them. */
export interface ServicesMonthSummary {
  totalCount: number;
  paidCount: number;
  /** What was really paid this month: the linked transactions' amounts. */
  paidAmount: number;
  /** Expected amount of the services still pending this month. */
  pendingAmount: number;
  /** paidAmount + pendingAmount, so the card's figures always add up. */
  total: number;
}

/** A pending service due within this many days (today included) reads as due soon. */
export const DUE_SOON_DAYS = 7;

export type ServiceRowTone = 'paid' | 'overdue' | 'due-soon' | 'upcoming' | 'inactive';

const roundCents = (value: number): number => Math.round(value * 100) / 100;

export function summarizeServicesMonth(items: ServiceWithStatus[]): ServicesMonthSummary {
  const active = items.filter((i) => i.service.is_active);
  let paidCount = 0;
  let paidAmount = 0;
  let pendingAmount = 0;

  for (const item of active) {
    if (item.status === 'paid') {
      paidCount += 1;
      paidAmount += item.linkedTransaction?.amount ?? item.service.amount;
    } else {
      pendingAmount += item.service.amount;
    }
  }

  return {
    totalCount: active.length,
    paidCount,
    paidAmount: roundCents(paidAmount),
    pendingAmount: roundCents(pendingAmount),
    total: roundCents(paidAmount + pendingAmount),
  };
}

/** `today` is a yyyy-MM-dd string; due dates compare as strings in that format. */
export function serviceRowTone(item: ServiceWithStatus, today: string): ServiceRowTone {
  if (!item.service.is_active) return 'inactive';
  if (item.status === 'paid') return 'paid';
  if (item.dueDate < today) return 'overdue';
  const dueSoonLimit = format(addDays(parseISO(today), DUE_SOON_DAYS), 'yyyy-MM-dd');
  return item.dueDate <= dueSoonLimit ? 'due-soon' : 'upcoming';
}

const shortDate = (isoDate: string): string => format(parseISO(isoDate), 'dd MMM', { locale: es });

/** Secondary line of a service row: "Vence 12 dic", "Venció 05 dic" or "Pagado · 03 dic". */
export function serviceRowMeta(item: ServiceWithStatus, today: string): string {
  const tone = serviceRowTone(item, today);
  if (tone === 'inactive') return `Inactivo · día ${item.service.due_day}`;
  if (tone === 'paid') {
    const paidOn = item.linkedTransaction?.date ?? item.dueDate;
    return `Pagado · ${shortDate(paidOn)}`;
  }
  if (tone === 'overdue') return `Venció ${shortDate(item.dueDate)}`;
  return `Vence ${shortDate(item.dueDate)}`;
}

/** "Total Diciembre" for the summary card. */
export function servicesMonthLabel(today: Date): string {
  const month = format(today, 'MMMM', { locale: es });
  return `Total ${month.charAt(0).toUpperCase()}${month.slice(1)}`;
}
