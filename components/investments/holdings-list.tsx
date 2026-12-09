'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';
import { useCurrency } from '@/hooks/use-currency';
import { getHoldingSubtitle, getHoldingValue } from '@/lib/investments/portfolio';
import { cn } from '@/lib/utils';
import type { Investment } from '@/types/database';

interface HoldingsListProps {
  /** Already sorted holdings. */
  investments: Investment[];
  onSelect: (investmentId: string) => void;
}

const formatRowDate = (isoDate: string) => format(parseISO(isoDate), 'd MMM', { locale: es });

/** Compact holdings list of the Stitch Ver panel: name, "TNA · Vence" and value; a row opens its detail. */
export function HoldingsList({ investments, onSelect }: HoldingsListProps) {
  const { format: formatCurrency } = useCurrency();
  const today = format(new Date(), 'yyyy-MM-dd');

  return (
    <ul className='divide-y overflow-hidden rounded-md border bg-card'>
      {investments.map((investment) => {
        const subtitle = getHoldingSubtitle(investment, { today, formatDate: formatRowDate });
        return (
          <li key={investment.id}>
            <button
              type='button'
              onClick={() => onSelect(investment.id)}
              className='flex min-h-14 w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
            >
              <span className='flex min-w-0 flex-col'>
                <span
                  className={cn(
                    'truncate text-title-sm',
                    investment.is_liquidated ? 'text-muted-foreground' : 'text-foreground'
                  )}
                >
                  {investment.description}
                </span>
                <span
                  className={cn(
                    'truncate text-xs',
                    subtitle.tone === 'warning' ? 'text-warning' : 'text-muted-foreground'
                  )}
                >
                  {subtitle.text}
                </span>
              </span>
              <span
                className={cn(
                  'shrink-0 text-title-sm tabular-nums',
                  investment.is_liquidated ? 'text-muted-foreground' : 'text-foreground'
                )}
              >
                {formatCurrency(getHoldingValue(investment))}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
