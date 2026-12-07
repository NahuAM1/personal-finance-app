// Short Spanish dates for the Inicio screen: "5 dic", "Hoy", "Vence 10 dic".

const SHORT_MONTHS: readonly string[] = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// Days from today, inclusive, during which a due date is flagged as close.
const SOON_DAYS: number = 3;

export type DueTone = 'overdue' | 'soon' | 'normal';

export interface DueDescription {
  text: string;
  tone: DueTone;
}

interface CalendarDate {
  year: number;
  month0: number;
  day: number;
}

// Reads only the calendar part of "yyyy-MM-dd" or an ISO timestamp, so no timezone shifts the day.
function parseCalendarDate(value: string): CalendarDate {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return { year, month0: month - 1, day };
}

function toDateKey(date: Date): string {
  const month: string = String(date.getMonth() + 1).padStart(2, '0');
  const day: string = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** "5 dic" for the reference year, "31 ene 2025" for any other year. */
export function formatShortDate(value: string, ref: Date = new Date()): string {
  const { year, month0, day } = parseCalendarDate(value);
  const base: string = `${day} ${SHORT_MONTHS[month0]}`;
  return year === ref.getFullYear() ? base : `${base} ${year}`;
}

/** "Hoy", "Ayer" or the short date. */
export function formatRelativeDay(value: string, ref: Date = new Date()): string {
  const key: string = value.slice(0, 10);
  if (key === toDateKey(ref)) return 'Hoy';
  if (key === toDateKey(addDays(ref, -1))) return 'Ayer';
  return formatShortDate(value, ref);
}

/** Due caption of a payment: overdue before today, "soon" from today through the next three days. */
export function describeDue(dueDate: string, ref: Date = new Date()): DueDescription {
  const key: string = dueDate.slice(0, 10);
  const today: string = toDateKey(ref);
  if (key < today) return { text: `Venció ${formatShortDate(key, ref)}`, tone: 'overdue' };
  if (key === today) return { text: 'Vence hoy', tone: 'soon' };
  const tone: DueTone = key <= toDateKey(addDays(ref, SOON_DAYS)) ? 'soon' : 'normal';
  return { text: `Vence ${formatShortDate(key, ref)}`, tone };
}

/** "Dic" for a month of the reference year, "Ene 2025" for another year. */
export function periodShortLabel(month0: number, year: number, ref: Date = new Date()): string {
  const month: string = SHORT_MONTHS[month0];
  const label: string = month.charAt(0).toUpperCase() + month.slice(1);
  return year === ref.getFullYear() ? label : `${label} ${year}`;
}

/** True when the calendar date is before the reference day. */
export function isBeforeDay(value: string, ref: Date = new Date()): boolean {
  return value.slice(0, 10) < toDateKey(ref);
}
