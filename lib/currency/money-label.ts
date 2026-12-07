// Formatted amounts ("ARS 1.234,50") join the currency code and the number with a no-break space,
// so a narrow card can only wrap them by splitting the digits. A normal space lets the line break
// after the code instead; the number itself only breaks when it no longer fits on a line alone.
const NO_BREAK_SPACES = /[  ]/g;

/** The formatted amount with a normal space after the currency code, for text that may wrap. */
export function wrapAfterCurrencyCode(formatted: string): string {
  return formatted.replace(NO_BREAK_SPACES, ' ');
}
