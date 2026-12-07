'use client';

import { useCurrency } from '@/hooks/use-currency';
import { OriginalAmount } from '@/components/currency/original-amount';
import { activeInvestmentsAt, getMovementTime, isIncome } from '@/lib/movements';
import { cn } from '@/lib/utils';
import type { Investment, Transaction } from '@/types/database';
import { getCategoryIcon } from './category-icon';

/** Category icon in a 40px circle: brand tint for income, muted for expenses and credit. */
export function MovementIcon({ transaction }: { transaction: Transaction }) {
  const Icon = getCategoryIcon(transaction);
  return (
    <span
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
        isIncome(transaction) ? 'bg-brand-soft text-primary' : 'bg-muted text-foreground'
      )}
    >
      <Icon className='h-5 w-5' aria-hidden='true' />
    </span>
  );
}

/** "Crédito · Cuota 3 de 12" for credit movements and installments, null otherwise. */
export function creditLine(transaction: Transaction): string | null {
  const parts: string[] = [];
  if (transaction.type === 'credit') parts.push('Crédito');
  if (transaction.installments) {
    parts.push(`Cuota ${transaction.current_installment} de ${transaction.installments}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** "14:32 · Supermercado"; the time only shows when it is known (see getMovementTime). */
export function movementMeta(transaction: Transaction, { withCategory = true } = {}): string {
  const parts = [getMovementTime(transaction), withCategory ? transaction.category : null];
  return parts.filter(Boolean).join(' · ');
}

/** Signed amount: "+" in success color for income, "-" in foreground for expenses and credit. */
export function MovementAmount({ transaction }: { transaction: Transaction }) {
  const { format } = useCurrency();
  const income = isIncome(transaction);
  return (
    <span className='block text-right'>
      <span
        className={cn(
          'block whitespace-nowrap text-title-sm tabular-nums',
          income ? 'text-success' : 'text-foreground'
        )}
      >
        {income ? '+' : '-'} {format(transaction.amount)}
      </span>
      <OriginalAmount
        originalAmount={transaction.original_amount}
        currency={transaction.currency}
        className='text-right'
      />
    </span>
  );
}

/** Net total of a day group: "- $ 61.300,00" or "+ $ 106.500,00". */
export function DayNet({ net }: { net: number }) {
  const { format } = useCurrency();
  const sign = net > 0 ? '+ ' : net < 0 ? '- ' : '';
  return (
    <span
      className={cn(
        'whitespace-nowrap text-label tabular-nums',
        net > 0 ? 'text-success' : 'text-muted-foreground'
      )}
    >
      <span className='sr-only'>Total del día: </span>
      {sign}
      {format(Math.abs(net))}
    </span>
  );
}

interface MovementBalancesProps {
  transaction: Transaction;
  investments: Investment[];
}

/**
 * Balance Total after the movement and Balance Líquido (Balance Total minus the investments active
 * at that date). Legacy rows without a stored balance show a note instead.
 */
export function MovementBalances({ transaction, investments }: MovementBalancesProps) {
  const { format } = useCurrency();

  if (transaction.balance_total === null) {
    return <span className='italic text-subtle'>Balances no disponibles (transacción legacy)</span>;
  }

  const liquidBalance =
    transaction.balance_total - activeInvestmentsAt(investments, transaction.date);

  return (
    <>
      <span>
        Balance Total:{' '}
        <span
          className={cn(
            'font-medium tabular-nums',
            transaction.balance_total >= 0 ? 'text-success' : 'text-destructive'
          )}
        >
          {format(transaction.balance_total)}
        </span>
      </span>
      <span>
        Balance Líquido:{' '}
        <span
          className={cn(
            'font-medium tabular-nums',
            liquidBalance >= 0 ? 'text-info' : 'text-destructive'
          )}
        >
          {format(liquidBalance)}
        </span>
      </span>
    </>
  );
}
