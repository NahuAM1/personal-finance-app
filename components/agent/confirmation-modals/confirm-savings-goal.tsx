'use client';

import type { CreateSavingsGoalPayload } from '@/types/agent';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useCurrency } from '@/hooks/use-currency';

interface ConfirmSavingsGoalProps {
  payload: CreateSavingsGoalPayload;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmSavingsGoal({ payload, onConfirm, onCancel }: ConfirmSavingsGoalProps) {
  const { format: formatCurrency } = useCurrency();
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Confirmar Meta de Ahorro</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Nombre:</span>
          <span className="min-w-0 break-words text-right font-semibold">{payload.name}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Objetivo:</span>
          <span className="text-right font-semibold tabular-nums">{formatCurrency(payload.targetAmount)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Fecha límite:</span>
          <span className="text-right tabular-nums">{payload.deadline}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Categoría:</span>
          <span className="min-w-0 break-words text-right">{payload.category}</span>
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
