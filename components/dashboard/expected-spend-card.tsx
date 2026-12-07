'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Progress } from '@/components/ui/progress';
import type { ExpectedMonthSpend, SpendBucket } from '@/lib/expected-spend';
import { paidPercent, selectSpendBucket, type ExpectedSpendFilter } from '@/lib/dashboard/expected-spend-view';
import type { FormatAmount } from '@/hooks/use-dashboard-data';

interface ExpectedSpendCardProps {
  /** Real current month, such as "Diciembre". */
  monthName: string;
  spend: ExpectedMonthSpend;
  formatAmount: FormatAmount;
}

const FILTERS: readonly { value: ExpectedSpendFilter; label: string }[] = [
  { value: 'all', label: 'Todo' },
  { value: 'cards', label: 'Tarjetas' },
  { value: 'services', label: 'Servicios' },
  { value: 'loans', label: 'Préstamos' },
];

/** Stitch "Gasto esperado de {Mes}": what is left to pay, paid percent and chips that switch the source. */
export function ExpectedSpendCard({ monthName, spend, formatAmount }: ExpectedSpendCardProps) {
  const [filter, setFilter] = useState<ExpectedSpendFilter>('all');
  const bucket: SpendBucket = selectSpendBucket(spend, filter);
  const percent: number = paidPercent(bucket);
  const hasSpend: boolean = bucket.total > 0;

  return (
    <Card className='flex min-w-0 flex-col gap-3 p-4 lg:p-5'>
      <header className='flex items-center justify-between gap-2'>
        <h2 className='min-w-0 text-title text-foreground'>Gasto esperado de {monthName}</h2>
        {hasSpend && <span className='shrink-0 text-label text-primary tabular-nums'>{percent}% pagado</span>}
      </header>

      <div className='flex flex-col gap-2'>
        <div className='flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1'>
          <div className='flex min-w-0 flex-col'>
            <span className='text-xs text-muted-foreground'>Falta pagar</span>
            <p className='break-words text-headline tabular-nums text-foreground'>{formatAmount(bucket.pending)}</p>
          </div>
          {hasSpend && (
            <span className='text-xs text-subtle tabular-nums'>de {formatAmount(bucket.total)}</span>
          )}
        </div>
        <Progress value={percent} className='h-2.5' aria-label={`Progreso del gasto esperado de ${monthName}`} />
        {!hasSpend && <p className='text-xs text-muted-foreground'>Sin pagos previstos este mes</p>}
        {hasSpend && bucket.pending <= 0 && <p className='text-xs text-muted-foreground'>Todo pagado</p>}
        {bucket.overdue > 0 && (
          <p className='text-label text-destructive tabular-nums'>
            Incluye {formatAmount(bucket.overdue)} vencido de meses anteriores
          </p>
        )}
      </div>

      <div
        className='flex items-center gap-1.5 overflow-x-auto pt-1 scrollbar-none [&>button]:shrink-0 [&>button]:px-3'
        role='group'
        aria-label='Filtrar gasto esperado'
      >
        {FILTERS.map((option) => (
          <Chip key={option.value} selected={filter === option.value} onClick={() => setFilter(option.value)}>
            {option.label}
          </Chip>
        ))}
      </div>
    </Card>
  );
}
