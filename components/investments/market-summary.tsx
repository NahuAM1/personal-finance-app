'use client';

import { ChevronRight, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { CryptoRowSummary, DollarTile } from '@/lib/investments/market-quotes';
import { cn } from '@/lib/utils';

interface MarketSummaryProps {
  dollarTiles: DollarTile[];
  cryptoRows: CryptoRowSummary[];
  loading: boolean;
  /** True when a quote request failed; the loaded quotes stay visible. */
  failed: boolean;
  onRetry: () => void;
  onOpenFullMarket: () => void;
  /** Section title, shown when the summary stands alone (desktop side card). */
  title?: string;
}

const formatQuote = (value: number) =>
  value.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Stitch Mercado panel: Oficial / Blue / MEP tiles and the Bitcoin and Ethereum rows. */
export function MarketSummary({
  dollarTiles,
  cryptoRows,
  loading,
  failed,
  onRetry,
  onOpenFullMarket,
  title,
}: MarketSummaryProps) {
  const empty = dollarTiles.length === 0 && cryptoRows.length === 0;

  return (
    <section aria-label={title ?? 'Mercado'} className='flex flex-col gap-3'>
      {title && <h2 className='text-headline-sm text-foreground'>{title}</h2>}

      {loading && empty ? (
        <div className='grid grid-cols-3 gap-2' aria-busy='true'>
          {['Oficial', 'Blue', 'MEP'].map((label) => (
            <div key={label} className='flex flex-col gap-1 rounded-md border bg-card p-3'>
              <span className='text-label text-muted-foreground'>{label}</span>
              <span className='h-5 w-16 animate-pulse rounded-sm bg-muted' />
            </div>
          ))}
        </div>
      ) : (
        dollarTiles.length > 0 && (
          <div className='grid grid-cols-3 gap-2'>
            {dollarTiles.map((tile) => (
              <div
                key={tile.casa}
                className={cn(
                  'flex min-w-0 flex-col gap-1 rounded-md border bg-card p-3',
                  tile.highlighted && 'border-brand-border'
                )}
              >
                <span className={cn('text-label', tile.highlighted ? 'text-primary' : 'text-muted-foreground')}>
                  {tile.label}
                </span>
                <span className='truncate text-title-sm text-foreground tabular-nums'>$ {formatQuote(tile.venta)}</span>
              </div>
            ))}
          </div>
        )
      )}

      {cryptoRows.length > 0 && (
        <ul className='divide-y rounded-md border bg-card'>
          {cryptoRows.map((row) => (
            <li key={row.symbol} className='flex items-center justify-between gap-3 px-4 py-3'>
              <span className='min-w-0 truncate text-title-sm text-foreground'>{row.label}</span>
              <span className='shrink-0 text-title-sm text-foreground tabular-nums'>US$ {formatQuote(row.price)}</span>
            </li>
          ))}
        </ul>
      )}

      {failed && (
        <div className='flex items-center justify-between gap-3 rounded-md bg-muted px-4 py-3'>
          <span className='text-sm text-muted-foreground'>No se pudieron cargar todas las cotizaciones.</span>
          <Button variant='ghost' size='sm' className='shrink-0 text-primary' onClick={onRetry} disabled={loading}>
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} aria-hidden='true' />
            Reintentar
          </Button>
        </div>
      )}

      <Button variant='outline' className='w-full justify-between' onClick={onOpenFullMarket}>
        Ver mercado completo
        <ChevronRight className='h-4 w-4' aria-hidden='true' />
      </Button>
    </section>
  );
}
