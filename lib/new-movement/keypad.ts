/**
 * On-screen keypad of the "Nuevo movimiento" sheet (mobile only).
 *
 * The amount is stored the way the rest of the app parses it: digits with an optional `.`
 * decimal point ("18450.5"). The keypad shows a comma, the display formats it the es-AR way.
 */

export type KeypadDigit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type KeypadKey = KeypadDigit | ',' | 'backspace';

/** Integer digits the keypad accepts (999.999.999.999 still fits the display at 360px). */
export const MAX_INTEGER_DIGITS = 12;
const MAX_DECIMALS = 2;

/** Returns the stored amount after pressing a keypad key. */
export function applyKeypadKey(value: string, key: KeypadKey): string {
  const current = value.replace(',', '.');

  if (key === 'backspace') return current.slice(0, -1);

  const dotIndex = current.indexOf('.');
  const hasDecimal = dotIndex !== -1;

  if (key === ',') {
    if (hasDecimal) return current;
    return current === '' ? '0.' : `${current}.`;
  }

  if (hasDecimal) {
    const decimals = current.length - dotIndex - 1;
    return decimals >= MAX_DECIMALS ? current : `${current}${key}`;
  }

  if (current === '0') return key;
  if (current.length >= MAX_INTEGER_DIGITS) return current;
  return `${current}${key}`;
}

/** Formats a stored amount for the big display: "18450.5" -> "18.450,5". */
export function formatAmountDisplay(value: string): string {
  if (value === '') return '';
  const normalized = value.replace(',', '.');
  const dotIndex = normalized.indexOf('.');
  const integerPart = dotIndex === -1 ? normalized : normalized.slice(0, dotIndex);
  const grouped = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return dotIndex === -1 ? grouped : `${grouped},${normalized.slice(dotIndex + 1)}`;
}
