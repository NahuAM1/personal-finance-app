'use client';

import { localDateOf } from '@/lib/dates/local-time';
import { useEffect, useMemo, useState } from 'react';
import { PiggyBank, Plus } from 'lucide-react';
import { AddGoalDialog, type NewExpensePlan } from '@/components/investments/add-goal-dialog';
import { SavingsGoalDialog } from '@/components/investments/savings-goal-dialog';
import { SavingsGoalsGrid } from '@/components/investments/savings-goals-grid';
import { Button } from '@/components/ui/button';
import { useCurrency } from '@/hooks/use-currency';
import { fetchRate } from '@/lib/exchange-rates/client';
import { summarizeGoals } from '@/lib/investments/savings-goals';
import type { ExpensePlan } from '@/types/database';

export interface SavingsGoalsSectionProps {
  expensePlans: ExpensePlan[];
  onAddPlan: (plan: NewExpensePlan) => void;
  /** `depositCurrency` defaults to the plan currency; other currencies are converted at the deposit date. */
  onUpdatePlan: (id: string, amount: number, depositCurrency?: string) => void;
  onDeletePlan: (id: string) => void;
}

/** "Metas de ahorro" of the Ver panel: summary line, ring cards, goal detail and the new-goal form. */
export function SavingsGoalsSection({ expensePlans, onAddPlan, onUpdatePlan, onDeletePlan }: SavingsGoalsSectionProps) {
  const { baseCurrency, rateType, format: formatCurrency } = useCurrency();
  // Current rate plan currency -> base, to show base equivalents (no rate: not shown).
  const [planRates, setPlanRates] = useState<Record<string, number>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const planCurrencies = useMemo(
    () => Array.from(new Set(expensePlans.map((p) => p.currency).filter((c) => c !== baseCurrency))),
    [expensePlans, baseCurrency]
  );

  useEffect(() => {
    let cancelled = false;
    const today = localDateOf(new Date());
    for (const currency of planCurrencies) {
      fetchRate(currency, baseCurrency, today, rateType)
        .then((result) => {
          if (!cancelled) setPlanRates((prev) => ({ ...prev, [currency]: result.rate }));
        })
        .catch(() => {
          // Without a rate the base equivalent is simply not shown.
        });
    }
    return () => {
      cancelled = true;
    };
  }, [planCurrencies, baseCurrency, rateType]);

  const rateToBase = (currency: string): number | null =>
    currency === baseCurrency ? 1 : (planRates[currency] ?? null);

  const summary = summarizeGoals(expensePlans, rateToBase);
  const selectedPlan = expensePlans.find((plan) => plan.id === selectedPlanId) ?? null;

  return (
    <section aria-labelledby='savings-goals-title' className='flex flex-col gap-2'>
      <div className='flex items-center justify-between gap-3'>
        <div className='min-w-0'>
          <h2 id='savings-goals-title' className='text-headline-sm text-foreground'>
            Metas de ahorro
          </h2>
          {expensePlans.length > 0 && (
            <p className='truncate text-xs text-muted-foreground tabular-nums'>
              {formatCurrency(summary.totalSaved)} de {formatCurrency(summary.totalTarget)} ·{' '}
              {summary.overallProgress.toFixed(1)}%
            </p>
          )}
        </div>
        <Button variant='ghost' size='sm' className='shrink-0 text-primary' onClick={() => setAddOpen(true)}>
          <Plus className='h-4 w-4' aria-hidden='true' />
          Nueva meta
        </Button>
      </div>

      {expensePlans.length > 0 ? (
        <SavingsGoalsGrid
          plans={expensePlans}
          onSelect={(planId) => {
            setSelectedPlanId(planId);
            setDetailOpen(true);
          }}
        />
      ) : (
        <div className='flex flex-col items-center gap-3 rounded-md border bg-card px-4 py-10 text-center'>
          <span className='flex h-14 w-14 items-center justify-center rounded-full bg-muted'>
            <PiggyBank className='h-7 w-7 text-muted-foreground' aria-hidden='true' />
          </span>
          <h3 className='text-title text-foreground'>No tenés metas de ahorro</h3>
          <p className='max-w-md text-sm text-muted-foreground'>
            Creá metas para gastos futuros importantes como viajes, compras grandes o proyectos especiales
          </p>
          <Button className='mt-1' onClick={() => setAddOpen(true)}>
            <Plus className='h-4 w-4' aria-hidden='true' />
            Crear primera meta
          </Button>
        </div>
      )}

      <AddGoalDialog open={addOpen} onOpenChange={setAddOpen} onAddPlan={onAddPlan} />

      <SavingsGoalDialog
        plan={selectedPlan}
        open={detailOpen && selectedPlan !== null}
        onOpenChange={setDetailOpen}
        rateToBase={rateToBase}
        onAddMoney={(planId, amount, depositCurrency) => onUpdatePlan(planId, amount, depositCurrency)}
        onDelete={(planId) => {
          onDeletePlan(planId);
          setDetailOpen(false);
        }}
      />
    </section>
  );
}
