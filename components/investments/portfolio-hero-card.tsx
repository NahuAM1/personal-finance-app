'use client';

import { useCurrency } from '@/hooks/use-currency';
import type { PortfolioSummary } from '@/lib/investments/portfolio';
import { cn } from '@/lib/utils';

// One chart token per allocation slice; legend dots use the matching background.
const sliceStrokes = ['stroke-chart-1', 'stroke-chart-2', 'stroke-chart-3', 'stroke-chart-4', 'stroke-chart-5'];
const sliceDots = ['bg-chart-1', 'bg-chart-2', 'bg-chart-3', 'bg-chart-4', 'bg-chart-5'];

/** Stitch "Cartera total" card: active capital, estimated gain and the allocation donut with its legend. */
export function PortfolioHeroCard({ summary }: { summary: PortfolioSummary }) {
  const { format: formatCurrency } = useCurrency();
  const gain = summary.totalEstimatedReturns;

  return (
    <article className='flex flex-col gap-3 rounded-md border bg-card p-4 lg:grid lg:grid-cols-2 lg:gap-6 lg:p-5'>
      <div className='flex min-w-0 flex-col gap-1 lg:justify-center'>
        <span className='text-label text-muted-foreground'>Cartera total</span>
        <div className='flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 lg:flex-col lg:items-start'>
          <p className='break-words text-display-mobile text-foreground tabular-nums lg:text-display'>
            {formatCurrency(summary.totalInvested)}
          </p>
          <span className={cn('text-label tabular-nums', gain >= 0 ? 'text-primary' : 'text-destructive')}>
            <span className='sr-only'>Ganancia estimada: </span>
            {gain >= 0 ? `+ ${formatCurrency(gain)}` : formatCurrency(gain)}
          </span>
        </div>
        <span className='hidden text-label text-muted-foreground lg:block'>
          {summary.activeCount === 1 ? '1 inversión activa' : `${summary.activeCount} inversiones activas`}
        </span>
      </div>

      <div className='flex items-center gap-4 border-t pt-3 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0'>
        <svg
          viewBox='0 0 36 36'
          className='h-24 w-24 shrink-0 -rotate-90 lg:h-28 lg:w-28'
          role='img'
          aria-label='Distribución de cartera'
        >
          <circle cx='18' cy='18' r='15.9155' fill='none' strokeWidth='5' className='stroke-muted' />
          {summary.allocation.map((slice, index) =>
            slice.percent > 0 ? (
              <circle
                key={slice.label}
                cx='18'
                cy='18'
                r='15.9155'
                fill='none'
                strokeWidth='5'
                strokeDasharray={`${slice.percent} ${100 - slice.percent}`}
                strokeDashoffset={-slice.offset}
                className={sliceStrokes[index]}
              />
            ) : null
          )}
        </svg>
        {summary.allocation.length > 0 ? (
          <ul className='flex min-w-0 flex-1 flex-col gap-1'>
            {summary.allocation.map((slice, index) => (
              <li key={slice.label} className='flex items-center justify-between gap-3'>
                <span className='flex min-w-0 items-center gap-1.5'>
                  <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', sliceDots[index])} aria-hidden='true' />
                  <span className='truncate text-xs text-foreground'>{slice.label}</span>
                </span>
                <span className='text-label text-foreground tabular-nums'>{Math.round(slice.percent)}%</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className='flex-1 text-sm text-muted-foreground'>Sin inversiones activas</p>
        )}
      </div>
    </article>
  );
}
