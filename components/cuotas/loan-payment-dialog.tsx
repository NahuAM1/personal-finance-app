'use client';

import { localDateOf } from '@/lib/dates/local-time';
import { useState } from 'react';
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
import type { Loan, LoanPayment } from '@/types/database';

interface LoanPaymentDialogProps {
  loan: Loan;
  payment: LoanPayment | null;
  onClose: () => void;
  /** `money` is only set for a foreign-currency payment, with the rate the user confirmed. */
  onPay: (paymentId: string, money?: MoneyFields) => void;
}

const EMPTY_RATE: RateInputValue = { rate: '', rateSource: 'auto' };

/** Confirms paying (or collecting) one loan installment; a foreign-currency one needs a valid rate. */
export function LoanPaymentDialog({ loan, payment, onClose, onPay }: LoanPaymentDialogProps) {
  const { baseCurrency, format: formatCurrency } = useCurrency();
  const [payRate, setPayRate] = useState<RateInputValue>(EMPTY_RATE);
  const isPlan = loan.loan_type === 'payment_plan';

  const close = (): void => {
    setPayRate(EMPTY_RATE);
    onClose();
  };

  return (
    <AlertDialog open={payment !== null} onOpenChange={(open) => { if (!open) close(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Confirmar pago</AlertDialogTitle>
          <AlertDialogDescription>
            {payment && (
              <>
                {isPlan ? 'Vas a registrar el pago de la cuota' : 'Vas a registrar el pago'}{' '}
                <strong>
                  {loan.description} - Cuota {payment.payment_number}/{loan.installments_count}
                </strong>{' '}
                por{' '}
                <strong className='tabular-nums'>
                  {formatCurrency(payment.original_amount, payment.currency)}
                </strong>.
                {' '}Se creará una transacción automáticamente.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {payment && (
          <RateInput
            currency={payment.currency}
            value={payRate}
            onChange={setPayRate}
            date={localDateOf(new Date())}
            amount={payment.original_amount}
            idPrefix='pay-loan'
          />
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              if (!payment) return;
              let money: MoneyFields | undefined;
              if (payment.currency !== baseCurrency) {
                const rate = parseDecimal(payRate.rate);
                if (!Number.isFinite(rate) || rate <= 0) {
                  e.preventDefault();
                  toast.error('Ingresá una cotización válida para registrar el pago');
                  return;
                }
                money = buildMoneyFields({
                  originalAmount: payment.original_amount,
                  currency: payment.currency,
                  base: baseCurrency,
                  rate,
                  source: payRate.rateSource,
                });
              }
              onPay(payment.id, money);
              close();
            }}
          >
            Confirmar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
