'use client';

import type React from 'react';
import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AmountWithCurrencyInput } from '@/components/currency/amount-with-currency-input';
import { useMoneyInput } from '@/hooks/use-money-input';
import { useCurrency } from '@/hooks/use-currency';
import { buildMoneyFields, roundAmount } from '@/lib/currency/money';
import { parseDecimal } from '@/lib/currency/money-input';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import type { Loan, LoanPayment, OmitNew } from '@/types/database';

export interface NewLoanData {
  loan: OmitNew<Loan, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'transaction_id'>;
  payments: OmitNew<LoanPayment, 'id' | 'loan_id' | 'created_at' | 'updated_at'>[];
}

interface NewLoanFormProps {
  isPaymentPlanMode: boolean;
  onSubmit: (data: NewLoanData) => void;
}

interface NewLoanFormState {
  loanType: 'given' | 'received' | 'payment_plan' | '';
  counterpartyName: string;
  description: string;
  interestRate: string;
  paymentMode: 'single' | 'installments' | '';
  installmentsCount: string;
  startDate: string;
  dueDate: string;
}

const initialFormState: NewLoanFormState = {
  loanType: '',
  counterpartyName: '',
  description: '',
  interestRate: '0',
  paymentMode: '',
  installmentsCount: '1',
  startDate: new Date().toISOString().split('T')[0],
  dueDate: '',
};

/** Form of a new loan or payment plan; builds the monthly payment schedule on submit. */
export function NewLoanForm({ isPaymentPlanMode, onSubmit }: NewLoanFormProps) {
  const defaultFormState: NewLoanFormState = isPaymentPlanMode
    ? { ...initialFormState, loanType: 'payment_plan', paymentMode: 'installments' }
    : initialFormState;

  const [form, setForm] = useState<NewLoanFormState>(defaultFormState);
  const { state: principalMoney, setState: setPrincipalMoney, reset: resetPrincipal, baseCurrency } = useMoneyInput();
  const { format: formatCurrency } = useCurrency();
  const loanCurrency = principalMoney.currency ?? baseCurrency;

  // Totals are computed in the loan currency; base amounts use the loan rate on submit.
  const totalAmount = useMemo(() => {
    const principal = parseDecimal(principalMoney.amount) || 0;
    const rate = Number.parseFloat(form.interestRate) || 0;
    return principal * (1 + rate / 100);
  }, [principalMoney.amount, form.interestRate]);

  const paymentPerInstallment = useMemo(() => {
    const count = Number.parseInt(form.installmentsCount) || 1;
    return totalAmount / count;
  }, [totalAmount, form.installmentsCount]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!form.loanType || !form.counterpartyName || !principalMoney.amount || !form.paymentMode) return;

    const rateValue = parseDecimal(principalMoney.rate);
    if (loanCurrency !== baseCurrency && !(Number.isFinite(rateValue) && rateValue > 0)) {
      toast.error('Ingresá una cotización válida');
      return;
    }
    const rateInput = loanCurrency === baseCurrency ? 1 : rateValue;
    const buildMoney = (originalAmount: number) =>
      buildMoneyFields({
        originalAmount,
        currency: loanCurrency,
        base: baseCurrency,
        rate: rateInput,
        source: principalMoney.rateSource,
      });

    const loanType = form.loanType as 'given' | 'received' | 'payment_plan';
    const paymentMode = form.paymentMode as 'single' | 'installments';
    const installmentsCount = paymentMode === 'installments' ? Number.parseInt(form.installmentsCount) || 1 : 1;

    const totalMoney = buildMoney(roundAmount(totalAmount));
    const loanData: NewLoanData['loan'] = {
      loan_type: loanType,
      counterparty_name: form.counterpartyName,
      description: form.description,
      principal_amount: buildMoney(parseDecimal(principalMoney.amount)).amount,
      interest_rate: Number.parseFloat(form.interestRate) || 0,
      total_amount: totalMoney.amount,
      currency: totalMoney.currency,
      original_amount: totalMoney.original_amount,
      exchange_rate: totalMoney.exchange_rate,
      rate_source: totalMoney.rate_source,
      base_currency: totalMoney.base_currency,
      payment_mode: paymentMode,
      installments_count: installmentsCount,
      status: 'active',
      start_date: form.startDate,
      due_date: form.dueDate || null,
    };

    // Generate payment schedule
    const payments: NewLoanData['payments'] = [];
    const startDate = new Date(form.startDate);

    for (let i = 1; i <= installmentsCount; i++) {
      const paymentDueDate = new Date(startDate);
      paymentDueDate.setMonth(paymentDueDate.getMonth() + i);

      payments.push({
        payment_number: i,
        due_date: paymentDueDate.toISOString().split('T')[0],
        ...buildMoney(roundAmount(paymentPerInstallment)),
        paid: false,
        paid_date: null,
        transaction_id: null,
      });
    }

    onSubmit({ loan: loanData, payments });
    setForm(defaultFormState);
    resetPrincipal();
  };

  return (
    <form onSubmit={handleSubmit} className='grid gap-4 md:grid-cols-2'>
      {!isPaymentPlanMode && (
        <div className='min-w-0 space-y-2'>
          <Label>Tipo de Prestamo</Label>
          <Select
            value={form.loanType}
            onValueChange={(value) => setForm({ ...form, loanType: value as 'given' | 'received' })}
            required
          >
            <SelectTrigger>
              <SelectValue placeholder='Selecciona el tipo' />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='given'>
                <div className='flex items-center gap-2'>
                  <ArrowUpRight className='h-4 w-4 text-success' />
                  Prestado (di plata)
                </div>
              </SelectItem>
              <SelectItem value='received'>
                <div className='flex items-center gap-2'>
                  <ArrowDownLeft className='h-4 w-4 text-foreground' />
                  Recibido (me prestaron)
                </div>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      <div className='min-w-0 space-y-2'>
        <Label htmlFor='counterparty'>
          {isPaymentPlanMode
            ? 'Vendedor / Institución'
            : form.loanType === 'given' ? 'A quien le prestas' : form.loanType === 'received' ? 'Quien te presta' : 'Contraparte'}
        </Label>
        <Input
          id='counterparty'
          placeholder={isPaymentPlanMode ? 'ej. Concesionaria, Banco, Tienda' : 'Nombre de la persona'}
          value={form.counterpartyName}
          onChange={(e) => setForm({ ...form, counterpartyName: e.target.value })}
          required
        />
      </div>

      <div className={cn('min-w-0 space-y-2', !isPaymentPlanMode && 'md:col-span-2')}>
        <Label htmlFor='loan-description'>Descripcion</Label>
        <Input
          id='loan-description'
          placeholder='ej. Para arreglo del auto'
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          required
        />
      </div>

      <div className='grid min-w-0 gap-4 md:col-span-2 md:grid-cols-2'>
        <AmountWithCurrencyInput
          idPrefix='principal'
          label='Monto Principal'
          value={principalMoney}
          onChange={setPrincipalMoney}
          date={form.startDate}
        />

        <div className='min-w-0 space-y-2'>
          <Label htmlFor='interest-rate'>Tasa de Interes (%)</Label>
          <NumericInput
            id='interest-rate'
            placeholder='0'
            value={form.interestRate}
            onChange={(e) => setForm({ ...form, interestRate: e.target.value })}
            min={0}
            autoComplete='off'
            className='tabular-nums'
          />
        </div>
      </div>

      {totalAmount > 0 && (
        <div className='flex items-center justify-between gap-3 rounded-md bg-muted px-4 py-3 md:col-span-2'>
          <span className='text-sm text-muted-foreground'>Monto Total (con interes):</span>
          <span className='text-title tabular-nums text-foreground'>
            {formatCurrency(roundAmount(totalAmount), loanCurrency)}
          </span>
        </div>
      )}

      {!isPaymentPlanMode && (
        <div className='min-w-0 space-y-2'>
          <Label>Modo de Pago</Label>
          <Select
            value={form.paymentMode}
            onValueChange={(value) => setForm({ ...form, paymentMode: value as 'single' | 'installments' })}
            required
          >
            <SelectTrigger>
              <SelectValue placeholder='Selecciona el modo de pago' />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='single'>Pago Unico</SelectItem>
              <SelectItem value='installments'>En Cuotas</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {(form.paymentMode === 'installments' || isPaymentPlanMode) && (
        <div className={cn('min-w-0 space-y-2', isPaymentPlanMode && 'md:col-span-2')}>
          <Label htmlFor='installments-count'>Cantidad de Cuotas</Label>
          {isPaymentPlanMode && (
            <div className='flex flex-wrap gap-2 pb-1'>
              {[12, 24, 36, 48, 60].map((count) => {
                const isSelected = form.installmentsCount === String(count);
                return (
                  <Button
                    key={count}
                    type='button'
                    variant={isSelected ? 'secondary' : 'outline'}
                    size='sm'
                    className={cn(
                      'h-9 rounded-full px-3 text-label',
                      !isSelected && 'border-border text-foreground hover:bg-muted'
                    )}
                    onClick={() => setForm({ ...form, installmentsCount: String(count) })}
                  >
                    {count} cuotas
                  </Button>
                );
              })}
            </div>
          )}
          <NumericInput
            decimals={false}
            id='installments-count'
            placeholder='1'
            value={form.installmentsCount}
            onChange={(e) => setForm({ ...form, installmentsCount: e.target.value })}
            required
            min={2}
            autoComplete='off'
            className='tabular-nums'
          />
          {paymentPerInstallment > 0 && (
            <p className='text-sm text-muted-foreground tabular-nums'>
              Cuota mensual: {formatCurrency(roundAmount(paymentPerInstallment), loanCurrency)}
            </p>
          )}
        </div>
      )}

      <div className='grid min-w-0 gap-4 md:col-span-2 md:grid-cols-2'>
        <div className='min-w-0 space-y-2'>
          <Label htmlFor='start-date'>Fecha de Inicio</Label>
          <Input
            id='start-date'
            type='date'
            value={form.startDate}
            onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            required
          />
        </div>

        <div className='min-w-0 space-y-2'>
          <Label htmlFor='due-date'>Fecha de Vencimiento (opcional)</Label>
          <Input
            id='due-date'
            type='date'
            value={form.dueDate}
            onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
          />
        </div>
      </div>

      <Button
        type='submit'
        size='lg'
        className='w-full md:col-span-2'
        disabled={!form.loanType || !form.counterpartyName || !principalMoney.amount || !form.paymentMode}
      >
        {isPaymentPlanMode ? 'Registrar Plan de Pago' : 'Registrar Prestamo'}
      </Button>
    </form>
  );
}
