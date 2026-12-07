'use client';

import { useState } from 'react';
import { differenceInDays } from 'date-fns';
import { Calendar, DollarSign, Trash2 } from 'lucide-react';
import { CurrencySelect } from '@/components/currency/currency-select';
import { PLAN_CATEGORIES } from '@/components/investments/add-goal-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NumericInput } from '@/components/ui/numeric-input';
import { Progress } from '@/components/ui/progress';
import { useCurrency } from '@/hooks/use-currency';
import { roundAmount } from '@/lib/currency/money';
import { getGoalProgress, getSuggestedMonthlySaving } from '@/lib/investments/savings-goals';
import { cn } from '@/lib/utils';
import type { ExpensePlan } from '@/types/database';

interface SavingsGoalDialogProps {
  plan: ExpensePlan | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Current plan currency -> base rate, null when unknown (the base equivalent is then hidden). */
  rateToBase: (currency: string) => number | null;
  onAddMoney: (planId: string, amount: number, depositCurrency: string) => void;
  onDelete: (planId: string) => void;
}

/** Deposit row: amount and currency typed for this plan, cleared after each deposit. */
function AddMoneyRow({ plan, onAddMoney }: { plan: ExpensePlan; onAddMoney: SavingsGoalDialogProps['onAddMoney'] }) {
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(plan.currency);

  const handleAddMoney = () => {
    const value = Number.parseFloat(amount || '0');
    if (value > 0) {
      onAddMoney(plan.id, value, currency);
      setAmount('');
    }
  };

  return (
    <div className='flex min-w-0 gap-2 border-t pt-3'>
      <NumericInput
        placeholder='Agregar monto...'
        aria-label='Monto a agregar'
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        min={0}
        autoComplete='off'
        className='min-w-0 tabular-nums'
      />
      <CurrencySelect
        value={currency}
        onChange={setCurrency}
        className='w-[96px] shrink-0'
        aria-label='Moneda del depósito'
      />
      <Button
        className='shrink-0'
        onClick={handleAddMoney}
        disabled={!amount || Number.parseFloat(amount) <= 0}
        aria-label='Agregar dinero'
      >
        <DollarSign className='h-4 w-4' aria-hidden='true' />
      </Button>
    </div>
  );
}

function SavingsGoalBody({
  plan,
  rate,
  onAddMoney,
  onDelete,
}: {
  plan: ExpensePlan;
  rate: number | null;
  onAddMoney: SavingsGoalDialogProps['onAddMoney'];
  onDelete: SavingsGoalDialogProps['onDelete'];
}) {
  const { baseCurrency, format: formatCurrency } = useCurrency();
  const progress = getGoalProgress(plan.current_amount, plan.target_amount);
  const remaining = plan.target_amount - plan.current_amount;
  const daysLeft = differenceInDays(new Date(plan.deadline), new Date());
  const category = PLAN_CATEGORIES.find((cat) => cat.value === plan.category) || PLAN_CATEGORIES[4];
  const CategoryIcon = category.icon;

  return (
    <>
      <DialogHeader>
        <div className='flex items-start gap-3'>
          <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
            <CategoryIcon className='h-5 w-5' aria-hidden='true' />
          </span>
          <div className='min-w-0 flex-1'>
            <DialogTitle className='truncate'>{plan.name}</DialogTitle>
            <DialogDescription className='truncate'>{plan.category}</DialogDescription>
          </div>
          <Badge variant={progress >= 100 ? 'default' : 'secondary'} className='shrink-0 tabular-nums'>
            {progress.toFixed(0)}%
          </Badge>
        </div>
      </DialogHeader>

      <div className='space-y-4'>
        <div className='space-y-2'>
          <div className='flex justify-between gap-3 text-sm tabular-nums'>
            <span className='font-medium text-foreground'>{formatCurrency(plan.current_amount, plan.currency)}</span>
            <span className='text-muted-foreground'>{formatCurrency(plan.target_amount, plan.currency)}</span>
          </div>
          <Progress value={progress} />
          {plan.currency !== baseCurrency && rate !== null && (
            <div className='text-label text-muted-foreground tabular-nums'>
              ≈ {formatCurrency(roundAmount(plan.current_amount * rate))} de{' '}
              {formatCurrency(roundAmount(plan.target_amount * rate))}
            </div>
          )}
          <div className='flex justify-between gap-3 text-label text-muted-foreground'>
            <span className='tabular-nums'>Faltan {formatCurrency(remaining, plan.currency)}</span>
            <span className={cn('flex shrink-0 items-center gap-1', daysLeft <= 0 && 'text-destructive')}>
              <Calendar className='h-3 w-3' aria-hidden='true' />
              {daysLeft > 0 ? `${daysLeft}d` : 'Vencido'}
            </span>
          </div>
        </div>

        <div className='border-t pt-3'>
          <div className='text-label text-muted-foreground'>Ahorro mensual sugerido:</div>
          <div className='text-title tabular-nums text-foreground'>
            {formatCurrency(getSuggestedMonthlySaving(remaining, daysLeft), plan.currency)}
          </div>
          <div className='text-label text-muted-foreground'>para alcanzar la meta a tiempo</div>
        </div>

        {progress < 100 && <AddMoneyRow key={plan.id} plan={plan} onAddMoney={onAddMoney} />}

        <Button
          variant='ghost'
          className='w-full text-destructive hover:bg-error-container hover:text-error-on-container'
          onClick={() => onDelete(plan.id)}
        >
          <Trash2 className='h-4 w-4' aria-hidden='true' />
          Eliminar Plan
        </Button>
      </div>
    </>
  );
}

/** Detail of a savings goal (the former plan card): progress, suggested saving, deposits and delete. */
export function SavingsGoalDialog({ plan, open, onOpenChange, rateToBase, onAddMoney, onDelete }: SavingsGoalDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {plan && (
          <SavingsGoalBody plan={plan} rate={rateToBase(plan.currency)} onAddMoney={onAddMoney} onDelete={onDelete} />
        )}
      </DialogContent>
    </Dialog>
  );
}
