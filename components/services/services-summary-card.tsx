'use client';

import { Card } from '@/components/ui/card';
import { useCurrency } from '@/hooks/use-currency';
import type { ServicesMonthSummary } from '@/lib/services-summary';

interface ServicesSummaryCardProps {
  monthLabel: string;
  summary: ServicesMonthSummary;
}

/** Stitch "Total {Mes}" card: paid count, month total, and paid vs pending. */
export function ServicesSummaryCard({ monthLabel, summary }: ServicesSummaryCardProps): React.JSX.Element {
  const { format: formatCurrency } = useCurrency();

  return (
    <Card className='flex flex-col gap-2 p-4 lg:gap-3 lg:p-5'>
      <div className='flex items-center justify-between gap-2'>
        <span className='text-label text-muted-foreground'>{monthLabel}</span>
        <span className='text-label tabular-nums text-primary'>
          {summary.paidCount} de {summary.totalCount} pagados
        </span>
      </div>
      <p className='break-words text-display-mobile tabular-nums text-foreground lg:text-display'>
        {formatCurrency(summary.total)}
      </p>
      <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-2 text-label'>
        <span className='tabular-nums text-muted-foreground'>Pagado: {formatCurrency(summary.paidAmount)}</span>
        <span className='tabular-nums text-warning'>Pendiente: {formatCurrency(summary.pendingAmount)}</span>
      </div>
    </Card>
  );
}
