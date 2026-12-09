'use client';

import { localDateOf } from '@/lib/dates/local-time';
import { useState, type MouseEvent } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { RateInput, type RateInputValue } from '@/components/currency/rate-input';
import { useCurrency } from '@/hooks/use-currency';
import { buildMoneyFields, type MoneyFields } from '@/lib/currency/money';
import { parseDecimal } from '@/lib/currency/money-input';
import { toast } from 'sonner';

/** The card installment to pay; a "Cuotas del mes" row already has this shape. */
export interface PayInstallmentTarget {
  installmentId: string;
  description: string;
  installmentNumber: number;
  installmentsCount: number;
  originalAmount: number;
  currency: string;
}

interface PayInstallmentDialogProps {
  target: PayInstallmentTarget | null;
  onClose: () => void;
  /** `money` is only set for a foreign-currency installment, with the rate the user confirmed. */
  onPay: (installmentId: string, money?: MoneyFields) => void;
}

const EMPTY_RATE: RateInputValue = { rate: '', rateSource: 'auto' };

/** Confirms paying one card installment; a foreign-currency installment needs a valid rate. */
export function PayInstallmentDialog({ target, onClose, onPay }: PayInstallmentDialogProps) {
  const { baseCurrency, format: formatCurrency } = useCurrency();
  const [payRate, setPayRate] = useState<RateInputValue>(EMPTY_RATE);
  const today = localDateOf(new Date());

  const close = (): void => {
    setPayRate(EMPTY_RATE);
    onClose();
  };

  const handleConfirm = (event: MouseEvent<HTMLButtonElement>): void => {
    if (!target) return;

    let money: MoneyFields | undefined;
    if (target.currency !== baseCurrency) {
      const rate = parseDecimal(payRate.rate);
      if (!Number.isFinite(rate) || rate <= 0) {
        event.preventDefault();
        toast.error('Ingresá una cotización válida para registrar el pago');
        return;
      }
      money = buildMoneyFields({
        originalAmount: target.originalAmount,
        currency: target.currency,
        base: baseCurrency,
        rate,
        source: payRate.rateSource,
      });
    }

    onPay(target.installmentId, money);
    close();
  };

  return (
    <AlertDialog open={target !== null} onOpenChange={(open) => { if (!open) close(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Pagar cuota</AlertDialogTitle>
          <AlertDialogDescription>
            {target && (
              <>
                Vas a pagar la cuota {target.installmentNumber} de {target.installmentsCount} de{' '}
                <strong>{target.description}</strong> por{' '}
                <strong className='tabular-nums'>{formatCurrency(target.originalAmount, target.currency)}</strong>.
                {' '}Se creará automáticamente la transacción en tu historial.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {target && (
          <RateInput
            currency={target.currency}
            value={payRate}
            onChange={setPayRate}
            date={today}
            amount={target.originalAmount}
            idPrefix='pay-installment'
          />
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={handleConfirm}>Marcar como pagada</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
