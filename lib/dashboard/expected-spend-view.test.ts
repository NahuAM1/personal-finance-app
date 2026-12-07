import { describe, expect, it } from 'vitest';
import { paidPercent, selectSpendBucket } from '@/lib/dashboard/expected-spend-view';
import type { ExpectedMonthSpend } from '@/lib/expected-spend';

const SPEND: ExpectedMonthSpend = {
  cards: { total: 900, pending: 300, overdue: 100 },
  services: { total: 200, pending: 200, overdue: 0 },
  loans: { total: 0, pending: 0, overdue: 0 },
  total: 1100,
  pending: 500,
  overdue: 100,
};

describe('selectSpendBucket', () => {
  it('returns the month totals for "all"', () => {
    expect(selectSpendBucket(SPEND, 'all')).toEqual({ total: 1100, pending: 500, overdue: 100 });
  });

  it('returns the bucket of the chosen source', () => {
    expect(selectSpendBucket(SPEND, 'cards')).toEqual(SPEND.cards);
    expect(selectSpendBucket(SPEND, 'services')).toEqual(SPEND.services);
    expect(selectSpendBucket(SPEND, 'loans')).toEqual(SPEND.loans);
  });
});

describe('paidPercent', () => {
  it('is 0 when nothing is expected', () => {
    expect(paidPercent({ total: 0, pending: 0, overdue: 0 })).toBe(0);
  });

  it('is 100 when everything is paid', () => {
    expect(paidPercent({ total: 500, pending: 0, overdue: 0 })).toBe(100);
  });

  it('rounds down the paid share', () => {
    expect(paidPercent({ total: 3, pending: 1, overdue: 0 })).toBe(66);
    expect(paidPercent({ total: 900, pending: 300, overdue: 0 })).toBe(66);
  });

  it('never reaches 100 while something is still pending', () => {
    expect(paidPercent({ total: 1000, pending: 1, overdue: 0 })).toBe(99);
  });

  it('is 0 when nothing was paid yet', () => {
    expect(paidPercent({ total: 200, pending: 200, overdue: 0 })).toBe(0);
  });
});
