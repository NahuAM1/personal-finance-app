'use client';

import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { FormatAmount } from '@/hooks/use-dashboard-data';
import { wrapAfterCurrencyCode } from '@/lib/currency/money-label';

interface BalanceHeroCardProps {
  baseCurrency: string;
  balance: number;
  liquidBalance: number;
  investedTotal: number;
  lentTotal: number;
  plannedSavingsTotal: number;
  showAmounts: boolean;
  onToggleAmounts: () => void;
  formatAmount: FormatAmount;
}

interface BalanceLine {
  label: string;
  amount: number;
}

/**
 * Inicio balance hero: currency pill, eye toggle that masks every amount, the liquid balance as the
 * headline (what is available) and the total balance with its breakdown below.
 */
export function BalanceHeroCard({
  baseCurrency,
  balance,
  liquidBalance,
  investedTotal,
  lentTotal,
  plannedSavingsTotal,
  showAmounts,
  onToggleAmounts,
  formatAmount,
}: BalanceHeroCardProps) {
  const lines: BalanceLine[] = [
    { label: 'Balance total', amount: balance },
    { label: 'Invertido', amount: investedTotal },
    { label: 'Prestado', amount: lentTotal },
    { label: 'Destinado a metas de ahorro', amount: plannedSavingsTotal },
  ].filter((line: BalanceLine, index: number) => index === 0 || line.amount > 0);

  return (
    <Card className='flex min-w-0 flex-col gap-3 p-4 lg:p-5'>
      <header className='flex items-center justify-between gap-2'>
        <div className='flex min-w-0 items-center gap-2'>
          <span className='inline-flex shrink-0 items-center rounded-full bg-brand-soft px-2 py-0.5 text-label text-primary'>
            {baseCurrency}
          </span>
          <h2 className='truncate text-sm font-medium text-muted-foreground'>Balance líquido</h2>
        </div>
        <Button
          variant='ghost'
          size='icon'
          onClick={onToggleAmounts}
          className='-my-2 -mr-2 shrink-0 text-muted-foreground [&_svg]:size-5'
          aria-label={showAmounts ? 'Ocultar montos' : 'Mostrar montos'}
          aria-pressed={showAmounts}
          type='button'
        >
          {showAmounts ? <Eye aria-hidden='true' /> : <EyeOff aria-hidden='true' />}
        </Button>
      </header>

      <div className='flex flex-col gap-1'>
        <p
          className={`break-words text-display-mobile tabular-nums lg:text-display ${
            liquidBalance >= 0 ? 'text-foreground' : 'text-destructive'
          }`}
        >
          {wrapAfterCurrencyCode(formatAmount(liquidBalance))}
        </p>
        <dl className='flex flex-col gap-1 pt-1'>
          {lines.map((line: BalanceLine) => (
            <div key={line.label} className='flex items-baseline justify-between gap-3'>
              <dt className='min-w-0 text-xs text-muted-foreground'>{line.label}</dt>
              <dd className='shrink-0 text-label tabular-nums text-foreground'>{formatAmount(line.amount)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}
