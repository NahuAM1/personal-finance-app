'use client';

import type { SavingsDepositPayload } from '@/types/agent';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { useCurrency } from '@/hooks/use-currency';

interface ConfirmSavingsDepositProps {
  payload: SavingsDepositPayload;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmSavingsDeposit({ payload, onConfirm, onCancel }: ConfirmSavingsDepositProps) {
  const { format: formatCurrency } = useCurrency();
  const progress = Math.min(100, payload.progressPercent);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Depositar en Meta de Ahorro</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Meta:</span>
          <span className="min-w-0 break-words text-right font-semibold">{payload.goalName}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Depósito:</span>
          <span className="text-right font-semibold tabular-nums text-success">
            +{formatCurrency(payload.depositAmount)}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Nuevo total:</span>
          <span className="text-right font-semibold tabular-nums">{formatCurrency(payload.newTotal)}</span>
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-label text-muted-foreground">
            <span>Progreso</span>
            <span className="tabular-nums">{progress}%</span>
          </div>
          <Progress value={progress} />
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
