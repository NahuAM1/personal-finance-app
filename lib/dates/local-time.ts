// Days and times of the calendar of Argentina, as text: `YYYY-MM-DD` and `HH:MM`. Ported from
// AUREN's src/modules/tracking/local-time.ts, for the one zone of this app: a movement, a payment
// or a rate belongs to the day of Buenos Aires, never to the one of UTC nor of the server.

/** Where the people of this app live, as `claim_app_ai` counts their days. */
export const APP_TIME_ZONE = "America/Argentina/Buenos_Aires";

const DAY_MS = 24 * 60 * 60_000;

export interface LocalDateTime {
  date: string;
  time: string;
  /** In English, as the prompts. */
  weekday: string;
}

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE,
  calendar: "gregory",
  numberingSystem: "latn",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  weekday: "long",
});

export function localDateTimeOf(instant: Date): LocalDateTime {
  const parts = new Map(formatter.formatToParts(instant).map(({ type, value }) => [type, value]));
  const get = (type: Intl.DateTimeFormatPartTypes): string => parts.get(type) ?? "";
  return {
    date: `${get("year").padStart(4, "0")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
    weekday: get("weekday"),
  };
}

/** The day of Argentina at that instant: what "today" means for a person of the app. */
export function localDateOf(instant: Date): string {
  return localDateTimeOf(instant).date;
}

/** What the clock of Argentina shows, as if it were UTC. */
function wallClock(instant: number): number {
  const { date, time } = localDateTimeOf(new Date(instant));
  return Date.parse(`${date}T${time}:00Z`);
}

/**
 * The instant of a local time. One that happens twice, because the clock goes back,
 * is the first; one that the clock skips moves forward as much as the clock.
 */
export function instantOf(date: string, time: string): Date {
  const wall = Date.parse(`${date}T${time}:00Z`);
  // A day away on each side there is the offset of before and after any change.
  const offsets = [wall - DAY_MS, wall + DAY_MS].map((instant) => wallClock(instant) - instant);
  const exact = offsets.map((offset) => wall - offset).filter((instant) => wallClock(instant) === wall);
  return new Date(exact.length > 0 ? Math.min(...exact) : wall - (offsets[0] ?? 0));
}

export function isLocalDate(text: string): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  // February 30 rolls over to March.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(text);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** How many days after `from` is `to`. */
export function daysBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
}

export interface Period {
  /** Both days are included. */
  from: string;
  to: string;
}

/** The first and the last day of the month of a day. */
export function monthOf(date: string): Period {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prefix = date.slice(0, 7);
  return { from: `${prefix}-01`, to: `${prefix}-${String(last).padStart(2, "0")}` };
}

/** The same day `months` months later (earlier when negative); the last one of a shorter month. */
export function addMonths(date: string, months: number): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7)) - 1 + months;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(Number(date.slice(8, 10)), last);
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}
