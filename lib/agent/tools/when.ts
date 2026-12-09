import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { ToolError } from "@/lib/ai/agent-tool";
import { addDays, daysBetween, isLocalDate, localDateTimeOf } from "@/lib/dates/local-time";

// The days that the model names, as AUREN's src/modules/tracking/when.ts reads them: words of
// the person's calendar, never of UTC.

export const dateSchema = z
  .string()
  .max(10)
  .describe('"today", "yesterday" or YYYY-MM-DD, in Argentina. Default: today.');

/** How far a day may be from today, each way. */
export interface DayRange {
  daysBack: number;
  daysAhead: number;
}

/** What already happened: not in the future, and at most about a year back. */
export const PAST_DAYS: DayRange = { daysBack: 366, daysAhead: 0 };

export function todayOf(now: Date): string {
  return localDateTimeOf(now).date;
}

/** The day that a word or a date names, within the range. */
export function resolveDay(
  text: string | null,
  now: Date,
  { daysBack, daysAhead }: DayRange,
): Result<string, ToolError> {
  const today = todayOf(now);
  const word = text?.trim().toLowerCase() ?? "today";
  const day = word === "today" ? today : word === "yesterday" ? addDays(today, -1) : word;
  if (!isLocalDate(day)) {
    return err({ code: "invalid_input", message: 'Fecha: "today", "yesterday" o una fecha real YYYY-MM-DD.' });
  }
  const back = daysBetween(day, today);
  if (back < -daysAhead) {
    return err({ code: "future", message: `${day} todavía no llegó: hoy es ${today}.` });
  }
  if (back > daysBack) {
    return err({ code: "too_old", message: `${day} es de hace más de ${daysBack} días: preguntá la fecha.` });
  }
  return ok(day);
}

export const periodShape = {
  from: z.string().max(10).describe("First day, YYYY-MM-DD, included."),
  to: z.string().max(10).describe("Last day, YYYY-MM-DD, included."),
};

/** Longest period that one question reads. */
const MAX_PERIOD_DAYS = 3 * 366;

/** A period of real days, in order, not too long. */
export function resolvePeriod(from: string, to: string): Result<{ from: string; to: string }, ToolError> {
  if (!isLocalDate(from) || !isLocalDate(to)) {
    return err({ code: "invalid_input", message: "Las fechas van como YYYY-MM-DD." });
  }
  if (daysBetween(from, to) < 0) {
    return err({ code: "invalid_input", message: "La fecha de inicio es posterior a la de fin." });
  }
  if (daysBetween(from, to) > MAX_PERIOD_DAYS) {
    return err({ code: "limit_reached", message: "Pedí como mucho tres años por vez." });
  }
  return ok({ from, to });
}
