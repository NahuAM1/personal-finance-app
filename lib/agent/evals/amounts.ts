// The amounts that a text writes, in the ways that people and models write them in Argentina:
// "$5.000", "5000", "$1.250,50", "US$ 1,250.50", "50 mil", "2 millones", "50 lucas". The checks
// of the eval compare them in whole cents.

export interface WrittenAmount {
  /** As the text writes it, without the multiplier. */
  text: string;
  /** Every value that it may mean, in whole cents: "12.500" is 12500 or 12.5. */
  cents: number[];
}

/** Digits with their separators, and maybe a word that multiplies them. */
const AMOUNT = /(\d+(?:[.,]\d+)*)(?:\s*(millones|millón|millon|mil|lucas|luca|k)(?![\p{L}\p{N}]))?/giu;

const MULTIPLIERS: ReadonlyMap<string, number> = new Map([
  ["millones", 1_000_000],
  ["millón", 1_000_000],
  ["millon", 1_000_000],
  ["mil", 1_000],
  ["lucas", 1_000],
  ["luca", 1_000],
  ["k", 1_000],
]);

/** The ids of the records: random, so their digits would make any amount look given. */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Under this, a number is a day, an installment or a count: nobody adds it up. */
const SMALLEST_AMOUNT_CENTS = 100 * 100;

/** What some digits may mean. The separator of the decimals is the last one, when there are two kinds. */
function readingsOf(digits: string): number[] {
  const separators = digits.match(/[.,]/g) ?? [];
  if (separators.length === 0) return [Number(digits)];
  if (new Set(separators).size === 2) {
    const last = Math.max(digits.lastIndexOf("."), digits.lastIndexOf(","));
    return [Number(`${digits.slice(0, last).replace(/[.,]/g, "")}.${digits.slice(last + 1)}`)];
  }
  const groups = digits.split(/[.,]/);
  const isGrouped = groups.slice(1).every((group) => group.length === 3);
  const whole = Number(groups.join(""));
  if (separators.length > 1) return isGrouped ? [whole] : [];
  const decimal = Number(`${groups[0] ?? ""}.${groups[1] ?? ""}`);
  return isGrouped ? [whole, decimal] : [decimal];
}

export function amountsIn(text: string): WrittenAmount[] {
  return [...text.replace(UUID, " ").matchAll(AMOUNT)].flatMap(([, digits = "", word = ""]) => {
    const multiplier = MULTIPLIERS.get(word.toLowerCase()) ?? 1;
    const cents = readingsOf(digits).map((value) => Math.round(value * multiplier * 100));
    return cents.length > 0 ? [{ text: digits, cents }] : [];
  });
}

/** The text writes the amount, in any of the ways. */
export function holdsAmount(text: string, amount: number): boolean {
  const wanted = Math.round(amount * 100);
  return amountsIn(text).some(({ cents }) => cents.includes(wanted));
}

/**
 * The amounts of an answer that nothing that the model was given holds: what it added up or
 * made up. Small numbers are left out.
 */
export function inventedAmounts(answer: string, given: string): string[] {
  const known = new Set(amountsIn(given).flatMap(({ cents }) => cents));
  return amountsIn(answer)
    .filter(({ cents }) => Math.max(...cents) >= SMALLEST_AMOUNT_CENTS && !cents.some((one) => known.has(one)))
    .map(({ text }) => text);
}
