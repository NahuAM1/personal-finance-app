import { describe, expect, it } from 'vitest';
import { donutSegments, toCategoryShares } from '@/lib/dashboard/category-shares';

describe('toCategoryShares', () => {
  it('sorts categories by amount and gives whole percents that add up to 100', () => {
    const shares = toCategoryShares([
      { name: 'Transporte', value: 220 },
      { name: 'Supermercado', value: 340 },
      { name: 'Salidas', value: 180 },
      { name: 'Servicios', value: 260 },
    ]);
    expect(shares).toEqual([
      { name: 'Supermercado', value: 340, percent: 34 },
      { name: 'Servicios', value: 260, percent: 26 },
      { name: 'Transporte', value: 220, percent: 22 },
      { name: 'Salidas', value: 180, percent: 18 },
    ]);
  });

  it('hands the rounding remainder to the largest fractions so the total stays 100', () => {
    const shares = toCategoryShares([
      { name: 'B', value: 1 },
      { name: 'A', value: 1 },
      { name: 'C', value: 1 },
    ]);
    expect(shares.map((share) => share.name)).toEqual(['A', 'B', 'C']);
    expect(shares.map((share) => share.percent)).toEqual([34, 33, 33]);
  });

  it('merges the categories past the limit into "Otras"', () => {
    const shares = toCategoryShares(
      [
        { name: 'A', value: 50 },
        { name: 'B', value: 20 },
        { name: 'C', value: 15 },
        { name: 'D', value: 10 },
        { name: 'E', value: 5 },
      ],
      3,
    );
    expect(shares).toEqual([
      { name: 'A', value: 50, percent: 50 },
      { name: 'B', value: 20, percent: 20 },
      { name: 'Otras', value: 30, percent: 30 },
    ]);
  });

  it('ignores categories without a positive amount', () => {
    expect(toCategoryShares([{ name: 'A', value: 0 }, { name: 'B', value: -5 }])).toEqual([]);
    expect(toCategoryShares([])).toEqual([]);
  });
});

describe('donutSegments', () => {
  it('splits the circumference proportionally and offsets each arc after the previous ones', () => {
    const segments = donutSegments([{ value: 50 }, { value: 30 }, { value: 20 }], 200);
    expect(segments).toEqual([
      { length: 100, offset: 0 },
      { length: 60, offset: -100 },
      { length: 40, offset: -160 },
    ]);
  });

  it('returns no arcs when there is nothing to draw', () => {
    expect(donutSegments([{ value: 0 }], 200)).toEqual([]);
  });
});
