'use client';

import type { DeleteTransactionPayload } from '@/types/agent';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useCurrency } from '@/hooks/use-currency';

interface ConfirmDeleteTransactionProps {
  payload: DeleteTransactionPayload;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDeleteTransaction({ payload, onConfirm, onCancel }: ConfirmDeleteTransactionProps) {
  const { format: formatCurrency } = useCurrency();
  const sign = payload.transactionType === 'income' ? '+' : '-';
  const amountColor = payload.transactionType === 'income'
    ? 'text-success'
    : 'text-destructive';

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-destructive">Eliminar Transacción</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Descripción:</span>
          <span className="min-w-0 break-words text-right font-semibold">{payload.description}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Monto:</span>
          <span className={`text-right font-semibold tabular-nums ${amountColor}`}>
            {sign}{formatCurrency(Math.abs(payload.amount))}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Categoría:</span>
          <span className="min-w-0 break-words text-right">{payload.category}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Fecha:</span>
          <span className="text-right tabular-nums">{payload.date}</span>
        </div>
        <p className="mt-1 rounded-md bg-warning-container p-3 text-xs text-warning-on-container">
          Esta acción no se puede deshacer.
        </p>
      </CardContent>
      <CardFooter className="gap-2">
        <Button variant="outline" onClick={onCancel} className="flex-1">
          Cancelar
        </Button>
        <Button
          variant="destructive"
          onClick={onConfirm}
          className="flex-1"
        >
          Eliminar
        </Button>
      </CardFooter>
    </Card>
  );
}
