'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import type { Trip } from '@/types/database';
import { formatTripMoney, type TripSummary as TripSummaryData } from '@/lib/trips';

interface TripSummaryProps {
  trip: Trip;
  summary: TripSummaryData;
}

export function TripSummary({ trip, summary }: TripSummaryProps): React.JSX.Element {
  const money = (n: number) => formatTripMoney(n, trip.currency);
  const maxMemberValue = Math.max(1, ...summary.byMember.flatMap((m) => [m.paid, m.consumed]));

  return (
    <div className='grid grid-cols-1 gap-4 lg:grid-cols-2'>
      <Card className='lg:col-span-2'>
        <CardContent className='space-y-3 p-4 sm:p-5'>
          <div className='flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between'>
            <div className='min-w-0'>
              <p className='text-label text-muted-foreground'>Total gastado</p>
              <p className='break-words text-display-mobile text-foreground tabular-nums lg:text-display'>{money(summary.totalSpent)}</p>
            </div>
            {summary.budget !== null && (
              <div className='min-w-0 sm:text-right'>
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
        </CardContent>
      </Card>

      <Card className='min-w-0'>
        <CardHeader className='pb-2'>
          <CardTitle className='text-title'>Por categoría</CardTitle>
        </CardHeader>
        <CardContent className='space-y-3'>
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
        </CardContent>
      </Card>

      <Card className='min-w-0'>
        <CardHeader className='pb-2'>
          <CardTitle className='text-title'>Por persona</CardTitle>
        </CardHeader>
        <CardContent className='space-y-4'>
          <div className='flex flex-wrap gap-3 text-label text-muted-foreground'>
            <span className='flex items-center gap-1'>
              <span className='h-2 w-3 rounded-full bg-primary' aria-hidden='true' /> Pagó
            </span>
            <span className='flex items-center gap-1'>
              <span className='h-2 w-3 rounded-full bg-warning' aria-hidden='true' /> Consumió
            </span>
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
        </CardContent>
      </Card>
    </div>
  );
}
