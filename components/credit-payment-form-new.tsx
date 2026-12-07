'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '@/components/ui/card';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { CheckCircle2, Calendar, CreditCard, Info } from 'lucide-react';
import type { CreditInstallment, CreditPurchase } from '@/types/database';
import { RateInput, type RateInputValue } from '@/components/currency/rate-input';
import { useCurrency } from '@/hooks/use-currency';
import { buildMoneyFields, type MoneyFields } from '@/lib/currency/money';
import { parseDecimal } from '@/lib/currency/money-input';
import { toast } from 'sonner';
import { useLiveCards } from '@/components/card-form';
import { subtotalsByCard, type CardSubtotal } from '@/lib/cards';

type CreditInstallmentWithPurchase = CreditInstallment & {
  credit_purchase: CreditPurchase;
};

interface CreditPaymentFormProps {
  installments: CreditInstallmentWithPurchase[];
  /** `money` is only set when the user edited the rate of a foreign-currency installment. */
  onPayInstallment: (installmentId: string, money?: MoneyFields) => void;
  onPayInstallments: (installmentIds: string[]) => Promise<void>;
}

export function CreditPaymentFormNew({ installments, onPayInstallment, onPayInstallments }: CreditPaymentFormProps) {
  const [selectedInstallment, setSelectedInstallment] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [payingMonth, setPayingMonth] = useState(false);
  const [payRate, setPayRate] = useState<RateInputValue>({ rate: '', rateSource: 'auto' });
  const { baseCurrency, format: formatCurrency } = useCurrency();
  const today = new Date().toISOString().split('T')[0];

  // Shows the original amount, plus the base equivalent when the currency differs.
  const formatInstallment = (inst: CreditInstallment): string =>
    inst.currency === baseCurrency
      ? formatCurrency(inst.amount)
      : `${formatCurrency(inst.original_amount, inst.currency)} (≈ ${formatCurrency(inst.amount)})`;

  // Filter only unpaid installments
  const unpaidInstallments = installments.filter((inst) => !inst.paid);

  // Unpaid installments grouped by due month ("yyyy-MM"), oldest month first
  const installmentsByMonth = unpaidInstallments.reduce((acc, inst) => {
    const month = inst.due_date.slice(0, 7);
    if (!acc[month]) acc[month] = [];
    acc[month].push(inst);
    return acc;
  }, {} as Record<string, CreditInstallmentWithPurchase[]>);
  const months = Object.keys(installmentsByMonth).sort();
  const activeMonth = months.includes(selectedMonth) ? selectedMonth : (months[0] ?? '');
  const monthInstallments = installmentsByMonth[activeMonth] ?? [];
  const monthTotal = monthInstallments.reduce((sum, inst) => sum + inst.amount, 0);
  const { cards } = useLiveCards();
  const monthSubtotals: CardSubtotal[] = subtotalsByCard(
    monthInstallments.map((inst) => ({ cardId: inst.credit_purchase.card_id, amount: inst.amount })),
    cards,
  );
  const showCardSubtotals: boolean = monthSubtotals.some((subtotal: CardSubtotal) => subtotal.cardId !== null);

  const formatMonth = (month: string): string =>
    format(parseISO(`${month}-01`), 'MMMM yyyy', { locale: es });

  const handlePayMonth = async (): Promise<void> => {
    if (monthInstallments.length === 0) return;
    setPayingMonth(true);
    try {
      await onPayInstallments(monthInstallments.map((inst) => inst.id));
      setSelectedMonth('');
    } finally {
      setPayingMonth(false);
    }
  };

  // Group installments by purchase
  const groupedInstallments = unpaidInstallments.reduce((acc, installment) => {
    const purchaseId = installment.credit_purchase_id;
    if (!acc[purchaseId]) {
      acc[purchaseId] = {
        purchase: installment.credit_purchase,
        installments: [],
      };
    }
    acc[purchaseId].installments.push(installment);
    return acc;
  }, {} as Record<string, { purchase: CreditInstallmentWithPurchase['credit_purchase']; installments: CreditInstallmentWithPurchase[] }>);

  const selectedInstallmentData = unpaidInstallments.find(
    (inst) => inst.id === selectedInstallment
  );

  const handlePayment = () => {
    if (!selectedInstallmentData) return;

    let money: MoneyFields | undefined;
    if (selectedInstallmentData.currency !== baseCurrency) {
      const rate = parseDecimal(payRate.rate);
      if (!Number.isFinite(rate) || rate <= 0) {
        toast.error('Ingresá una cotización válida para registrar el pago');
        return;
      }
      money = buildMoneyFields({
        originalAmount: selectedInstallmentData.original_amount,
        currency: selectedInstallmentData.currency,
        base: baseCurrency,
        rate,
        source: payRate.rateSource,
      });
    }

    onPayInstallment(selectedInstallmentData.id, money);
    setSelectedInstallment('');
    setPayRate({ rate: '', rateSource: 'auto' });
  };

  if (unpaidInstallments.length === 0) {
    return (
      <div className='flex flex-col items-center px-4 py-10 text-center'>
        <div className='mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-brand-soft'>
          <CheckCircle2 className='h-8 w-8 text-success' aria-hidden='true' />
        </div>
        <h3 className='mb-1 text-title text-foreground'>
          ¡No hay cuotas pendientes!
        </h3>
        <p className='text-sm text-muted-foreground'>
          Todas tus cuotas están al día
        </p>
      </div>
    );
  }

  return (
    <div className='space-y-6'>
      <div className='flex gap-3 rounded-md bg-muted p-4'>
        <Info className='mt-0.5 h-5 w-5 shrink-0 text-primary' aria-hidden='true' />
        <div className='min-w-0'>
          <h3 className='text-title-sm text-foreground'>
            Registro Manual de Pagos
          </h3>
          <p className='mt-1 text-sm text-muted-foreground'>
            Al marcar una cuota como pagada, se creará automáticamente la transacción en tu historial
          </p>
        </div>
      </div>

      <div className='grid gap-6 lg:grid-cols-2 lg:items-start'>
        <Card className='min-w-0'>
          <CardHeader>
            <h3 className='flex items-center gap-2 text-title text-foreground'>
              <Calendar className='h-4 w-4 text-primary' aria-hidden='true' />
              Pagar mes completo
            </h3>
            <CardDescription>
              Paga de una vez todas las cuotas pendientes que vencen en el mes elegido
            </CardDescription>
          </CardHeader>
          <CardContent className='space-y-4'>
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
          </CardContent>
        </Card>

        <Card className='min-w-0'>
          <CardContent className='space-y-4 pt-4 sm:pt-5'>
            <div className='space-y-2'>
              <Label htmlFor='installment-select'>Selecciona una cuota</Label>
              <Select
                value={selectedInstallment}
                onValueChange={setSelectedInstallment}
              >
                <SelectTrigger id='installment-select'>
                  <SelectValue placeholder='Elige la cuota a pagar' />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(groupedInstallments).map(([purchaseId, data]) => {
                    return (
                      <div key={purchaseId}>
                        <div className='bg-muted px-2 py-1.5 text-label text-muted-foreground'>
                          {data.purchase.description}
                        </div>
                        {data.installments
                          .sort((a, b) => a.installment_number - b.installment_number)
                          .map((installment) => {
                            const isOverdue = new Date(installment.due_date) < new Date();

                            return (
                              <SelectItem key={installment.id} value={installment.id}>
                                <div className='flex items-center justify-between gap-4 w-full'>
                                  <span>
                                    Cuota {installment.installment_number}/{data.purchase.installments}
                                  </span>
                                  <span className='font-semibold tabular-nums'>{formatInstallment(installment)}</span>
                                  <span className={`text-xs tabular-nums ${isOverdue ? 'text-destructive font-semibold' : 'text-muted-foreground'}`}>
                                    {format(new Date(installment.due_date), 'dd/MM/yyyy')}
                                    {isOverdue && ' ⚠️'}
                                  </span>
                                </div>
                              </SelectItem>
                            );
                          })}
                      </div>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {selectedInstallmentData && (
              <div className='space-y-3 rounded-md bg-muted p-4'>
                <div className='flex items-start justify-between gap-3'>
                  <span className='shrink-0 text-sm text-muted-foreground'>
                    Compra:
                  </span>
                  <span className='min-w-0 break-words text-right font-medium text-foreground'>
                    {selectedInstallmentData.credit_purchase.description}
                  </span>
                </div>

                <div className='flex items-center justify-between gap-3'>
                  <span className='flex shrink-0 items-center gap-1 text-sm text-muted-foreground'>
                    <CreditCard className='h-4 w-4' aria-hidden='true' />
                    Cuota:
                  </span>
                  <span className='font-medium text-foreground tabular-nums'>
                    {selectedInstallmentData.installment_number} de {selectedInstallmentData.credit_purchase.installments}
                  </span>
                </div>

                <div className='flex items-center justify-between gap-3'>
                  <span className='flex shrink-0 items-center gap-1 text-sm text-muted-foreground'>
                    <Calendar className='h-4 w-4' aria-hidden='true' />
                    Vencimiento:
                  </span>
                  <span className='text-right font-medium text-foreground'>
                    {format(new Date(selectedInstallmentData.due_date), "dd 'de' MMMM, yyyy", { locale: es })}
                  </span>
                </div>

                <div className='border-t pt-3'>
                  <div className='flex items-center justify-between gap-3'>
                    <span className='shrink-0 text-sm font-semibold text-muted-foreground'>
                      Monto a pagar:
                    </span>
                    <span className='min-w-0 break-words text-right text-headline text-foreground tabular-nums'>
                      {formatCurrency(selectedInstallmentData.original_amount, selectedInstallmentData.currency)}
                    </span>
                  </div>
                </div>

                <div className='text-label text-muted-foreground'>
                  Categoría: {selectedInstallmentData.credit_purchase.category}
                </div>

                <RateInput
                  currency={selectedInstallmentData.currency}
                  value={payRate}
                  onChange={setPayRate}
                  date={today}
                  amount={selectedInstallmentData.original_amount}
                  idPrefix='pay-installment'
                />
              </div>
            )}

            <Button
              onClick={handlePayment}
              disabled={!selectedInstallment}
              size='lg'
              className='w-full'
            >
              <CheckCircle2 className='h-4 w-4' aria-hidden='true' />
              Marcar como Pagada y Crear Transacción
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
