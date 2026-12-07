'use client';

import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Card } from '@/components/ui/card';
import type { FormatAmount } from '@/hooks/use-dashboard-data';
import { wrapAfterCurrencyCode } from '@/lib/currency/money-label';

interface MonthSummaryTilesProps {
  /** Full month name for the accessible label, such as "Diciembre". */
  monthName: string;
  /** Short period of the tile labels: "Dic", or "Dic 2025" for another year. */
  shortLabel: string;
  income: number;
  expenses: number;
  formatAmount: FormatAmount;
  /** Compact month and year control of the period filter. */
  periodControl: ReactNode;
}

/** Stitch compact "Ingresos · Mes" and "Gastos · Mes" summary, with the period filter above it. */
export function MonthSummaryTiles({
  monthName,
  shortLabel,
  income,
  expenses,
  formatAmount,
  periodControl,
}: MonthSummaryTilesProps) {
  return (
    <section aria-label={`Resumen mensual de ${monthName}`} className='flex min-w-0 flex-col gap-2'>
      <div className='flex items-center justify-between gap-2'>
        <span className='text-label text-muted-foreground'>Período</span>
        {periodControl}
      </div>
      <Card className='grid min-w-0 grid-cols-2 divide-x p-3'>
        <div className='flex min-w-0 flex-col gap-1 pr-3'>
          <div className='flex items-center gap-1'>
            <ArrowUp className='h-4 w-4 shrink-0 text-success' aria-hidden='true' />
            <span className='truncate text-label text-muted-foreground'>Ingresos · {shortLabel}</span>
          </div>
          <p className='break-words text-title tabular-nums text-success'>{wrapAfterCurrencyCode(formatAmount(income))}</p>
        </div>
        <div className='flex min-w-0 flex-col gap-1 pl-3'>
          <div className='flex items-center gap-1'>
            <ArrowDown className='h-4 w-4 shrink-0 text-destructive' aria-hidden='true' />
            <span className='truncate text-label text-muted-foreground'>Gastos · {shortLabel}</span>
          </div>
          <p className='break-words text-title tabular-nums text-foreground'>{wrapAfterCurrencyCode(formatAmount(expenses))}</p>
        </div>
      </Card>
    </section>
  );
}
