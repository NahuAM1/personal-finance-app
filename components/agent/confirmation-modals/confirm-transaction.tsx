'use client';

import type { AddTransactionPayload } from '@/types/agent';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useCurrency } from '@/hooks/use-currency';

interface ConfirmTransactionProps {
  payload: AddTransactionPayload;
  imagePreview?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmTransaction({ payload, imagePreview, onConfirm, onCancel }: ConfirmTransactionProps) {
  const { format: formatCurrency } = useCurrency();
  const isIncome = payload.type === 'income';

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-center gap-2">
          Confirmar {isIncome ? 'Ingreso' : 'Gasto'}
          <Badge variant={isIncome ? 'success' : 'destructive'}>
            {isIncome ? 'Ingreso' : 'Gasto'}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {imagePreview && (
          <div className="mb-2 w-full overflow-hidden rounded-md border bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imagePreview}
              alt="Ticket escaneado"
              className="w-full max-h-32 object-contain"
            />
          </div>
        )}
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Monto:</span>
          <span className={`text-right font-semibold tabular-nums ${isIncome ? 'text-success' : 'text-foreground'}`}>
            {formatCurrency(payload.amount)}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Categoría:</span>
          <span className="min-w-0 break-words text-right">{payload.category}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Descripción:</span>
          <span className="min-w-0 break-words text-right">{payload.description}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Fecha:</span>
          <span className="text-right tabular-nums">{payload.date}</span>
        </div>
      </CardContent>
      <CardFooter className="gap-2">
        <Button variant="outline" onClick={onCancel} className="flex-1">
          Cancelar
        </Button>
        <Button onClick={onConfirm} className="flex-1">
          Confirmar
        </Button>
      </CardFooter>
    </Card>
  );
}
