'use client';

import { CreditCard } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';
import { cn } from '@/lib/utils';
import { wrapAfterCurrencyCode } from '@/lib/currency/money-label';
import { useCurrency } from '@/hooks/use-currency';
import type { CardTile as CardTileData, InstallmentDueState } from '@/lib/cuotas/card-installments';

interface CardTileProps {
  tile: CardTileData;
  /** Capitalized month the totals belong to ("Diciembre"). */
  monthName: string;
}

const DUE_TONE: Readonly<Record<InstallmentDueState, string>> = {
  overdue: 'text-destructive',
  due: 'text-warning',
  upcoming: 'text-muted-foreground',
};

/** Per-card summary of the Stitch Tarjetas panel: name, month total and next due date. */
export function CardTile({ tile, monthName }: CardTileProps) {
  const { format: formatCurrency } = useCurrency();
  // Cards with something to pay this month (or overdue) stand out, like the first Stitch tile.
  const highlighted = tile.dueState === 'due' || tile.dueState === 'overdue';
  const dueDay = tile.nextDueDate ? format(parseISO(tile.nextDueDate), 'd MMM', { locale: es }) : null;

  return (
    <article
      aria-label={tile.label}
      className={cn(
        'flex min-w-0 flex-col gap-1 rounded-md border bg-card p-3',
        highlighted && 'border-brand-border'
      )}
    >
      <div className='flex items-center justify-between gap-2'>
        <span className='min-w-0 truncate text-title-sm text-foreground' title={tile.label}>
          {tile.name}
        </span>
        <CreditCard
          className={cn('h-[18px] w-[18px] shrink-0', highlighted ? 'text-primary' : 'text-muted-foreground')}
          aria-hidden='true'
        />
      </div>
      <span className='text-xs text-muted-foreground'>Total {monthName}</span>
      <p className='text-title tabular-nums text-foreground'>
        {wrapAfterCurrencyCode(formatCurrency(tile.monthTotal))}
      </p>
      {tile.dueState && dueDay && (
        <span className={cn('text-xs', DUE_TONE[tile.dueState])}>
          {tile.dueState === 'overdue' ? `Venció ${dueDay}` : `Vence ${dueDay}`}
        </span>
      )}
    </article>
  );
}
