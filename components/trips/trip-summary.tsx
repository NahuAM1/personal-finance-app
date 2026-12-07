'use client';

import { Progress } from '@/components/ui/progress';
import type { Trip } from '@/types/database';
import { formatTripMoney, type TripSummary as TripSummaryData } from '@/lib/trips';

interface TripSummaryProps {
  trip: Trip;
  summary: TripSummaryData;
}

/** "Resumen" of a trip: total vs budget, spending by category and by person. */
export function TripSummary({ trip, summary }: TripSummaryProps): React.JSX.Element {
  const money = (n: number) => formatTripMoney(n, trip.currency);
  const maxMemberValue = Math.max(1, ...summary.byMember.flatMap((m) => [m.paid, m.consumed]));

  return (
    <div className='space-y-6'>
      <section aria-label='Total gastado' className='space-y-3 rounded-md border p-4'>
        <div className='flex flex-wrap items-end justify-between gap-2'>
          <div className='min-w-0'>
            <p className='text-label text-muted-foreground'>Total gastado</p>
            <p className='break-words text-display-mobile tabular-nums text-foreground'>{money(summary.totalSpent)}</p>
          </div>
          {summary.budget !== null && (
            <div className='min-w-0 text-right'>
              <p className='text-label text-muted-foreground'>Presupuesto</p>
              <p className='text-title tabular-nums text-foreground'>{money(summary.budget)}</p>
            </div>
          )}
        </div>
        {summary.budget !== null && summary.budgetUsedPct !== null && (
          <div className='space-y-1'>
            <Progress value={Math.min(summary.budgetUsedPct, 100)} className='h-2.5' />
            <p
              className={
                summary.budgetUsedPct > 100
                  ? 'text-label tabular-nums text-destructive'
                  : 'text-label tabular-nums text-muted-foreground'
              }
            >
              {summary.budgetUsedPct > 100
                ? `Te pasaste ${money(summary.totalSpent - summary.budget)} (${summary.budgetUsedPct.toFixed(0)}%)`
                : `Usaste el ${summary.budgetUsedPct.toFixed(0)}% · quedan ${money(summary.budget - summary.totalSpent)}`}
            </p>
          </div>
        )}
      </section>

      <section aria-labelledby='trip-by-category-title' className='space-y-3'>
        <h3 id='trip-by-category-title' className='text-title text-foreground'>Por categoría</h3>
        {summary.byCategory.length === 0 ? (
          <p className='text-sm text-muted-foreground'>Todavía no hay gastos.</p>
        ) : (
          summary.byCategory.map((c) => (
            <div key={c.category} className='space-y-1'>
              <div className='flex min-w-0 items-baseline justify-between gap-2 text-sm'>
                <span className='truncate text-foreground'>{c.category}</span>
                <span className='shrink-0 tabular-nums text-foreground'>
                  {money(c.total)}{' '}
                  <span className='text-muted-foreground'>({c.percentage.toFixed(0)}%)</span>
                </span>
              </div>
              <div className='h-2 overflow-hidden rounded-full bg-muted'>
                <div
                  className='h-full rounded-full bg-primary'
                  style={{ width: `${Math.max(c.percentage, 1)}%` }}
                />
              </div>
            </div>
          ))
        )}
      </section>

      <section aria-labelledby='trip-by-member-title' className='space-y-3'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <h3 id='trip-by-member-title' className='text-title text-foreground'>Por persona</h3>
          <div className='flex gap-3 text-label text-muted-foreground'>
            <span className='flex items-center gap-1'>
              <span className='h-2 w-3 rounded-full bg-primary' aria-hidden='true' /> Pagó
            </span>
            <span className='flex items-center gap-1'>
              <span className='h-2 w-3 rounded-full bg-warning' aria-hidden='true' /> Consumió
            </span>
          </div>
        </div>
        {summary.byMember.map((m) => (
          <div key={m.memberId} className='space-y-1'>
            <div className='flex min-w-0 flex-col gap-x-2 text-sm sm:flex-row sm:items-baseline sm:justify-between'>
              <span className='truncate font-medium text-foreground'>{m.name}</span>
              <span className='text-label tabular-nums text-muted-foreground'>
                pagó {money(m.paid)} · consumió {money(m.consumed)}
              </span>
            </div>
            <div className='h-1.5 overflow-hidden rounded-full bg-muted'>
              <div
                className='h-full rounded-full bg-primary'
                style={{ width: `${(m.paid / maxMemberValue) * 100}%` }}
              />
            </div>
            <div className='h-1.5 overflow-hidden rounded-full bg-muted'>
              <div
                className='h-full rounded-full bg-warning'
                style={{ width: `${(m.consumed / maxMemberValue) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
