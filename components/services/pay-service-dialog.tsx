'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { AmountWithCurrencyInput } from '@/components/currency/amount-with-currency-input';
import { useCurrency } from '@/hooks/use-currency';
import { moneyInputToFields, type MoneyInputState } from '@/lib/currency/money-input';
import type { MoneyFields } from '@/lib/currency/money';
import type { ServiceWithStatus } from '@/lib/services';
import type { Service } from '@/types/database';

interface PayServiceDialogProps {
  item: ServiceWithStatus;
  open: boolean;
  onClose: () => void;
  onPay: (service: Service, amount: number, money?: MoneyFields) => Promise<void>;
}

/** Confirms a manual service payment with an editable, validated amount before paying it. */
export function PayServiceDialog({ item, open, onClose, onPay }: PayServiceDialogProps): React.JSX.Element {
  const { baseCurrency } = useCurrency();
  const [money, setMoney] = useState<MoneyInputState>({
    amount: item.service.original_amount.toString(),
    currency: item.service.currency === baseCurrency ? null : item.service.currency,
    rate: '',
    rateSource: 'auto',
  });
  const [paying, setPaying] = useState(false);
  const payDate = format(new Date(), 'yyyy-MM-dd');

  const handlePay = async (): Promise<void> => {
    const fields = moneyInputToFields(money, baseCurrency);
    if (!fields || fields.original_amount <= 0) {
      toast.error('Ingresá un monto y una cotización válidos');
      return;
    }
    setPaying(true);
    try {
      // The payment is converted at the pay-date rate (editable above), not the provisional one.
      await onPay(item.service, fields.original_amount, fields);
      onClose();
    } finally {
      setPaying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar pago — {item.service.name}</DialogTitle>
          <DialogDescription>
            Confirmá el monto a pagar. Podés editarlo si el importe real difiere del esperado.
          </DialogDescription>
        </DialogHeader>
        <div className='space-y-4 pt-2'>
          <AmountWithCurrencyInput
            idPrefix='pay'
            value={money}
            onChange={setMoney}
            date={payDate}
            lockCurrency
          />
          <div className='flex gap-3'>
            <Button
              className='flex-1'
              onClick={handlePay}
              disabled={paying || !(Number.parseFloat(money.amount) > 0)}
            >
              Confirmar pago
            </Button>
            <Button variant='ghost' onClick={onClose} disabled={paying}>
              Cancelar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
