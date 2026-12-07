'use client';

import type { CreateInvestmentPayload } from '@/types/agent';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useCurrency } from '@/hooks/use-currency';

interface ConfirmInvestmentProps {
  payload: CreateInvestmentPayload;
  onConfirm: () => void;
  onCancel: () => void;
}

const INVESTMENT_TYPE_LABELS: Record<string, string> = {
  plazo_fijo: 'Plazo Fijo',
  fci: 'FCI',
  bonos: 'Bonos',
  acciones: 'Acciones',
  crypto: 'Crypto',
  letras: 'Letras',
  cedears: 'CEDEARs',
  cauciones: 'Cauciones',
  fondos_comunes_inversion: 'Fondos Comunes',
  compra_divisas: 'Compra de Divisas',
};

export function ConfirmInvestment({ payload, onConfirm, onCancel }: ConfirmInvestmentProps) {
  const { format: formatCurrency } = useCurrency();
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Confirmar Inversión</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Tipo:</span>
          <span className="min-w-0 break-words text-right font-semibold">{INVESTMENT_TYPE_LABELS[payload.investmentType] ?? payload.investmentType}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Monto:</span>
          <span className="text-right font-semibold tabular-nums text-foreground">{formatCurrency(payload.amount)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Descripción:</span>
          <span className="min-w-0 break-words text-right">{payload.description}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Fecha:</span>
          <span className="text-right tabular-nums">{payload.startDate}</span>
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
