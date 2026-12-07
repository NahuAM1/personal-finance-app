import type { ExpensePlan } from '@/types/database';

/** Saved share of a goal, 0-100. */
export function getGoalProgress(current: number, target: number): number {
  if (target <= 0) return 0;
  return Math.min(Math.max((current / target) * 100, 0), 100);
}

/** Stroke lengths of an SVG progress ring of the given radius. */
export function getProgressRing(percent: number, radius: number): { circumference: number; filled: number } {
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(Math.max(percent, 0), 100);
  return { circumference, filled: (circumference * clamped) / 100 };
}

export interface GoalsSummary {
  totalSaved: number;
  totalTarget: number;
  overallProgress: number;
}

/**
 * Totals of every goal in the base currency at the current rate. `rateToBase` returns null when
 * the rate of a plan currency is unknown; those plans are left out of the totals.
 */
export function summarizeGoals(
  plans: ExpensePlan[],
  rateToBase: (currency: string) => number | null
): GoalsSummary {
  const totalSaved = plans.reduce((sum, plan) => sum + plan.current_amount * (rateToBase(plan.currency) ?? 0), 0);
  const totalTarget = plans.reduce((sum, plan) => sum + plan.target_amount * (rateToBase(plan.currency) ?? 0), 0);
  const overallProgress = totalTarget > 0 ? (totalSaved / totalTarget) * 100 : 0;
  return { totalSaved, totalTarget, overallProgress };
}

/** Monthly saving needed to reach the goal on time; 0 once the deadline has passed. */
export function getSuggestedMonthlySaving(remaining: number, daysLeft: number): number {
  return daysLeft > 0 ? Math.ceil(remaining / Math.ceil(daysLeft / 30)) : 0;
}
