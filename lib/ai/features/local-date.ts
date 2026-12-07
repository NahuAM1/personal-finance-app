// Dates as the features read and write them.

/** Where the people of this app live, as `claim_app_ai` counts their days. */
const APP_ZONE = "America/Argentina/Buenos_Aires";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The date of Argentina at that moment, as YYYY-MM-DD. */
export function todayInArgentina(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_ZONE }).format(now);
}

/** Whether it is a date of the calendar, as YYYY-MM-DD. */
export function isCalendarDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [, year = "", month = "", day = ""] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day)
  );
}
