'use client';

import { ProgressRing } from '@/components/investments/progress-ring';
import { useCurrency } from '@/hooks/use-currency';
import { getGoalProgress } from '@/lib/investments/savings-goals';
import type { ExpensePlan } from '@/types/database';

interface SavingsGoalsGridProps {
  plans: ExpensePlan[];
  onSelect: (planId: string) => void;
}

/** Two-column grid of the Stitch "Metas de ahorro" cards: progress ring, name and saved amount. */
export function SavingsGoalsGrid({ plans, onSelect }: SavingsGoalsGridProps) {
  const { format: formatCurrency } = useCurrency();

  return (
    <div className='grid grid-cols-2 gap-3 xl:grid-cols-3'>
      {plans.map((plan) => (
        <button
          key={plan.id}
          type='button'
          onClick={() => onSelect(plan.id)}
          className='flex min-w-0 items-center gap-3 rounded-md border bg-card p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        >
          <ProgressRing percent={getGoalProgress(plan.current_amount, plan.target_amount)} />
          <span className='flex min-w-0 flex-col'>
            <span className='truncate text-title-sm text-foreground'>{plan.name}</span>
            <span className='truncate text-xs text-muted-foreground tabular-nums'>
              {formatCurrency(plan.current_amount, plan.currency)}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}
