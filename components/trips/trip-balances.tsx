'use client';

import type { Trip, TripMember } from '@/types/database';
import { formatTripMoney } from '@/lib/trips';
import { cn } from '@/lib/utils';

interface TripBalancesProps {
  trip: Trip;
  members: TripMember[];
  balances: Map<string, number>;
}

/** Net balance of each person: who is owed money, who owes, who is even. */
export function TripBalances({ trip, members, balances }: TripBalancesProps): React.JSX.Element {
  const money = (n: number) => formatTripMoney(n, trip.currency);

  return (
    <section aria-labelledby='trip-balances-title' className='space-y-2'>
      <h3 id='trip-balances-title' className='text-title text-foreground'>Balance de cada persona</h3>
      <ul className='divide-y rounded-md border'>
        {members
          .filter((m) => balances.has(m.id))
          .map((m) => {
            const balance = balances.get(m.id) || 0;
            return (
              <li key={m.id} className='flex min-h-12 min-w-0 items-center justify-between gap-2 px-4 py-2 text-sm'>
                <span className='truncate text-foreground'>{m.display_name}</span>
                <span
                  className={cn(
                    'shrink-0 font-medium tabular-nums',
                    balance > 0.005 && 'text-success',
                    balance < -0.005 && 'text-destructive',
                    Math.abs(balance) <= 0.005 && 'text-muted-foreground'
                  )}
                >
                  {balance > 0.005 ? 'le deben ' : balance < -0.005 ? 'debe ' : ''}
                  {Math.abs(balance) <= 0.005 ? 'al día' : money(Math.abs(balance))}
                </span>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
