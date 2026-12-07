'use client';

import type { CreditPurchasePayload } from '@/types/agent';
import type { Card as CreditCard } from '@/types/database';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCurrency } from '@/hooks/use-currency';
import { useCards } from '@/hooks/use-cards';
import { formatCardLabel } from '@/lib/cards';

const NO_CARD_VALUE = 'none';

interface ConfirmCreditPurchaseProps {
  payload: CreditPurchasePayload;
  onCardChange: (cardId: string | null) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmCreditPurchase({ payload, onCardChange, onConfirm, onCancel }: ConfirmCreditPurchaseProps) {
  const { format: formatCurrency } = useCurrency();
  const { cards, loading: cardsLoading } = useCards();
  const monthlyAmount = Math.ceil((payload.totalAmount / payload.installments) * 100) / 100;

  const handleCardChange = (value: string): void => {
    onCardChange(value === NO_CARD_VALUE ? null : value);
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Confirmar Compra en Cuotas</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Descripción:</span>
          <span className="min-w-0 break-words text-right font-semibold">{payload.description}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Categoría:</span>
          <span className="min-w-0 break-words text-right">{payload.category}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Total:</span>
          <span className="text-right font-semibold tabular-nums text-foreground">{formatCurrency(payload.totalAmount)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Cuotas:</span>
          <span className="text-right tabular-nums">{payload.installments} cuotas de {formatCurrency(monthlyAmount)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-muted-foreground">Inicio:</span>
          <span className="text-right tabular-nums">{payload.startDate}</span>
        </div>
        <div className="space-y-1 pt-1">
          <Label htmlFor="agent-credit-card" className="font-normal text-muted-foreground">
            Tarjeta:
          </Label>
          <Select value={payload.cardId ?? NO_CARD_VALUE} onValueChange={handleCardChange} disabled={cardsLoading}>
            <SelectTrigger id="agent-credit-card">
              <SelectValue placeholder="Sin tarjeta" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_CARD_VALUE}>Sin tarjeta</SelectItem>
              {cards.map((card: CreditCard) => (
                <SelectItem key={card.id} value={card.id}>
                  {formatCardLabel(card)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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
