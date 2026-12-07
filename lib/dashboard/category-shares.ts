import type { BudgetSlice } from '@/lib/chart-transforms';

export interface CategoryShare {
  name: string;
  value: number;
  /** Whole percent; the shares of one list add up to 100. */
  percent: number;
}

export interface DonutSegment {
  length: number;
  offset: number;
}

const OTHERS_LABEL: string = 'Otras';
const DEFAULT_MAX_SLICES: number = 5;

// Largest remainder: floor every percent, then hand the missing points to the largest fractions.
function wholePercents(values: readonly number[]): number[] {
  const total: number = values.reduce((sum: number, value: number) => sum + value, 0);
  const exact: number[] = values.map((value: number) => (value / total) * 100);
  const floors: number[] = exact.map((percent: number) => Math.floor(percent));
  const missing: number = 100 - floors.reduce((sum: number, percent: number) => sum + percent, 0);
  const byFraction: number[] = exact
    .map((percent: number, index: number) => ({ index, fraction: percent - floors[index] }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index)
    .map((entry) => entry.index);
  byFraction.slice(0, missing).forEach((index: number) => {
    floors[index] += 1;
  });
  return floors;
}

/** Category shares for the donut legend, largest first; past `maxSlices` the rest merge into "Otras". */
export function toCategoryShares(slices: readonly BudgetSlice[], maxSlices: number = DEFAULT_MAX_SLICES): CategoryShare[] {
  const sorted: BudgetSlice[] = slices
    .filter((slice: BudgetSlice) => slice.value > 0)
    .sort((a: BudgetSlice, b: BudgetSlice) => b.value - a.value || a.name.localeCompare(b.name));
  if (sorted.length === 0) return [];

  const visible: BudgetSlice[] =
    sorted.length > maxSlices
      ? [
          ...sorted.slice(0, maxSlices - 1),
          {
            name: OTHERS_LABEL,
            value: sorted.slice(maxSlices - 1).reduce((sum: number, slice: BudgetSlice) => sum + slice.value, 0),
          },
        ]
      : sorted;

  const percents: number[] = wholePercents(visible.map((slice: BudgetSlice) => slice.value));
  return visible.map((slice: BudgetSlice, index: number) => ({ name: slice.name, value: slice.value, percent: percents[index] }));
}

/** Arcs of an SVG donut drawn with stroke-dasharray: each arc starts where the previous ones end. */
export function donutSegments(shares: readonly { value: number }[], circumference: number): DonutSegment[] {
  const total: number = shares.reduce((sum: number, share: { value: number }) => sum + Math.max(0, share.value), 0);
  if (total <= 0) return [];
  let drawn: number = 0;
  return shares.map((share: { value: number }) => {
    const length: number = (Math.max(0, share.value) / total) * circumference;
    const segment: DonutSegment = { length, offset: drawn === 0 ? 0 : -drawn };
    drawn += length;
    return segment;
  });
}
