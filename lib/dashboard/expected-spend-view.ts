import type { ExpectedMonthSpend, SpendBucket } from '@/lib/expected-spend';

// Chips of the "Gasto esperado" card: the whole month or one source.
export type ExpectedSpendFilter = 'all' | 'cards' | 'services' | 'loans';

export function selectSpendBucket(spend: ExpectedMonthSpend, filter: ExpectedSpendFilter): SpendBucket {
  if (filter === 'all') {
    return { total: spend.total, pending: spend.pending, overdue: spend.overdue };
  }
  return spend[filter];
}

/** Whole percent already paid, rounded down so it only shows 100 once nothing is pending. */
export function paidPercent(bucket: SpendBucket): number {
  if (bucket.total <= 0) return 0;
  if (bucket.pending <= 0) return 100;
  const paid: number = bucket.total - bucket.pending;
  return Math.max(0, Math.min(99, Math.floor((paid / bucket.total) * 100)));
}
