'use client';

import { ArrowDownLeft, ArrowUpRight, Receipt } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { OriginalAmount } from '@/components/currency/original-amount';
import { EmptyState } from '@/components/dashboard/empty-state';
import { formatRelativeDay } from '@/lib/dashboard/dates';
import type { FormatAmount } from '@/hooks/use-dashboard-data';
import type { Transaction } from '@/types/database';

interface RecentMovementsListProps {
  transactions: Transaction[];
  today: Date;
  showAmounts: boolean;
  formatAmount: FormatAmount;
  onSeeAll: () => void;
}

/** Stitch "Movimientos recientes": the latest movements with a "Ver todo" link to the history. */
export function RecentMovementsList({ transactions, today, showAmounts, formatAmount, onSeeAll }: RecentMovementsListProps) {
  return (
    <section aria-labelledby='recent-movements-title' className='flex min-w-0 flex-col gap-2'>
      <div className='flex items-center justify-between gap-2'>
        <h2 id='recent-movements-title' className='text-headline-sm text-foreground'>
          Movimientos recientes
        </h2>
        <button
          type='button'
          onClick={onSeeAll}
          className='-mr-2 inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium text-primary transition-colors hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        >
          Ver todo
        </button>
      </div>

      <Card className='min-w-0 overflow-hidden'>
        {transactions.length === 0 ? (
          <EmptyState icon={Receipt}>No hay transacciones registradas</EmptyState>
        ) : (
          <ul className='divide-y'>
            {transactions.map((transaction: Transaction) => {
              const isIncome: boolean = transaction.type === 'income';
              return (
                <li key={transaction.id} className='flex min-h-[60px] items-center justify-between gap-3 px-4 py-3'>
                  <div className='flex min-w-0 items-center gap-3'>
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                        isIncome ? 'bg-brand-soft text-primary' : 'bg-muted text-foreground'
                      }`}
                    >
                      {isIncome ? (
                        <ArrowUpRight className='h-5 w-5' aria-hidden='true' />
                      ) : (
                        <ArrowDownLeft className='h-5 w-5' aria-hidden='true' />
                      )}
                    </span>
                    <div className='flex min-w-0 flex-col'>
                      <span className='truncate text-title-sm text-foreground'>{transaction.description}</span>
                      <span className='truncate text-xs text-muted-foreground'>
                        {formatRelativeDay(transaction.date, today)} · {transaction.category}
                      </span>
                    </div>
                  </div>
                  <div
                    className={`shrink-0 text-right text-title-sm tabular-nums ${
                      isIncome ? 'text-success' : 'text-foreground'
                    }`}
                  >
                    {isIncome ? '+' : '-'} {formatAmount(transaction.amount)}
                    <OriginalAmount
                      originalAmount={transaction.original_amount}
                      currency={transaction.currency}
                      masked={!showAmounts}
                      className='text-right'
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}
