'use client';

import { useState } from 'react';
import { CheckCircle2, CreditCard } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCurrency } from '@/hooks/use-currency';
import { subtotalsByCard, type CardSubtotal } from '@/lib/cards';
import type { Card, CreditInstallment, CreditPurchase } from '@/types/database';

export type InstallmentWithPurchase = CreditInstallment & { credit_purchase: CreditPurchase };

interface PayMonthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Unpaid installments with their purchase. */
  installments: InstallmentWithPurchase[];
  cards: Card[];
  onPayInstallments: (installmentIds: string[]) => Promise<void>;
}

const formatMonth = (month: string): string => format(parseISO(`${month}-01`), 'MMMM yyyy', { locale: es });

/**
 * "Pagar mes completo": pays every unpaid installment due in the chosen month at once, with the
 * per-card subtotals. Defaults to the oldest month with something unpaid.
 */
export function PayMonthDialog({ open, onOpenChange, installments, cards, onPayInstallments }: PayMonthDialogProps) {
  const { baseCurrency, format: formatCurrency } = useCurrency();
  const [selectedMonth, setSelectedMonth] = useState('');
  const [payingMonth, setPayingMonth] = useState(false);

  // Shows the original amount, plus the base equivalent when the currency differs.
  const formatInstallment = (inst: CreditInstallment): string =>
    inst.currency === baseCurrency
      ? formatCurrency(inst.amount)
      : `${formatCurrency(inst.original_amount, inst.currency)} (≈ ${formatCurrency(inst.amount)})`;

  // Unpaid installments grouped by due month ("yyyy-MM"), oldest month first
  const installmentsByMonth = installments
    .filter((inst) => !inst.paid)
    .reduce((acc, inst) => {
      const month = inst.due_date.slice(0, 7);
      if (!acc[month]) acc[month] = [];
      acc[month].push(inst);
      return acc;
    }, {} as Record<string, InstallmentWithPurchase[]>);
  const months = Object.keys(installmentsByMonth).sort();
  const activeMonth = months.includes(selectedMonth) ? selectedMonth : (months[0] ?? '');
  const monthInstallments = installmentsByMonth[activeMonth] ?? [];
  const monthTotal = monthInstallments.reduce((sum, inst) => sum + inst.amount, 0);
  const monthSubtotals: CardSubtotal[] = subtotalsByCard(
    monthInstallments.map((inst) => ({ cardId: inst.credit_purchase.card_id, amount: inst.amount })),
    cards
  );
  const showCardSubtotals: boolean = monthSubtotals.some((subtotal: CardSubtotal) => subtotal.cardId !== null);

  const handlePayMonth = async (): Promise<void> => {
    if (monthInstallments.length === 0) return;
    setPayingMonth(true);
    try {
      await onPayInstallments(monthInstallments.map((inst) => inst.id));
      setSelectedMonth('');
      onOpenChange(false);
    } finally {
      setPayingMonth(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!payingMonth) onOpenChange(next); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pagar mes completo</DialogTitle>
          <DialogDescription>
            Paga de una vez todas las cuotas pendientes que vencen en el mes elegido. Se creará automáticamente la
            transacción de cada cuota en tu historial.
          </DialogDescription>
        </DialogHeader>

        <div className='space-y-2'>
          <Label htmlFor='month-select'>Mes</Label>
          <Select value={activeMonth} onValueChange={setSelectedMonth}>
            <SelectTrigger id='month-select'>
              <SelectValue placeholder='Elige el mes' />
            </SelectTrigger>
            <SelectContent>
              {months.map((month) => (
                <SelectItem key={month} value={month}>
                  <span className='capitalize'>{formatMonth(month)}</span>
                  {' '}({installmentsByMonth[month].length} cuotas)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {monthInstallments.length > 0 && (
          <ul className='divide-y text-sm'>
            {monthInstallments.map((inst) => (
              <li key={inst.id} className='flex min-h-11 items-center justify-between gap-3 py-2'>
                <span className='min-w-0 truncate text-foreground'>
                  {inst.credit_purchase.description} — Cuota {inst.installment_number}/{inst.credit_purchase.installments}
                </span>
                <span className='shrink-0 text-foreground tabular-nums'>{formatInstallment(inst)}</span>
              </li>
            ))}
            {showCardSubtotals &&
              monthSubtotals.map((subtotal: CardSubtotal) => (
                <li
                  key={subtotal.cardId ?? 'no-card'}
                  className='flex items-center justify-between gap-3 py-2 text-muted-foreground'
                >
                  <span className='flex min-w-0 items-center gap-2'>
                    <CreditCard className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
                    <span className='break-words'>{subtotal.label}</span>
                  </span>
                  <span className='shrink-0 tabular-nums'>{formatCurrency(subtotal.amount)}</span>
                </li>
              ))}
            <li className='flex items-center justify-between gap-3 pt-3 text-title-sm text-foreground'>
              <span>Total</span>
              <span className='tabular-nums'>{formatCurrency(monthTotal)}</span>
            </li>
          </ul>
        )}

        <Button
          onClick={handlePayMonth}
          disabled={monthInstallments.length === 0 || payingMonth}
          size='lg'
          className='w-full'
        >
          <CheckCircle2 className='h-4 w-4' aria-hidden='true' />
          {payingMonth
            ? 'Pagando...'
            : `Pagar ${monthInstallments.length} cuotas de ${activeMonth ? formatMonth(activeMonth) : ''}`}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
