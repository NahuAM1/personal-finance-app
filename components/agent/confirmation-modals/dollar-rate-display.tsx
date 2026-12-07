'use client';

import type { DollarRatePayload } from '@/types/agent';

interface DollarRateDisplayProps {
  payload: DollarRatePayload;
}

export function DollarRateDisplay({ payload }: DollarRateDisplayProps) {
  return (
    <div className="grid grid-cols-1 gap-1.5 mt-1">
      {payload.rates.map(rate => (
        <div key={rate.casa} className="flex items-center justify-between gap-3 rounded-md border bg-card px-3 py-2 text-xs">
          <span className="min-w-0 truncate font-medium text-foreground">{rate.nombre}</span>
          <div className="flex shrink-0 gap-3 tabular-nums">
            <span className="text-success">C: ${rate.compra?.toLocaleString('es-AR') ?? '-'}</span>
            <span className="text-destructive">V: ${rate.venta?.toLocaleString('es-AR') ?? '-'}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
