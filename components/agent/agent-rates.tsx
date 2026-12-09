import type { JSX } from 'react';
import type { RateView } from '@/lib/agent/chat/chat-view';

// The quotes of the dollar that the agent read, as the old dollar rate card showed them.

function amountOf(value: number | null): string {
  return value === null ? '-' : `$${value.toLocaleString('es-AR')}`;
}

export function AgentRates({ rates }: { rates: RateView[] }): JSX.Element {
  return (
    <div className="mt-2 grid grid-cols-1 gap-1.5">
      {rates.map((rate) => (
        <div
          key={rate.name}
          className="flex items-center justify-between gap-3 rounded-md border bg-card px-3 py-2 text-xs"
        >
          <span className="min-w-0 truncate font-medium text-foreground">{rate.name}</span>
          <div className="flex shrink-0 gap-3 tabular-nums">
            <span className="text-success">C: {amountOf(rate.buy)}</span>
            <span className="text-destructive">V: {amountOf(rate.sell)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
