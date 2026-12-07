import { describe, expect, it } from 'vitest';
import type { ExpensePlan } from '@/types/database';
import {
  getGoalProgress,
  getProgressRing,
  getSuggestedMonthlySaving,
  summarizeGoals,
} from '@/lib/investments/savings-goals';

function makePlan(overrides: Partial<ExpensePlan> = {}): ExpensePlan {
  return {
    id: 'plan-1',
    user_id: 'user-1',
    name: 'Emergencia',
    target_amount: 1000,
    current_amount: 0,
    deadline: '2027-06-01',
    category: 'Otros',
    deleted_at: null,
    currency: 'ARS',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('getGoalProgress', () => {
  it('returns the saved share of the target as a percentage', () => {
    expect(getGoalProgress(720, 1000)).toBe(72);
  });

  it('caps the progress at 100%', () => {
    expect(getGoalProgress(1500, 1000)).toBe(100);
  });

  it('returns 0 without a positive target or with a negative balance', () => {
    expect(getGoalProgress(100, 0)).toBe(0);
    expect(getGoalProgress(-5, 100)).toBe(0);
  });
});

describe('getProgressRing', () => {
  it('fills the circumference proportionally to the progress', () => {
    const ring = getProgressRing(72, 18);

    expect(ring.circumference).toBeCloseTo(2 * Math.PI * 18);
    expect(ring.filled).toBeCloseTo(2 * Math.PI * 18 * 0.72);
  });

  it('clamps the fill between empty and full', () => {
    expect(getProgressRing(-10, 18).filled).toBe(0);
    expect(getProgressRing(140, 18).filled).toBeCloseTo(2 * Math.PI * 18);
  });
});

describe('summarizeGoals', () => {
  it('totals every plan in the base currency and skips plans without a rate', () => {
    const rates: Record<string, number> = { ARS: 1, USD: 1000 };
    const summary = summarizeGoals(
      [
        makePlan({ id: 'ars', current_amount: 1000, target_amount: 2000 }),
        makePlan({ id: 'usd', currency: 'USD', current_amount: 10, target_amount: 20 }),
        makePlan({ id: 'eur', currency: 'EUR', current_amount: 5, target_amount: 50 }),
      ],
      (currency) => rates[currency] ?? null
    );

    expect(summary).toEqual({ totalSaved: 11000, totalTarget: 22000, overallProgress: 50 });
  });

  it('returns zeros without plans', () => {
    expect(summarizeGoals([], () => 1)).toEqual({ totalSaved: 0, totalTarget: 0, overallProgress: 0 });
  });
});

describe('getSuggestedMonthlySaving', () => {
  it('splits the remaining amount across the months left, rounding up', () => {
    expect(getSuggestedMonthlySaving(9000, 90)).toBe(3000);
    expect(getSuggestedMonthlySaving(9000, 45)).toBe(4500);
  });

  it('returns 0 once the deadline has passed', () => {
    expect(getSuggestedMonthlySaving(9000, 0)).toBe(0);
    expect(getSuggestedMonthlySaving(9000, -3)).toBe(0);
  });
});
