export interface NumericInputOptions {
  /** Allow one decimal separator. Defaults to true. */
  decimals?: boolean;
  /** Keep a leading minus sign. Defaults to false. */
  allowNegative?: boolean;
}

const SEPARATORS = /[.,]/;

/**
 * Normalizes what the user typed or pasted into a numeric field so the app always
 * receives digits with an optional `.` decimal point.
 *
 * Mobile keyboards in Spanish offer `,` as the decimal key, while the app parses `.`;
 * both are accepted and stored as `.`. Any other character is dropped.
 */
export function normalizeNumericInput(raw: string, options: NumericInputOptions = {}): string {
  const { decimals = true, allowNegative = false } = options;
  const negative = allowNegative && raw.trimStart().startsWith('-');
  let cleaned = raw.replace(/[^\d.,]/g, '');

  // A trailing separator after the other kind ("108.8,") is a key just typed, not a
  // pasted thousands format: ignore it so the existing decimal stays in place.
  if (cleaned.includes('.') && cleaned.includes(',') && SEPARATORS.test(cleaned.slice(-1))) {
    cleaned = cleaned.slice(0, -1);
  }

  let result: string;
  if (!decimals) {
    result = cleaned.replace(/[.,]/g, '');
  } else {
    const hasDot = cleaned.includes('.');
    const hasComma = cleaned.includes(',');

    if (hasDot && hasComma) {
      // Pasted formatted amount ("1.254,50" or "1,254.50"): the last separator is the decimal one.
      const decimalIndex = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf(','));
      const integerPart = cleaned.slice(0, decimalIndex).replace(/[.,]/g, '');
      const fractionPart = cleaned.slice(decimalIndex + 1).replace(/[.,]/g, '');
      result = `${integerPart}.${fractionPart}`;
    } else {
      // Typing: the first separator wins, any later one is ignored.
      const firstIndex = cleaned.search(SEPARATORS);
      result =
        firstIndex === -1
          ? cleaned
          : `${cleaned.slice(0, firstIndex)}.${cleaned.slice(firstIndex + 1).replace(/[.,]/g, '')}`;
    }

    if (result.startsWith('.')) result = `0${result}`;
  }

  return negative ? `-${result}` : result;
}
