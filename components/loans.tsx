'use client';

import type React from 'react';
import { useState, useMemo } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import {
  ArrowLeftRight,
  ArrowUpRight,
  ArrowDownLeft,
  Calendar,
  Trash2,
  CheckCircle2,
  DollarSign,
  Pencil,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import type { Loan, LoanPayment, OmitNew } from '@/types/database';
import type { LoanEditableFields, LoanRateOverride } from '@/lib/database-api';
import { AmountWithCurrencyInput } from '@/components/currency/amount-with-currency-input';
import { RateInput, type RateInputValue } from '@/components/currency/rate-input';
import { useMoneyInput } from '@/hooks/use-money-input';
import { useCurrency } from '@/hooks/use-currency';
import { buildMoneyFields, roundAmount, type MoneyFields } from '@/lib/currency/money';
import { parseDecimal } from '@/lib/currency/money-input';
import { toast } from 'sonner';
import { EditLoanDialog, EditLoanPaymentDialog } from '@/components/loan-edit-dialogs';
import { OriginalAmount } from '@/components/currency/original-amount';
import { cn } from '@/lib/utils';

interface LoansProps {
  loans: Loan[];
  loanPayments: LoanPayment[];
  onAddLoan: (data: {
    loan: OmitNew<Loan, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'transaction_id'>;
    payments: OmitNew<LoanPayment, 'id' | 'loan_id' | 'created_at' | 'updated_at'>[];
  }) => void;
  /** `money` is only set when the user edited the rate of a foreign-currency payment. */
  onPayLoanPayment: (paymentId: string, money?: MoneyFields) => void;
  onDeleteLoan: (loanId: string) => void;
  onUpdateLoan: (loanId: string, fields: LoanEditableFields, rate?: LoanRateOverride) => Promise<void>;
  onUpdateLoanPayment: (paymentId: string, fields: Pick<LoanPayment, 'amount' | 'due_date'>) => Promise<void>;
  mode?: 'loans' | 'payment_plans';
}

interface NewLoanForm {
  loanType: 'given' | 'received' | 'payment_plan' | '';
  counterpartyName: string;
  description: string;
  interestRate: string;
  paymentMode: 'single' | 'installments' | '';
  installmentsCount: string;
  startDate: string;
  dueDate: string;
}

const initialFormState: NewLoanForm = {
  loanType: '',
  counterpartyName: '',
  description: '',
  interestRate: '0',
  paymentMode: '',
  installmentsCount: '1',
  startDate: new Date().toISOString().split('T')[0],
  dueDate: '',
};

// Lets the three inner tab labels wrap on narrow phones instead of overflowing.
const tabTriggerClass = 'whitespace-normal px-2 text-center leading-tight sm:whitespace-nowrap sm:px-3';

interface SummaryTileProps {
  label: string;
  value: React.ReactNode;
  valueClassName?: string;
  className?: string;
}

function SummaryTile({ label, value, valueClassName = 'text-foreground', className }: SummaryTileProps): React.JSX.Element {
  return (
    <Card className={cn('min-w-0 p-4', className)}>
      <p className='text-label text-muted-foreground'>{label}</p>
      <p className={cn('mt-1 break-words text-headline-sm tabular-nums lg:text-headline', valueClassName)}>{value}</p>
    </Card>
  );
}

export function Loans({
  loans,
  loanPayments,
  onAddLoan,
  onPayLoanPayment,
  onDeleteLoan,
  onUpdateLoan,
  onUpdateLoanPayment,
  mode = 'loans',
}: LoansProps) {
  const isPaymentPlanMode = mode === 'payment_plans';

  const filteredLoans = useMemo(() => {
    return isPaymentPlanMode
      ? loans.filter(l => l.loan_type === 'payment_plan')
      : loans.filter(l => l.loan_type !== 'payment_plan');
  }, [loans, isPaymentPlanMode]);

  const filteredLoanIds = useMemo(() => new Set(filteredLoans.map(l => l.id)), [filteredLoans]);

  const filteredPayments = useMemo(() => {
    return loanPayments.filter(p => filteredLoanIds.has(p.loan_id));
  }, [loanPayments, filteredLoanIds]);

  const defaultFormState: NewLoanForm = isPaymentPlanMode
    ? { ...initialFormState, loanType: 'payment_plan', paymentMode: 'installments' }
    : initialFormState;

  const [form, setForm] = useState<NewLoanForm>(defaultFormState);
  const { state: principalMoney, setState: setPrincipalMoney, reset: resetPrincipal, baseCurrency } = useMoneyInput();
  const { format: formatCurrency } = useCurrency();
  const [payRate, setPayRate] = useState<RateInputValue>({ rate: '', rateSource: 'auto' });
  const loanCurrency = principalMoney.currency ?? baseCurrency;
  const [confirmPayment, setConfirmPayment] = useState<(LoanPayment & { loan: Loan }) | null>(null);
  const [editingLoan, setEditingLoan] = useState<Loan | null>(null);
  const [editingPayment, setEditingPayment] = useState<(LoanPayment & { loan: Loan }) | null>(null);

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

  const unpaidPayments = useMemo(() => {
    return filteredPayments
      .filter(p => !p.paid)
      .map(p => {
        const loan = filteredLoans.find(l => l.id === p.loan_id);
        return loan ? { ...p, loan } : null;
      })
      .filter((p): p is LoanPayment & { loan: Loan } => p !== null)
      .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
  }, [filteredPayments, filteredLoans]);

  const paidPayments = useMemo(() => {
    return filteredPayments
      .filter(p => p.paid)
      .map(p => {
        const loan = filteredLoans.find(l => l.id === p.loan_id);
        return loan ? { ...p, loan } : null;
      })
      .filter((p): p is LoanPayment & { loan: Loan } => p !== null)
      .sort((a, b) => new Date(b.due_date).getTime() - new Date(a.due_date).getTime());
  }, [filteredPayments, filteredLoans]);

  const activeLoansGiven = filteredLoans.filter(l => l.loan_type === 'given' && l.status === 'active');
  const activeLoansReceived = filteredLoans.filter(l => l.loan_type === 'received' && l.status === 'active');
  const activePaymentPlans = filteredLoans.filter(l => l.loan_type === 'payment_plan' && l.status === 'active');
  const totalGiven = activeLoansGiven.reduce((sum, l) => sum + l.total_amount, 0);
  const totalReceived = activeLoansReceived.reduce((sum, l) => sum + l.total_amount, 0);
  const totalPaymentPlans = activePaymentPlans.reduce((sum, l) => sum + l.total_amount, 0);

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
    const loanData: OmitNew<Loan, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'transaction_id'> = {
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
    const payments: OmitNew<LoanPayment, 'id' | 'loan_id' | 'created_at' | 'updated_at'>[] = [];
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

    onAddLoan({ loan: loanData, payments });
    setForm(defaultFormState);
    resetPrincipal();
  };

  const getPaidCount = (loanId: string): number => {
    return filteredPayments.filter(p => p.loan_id === loanId && p.paid).length;
  };

  const getPaidAmount = (loanId: string): number => {
    return filteredPayments.filter(p => p.loan_id === loanId && p.paid).reduce((sum, p) => sum + p.amount, 0);
  };

  return (
    <div className='space-y-6'>
      {filteredLoans.length > 0 && (
        <section className='space-y-3'>
          <h2 className='text-headline-sm text-foreground'>
            {isPaymentPlanMode ? 'Resumen de Planes de Pago' : 'Resumen de Prestamos'}
          </h2>
          <div className='grid grid-cols-2 gap-3 lg:grid-cols-3'>
            {isPaymentPlanMode ? (
              <>
                <SummaryTile label='Total Comprometido' value={formatCurrency(totalPaymentPlans)} />
                <SummaryTile label='Cuotas Pendientes' value={unpaidPayments.length} />
              </>
            ) : (
              <>
                <SummaryTile
                  label='Prestado (por cobrar)'
                  value={formatCurrency(totalGiven)}
                  valueClassName='text-success'
                />
                <SummaryTile label='Recibido (por pagar)' value={formatCurrency(totalReceived)} />
                <SummaryTile
                  label='Pagos Pendientes'
                  value={unpaidPayments.length}
                  className='col-span-2 lg:col-span-1'
                />
              </>
            )}
          </div>
        </section>
      )}

      <Tabs defaultValue='nuevo' className='space-y-4'>
        <div className='flex items-center justify-center'>
          <TabsList className='grid w-full grid-cols-3 sm:inline-flex sm:w-auto'>
            <TabsTrigger value='nuevo' className={tabTriggerClass}>
              {isPaymentPlanMode ? 'Nuevo Plan' : 'Nuevo Prestamo'}
            </TabsTrigger>
            <TabsTrigger value='pagos' className={tabTriggerClass}>
              {isPaymentPlanMode ? 'Cuotas Pendientes' : 'Pagos Pendientes'}
            </TabsTrigger>
            <TabsTrigger value='ver' className={tabTriggerClass}>
              {isPaymentPlanMode ? 'Mis Planes' : 'Mis Prestamos'}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value='nuevo'>
          <Card>
            <CardHeader>
              <CardTitle>{isPaymentPlanMode ? 'Registrar Nuevo Plan de Pago' : 'Registrar Nuevo Prestamo'}</CardTitle>
              <CardDescription>
                {isPaymentPlanMode
                  ? 'Registra un plan de pago en cuotas (ej. auto, electrodoméstico)'
                  : 'Registra un prestamo dado o recibido para hacer seguimiento'}
              </CardDescription>
            </CardHeader>
            <CardContent>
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
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value='pagos'>
          <Card>
            <CardHeader>
              <CardTitle>{isPaymentPlanMode ? 'Cuotas Pendientes' : 'Pagos Pendientes'}</CardTitle>
              <CardDescription>
                {isPaymentPlanMode
                  ? 'Cuotas pendientes de todos tus planes de pago activos'
                  : 'Cuotas y pagos pendientes de todos tus prestamos activos'}
              </CardDescription>
            </CardHeader>
            <CardContent className='p-0 sm:p-0'>
              {unpaidPayments.length === 0 ? (
                <div className='flex flex-col items-center gap-3 border-t px-4 py-10 text-center'>
                  <div className='flex h-12 w-12 items-center justify-center rounded-full bg-muted'>
                    <CheckCircle2 className='h-6 w-6 text-success' aria-hidden="true" />
                  </div>
                  <p className='text-title text-foreground'>No hay pagos pendientes</p>
                </div>
              ) : (
                <ul className='divide-y border-t'>
                  {unpaidPayments.map((payment) => {
                    const isOverdue = new Date(payment.due_date) < new Date();
                    const isGiven = payment.loan.loan_type === 'given';
                    const isPlan = payment.loan.loan_type === 'payment_plan';

                    return (
                      <li
                        key={payment.id}
                        className='flex min-h-14 flex-wrap items-center gap-x-3 gap-y-3 px-4 py-3 sm:px-5 md:flex-nowrap'
                      >
                        <div className={cn(
                          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                          isPlan ? 'bg-brand-soft text-primary' : isGiven ? 'bg-brand-soft text-success' : 'bg-muted text-foreground'
                        )}>
                          {isPlan ? (
                            <DollarSign className='h-5 w-5' />
                          ) : isGiven ? (
                            <ArrowDownLeft className='h-5 w-5' />
                          ) : (
                            <ArrowUpRight className='h-5 w-5' />
                          )}
                        </div>
                        <div className='min-w-0 flex-1'>
                          <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'>
                            <span className='min-w-0 truncate text-title-sm text-foreground'>
                              {payment.loan.counterparty_name}
                            </span>
                            {!isPlan && (
                              <Badge variant={isGiven ? 'default' : 'secondary'}>
                                {isGiven ? 'Por cobrar' : 'Por pagar'}
                              </Badge>
                            )}
                          </div>
                          <div className='truncate text-label text-muted-foreground'>
                            {payment.loan.description} - Cuota {payment.payment_number}/{payment.loan.installments_count}
                          </div>
                          <div className={cn(
                            'mt-1 flex flex-wrap items-center gap-1 text-label',
                            isOverdue ? 'text-destructive' : 'text-muted-foreground'
                          )}>
                            <Calendar className='h-3 w-3' aria-hidden="true" />
                            Vence: {format(parseISO(payment.due_date), 'dd MMM yyyy', { locale: es })}
                            {isOverdue && <Badge variant='destructive' className='ml-1'>Vencido</Badge>}
                          </div>
                        </div>
                        <span className={cn(
                          'shrink-0 text-right text-title-sm tabular-nums',
                          isGiven ? 'text-success' : isOverdue ? 'text-destructive' : 'text-foreground'
                        )}>
                          {formatCurrency(payment.amount)}
                          <OriginalAmount originalAmount={payment.original_amount} currency={payment.currency} className='text-right' />
                        </span>
                        <div className='flex w-full shrink-0 items-center justify-end gap-2 md:w-auto'>
                          <Button
                            variant='ghost'
                            size='icon'
                            onClick={() => setEditingPayment(payment)}
                            aria-label={`Editar cuota ${payment.payment_number}`}
                          >
                            <Pencil className='h-4 w-4' aria-hidden='true' />
                          </Button>
                          <Button onClick={() => setConfirmPayment(payment)}>
                            {isPlan ? 'Pagar Cuota' : isGiven ? 'Cobrar' : 'Pagar'}
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {paidPayments.length > 0 && (
                <div className='border-t'>
                  <h4 className='px-4 pb-2 pt-4 text-label text-muted-foreground sm:px-5'>Cuotas Pagadas</h4>
                  <ul className='divide-y border-t'>
                    {paidPayments.map((payment) => (
                      <li
                        key={payment.id}
                        className='flex min-h-14 items-center justify-between gap-3 px-4 py-2 sm:px-5'
                      >
                        <div className='flex min-w-0 items-center gap-3'>
                          <div className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
                            <CheckCircle2 className='h-4 w-4' aria-hidden="true" />
                          </div>
                          <div className='min-w-0'>
                            <div className='truncate text-sm text-foreground'>
                              {payment.loan.counterparty_name} - {payment.loan.description}
                            </div>
                            <div className='text-label text-muted-foreground'>
                              Cuota {payment.payment_number}/{payment.loan.installments_count}
                              {payment.paid_date && (
                                <> - Pagada el {format(parseISO(payment.paid_date), 'dd MMM yyyy', { locale: es })}</>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className='flex shrink-0 items-center gap-1'>
                          <span className='text-sm text-muted-foreground tabular-nums'>
                            {formatCurrency(payment.amount)}
                          </span>
                          <Button
                            variant='ghost'
                            size='icon'
                            onClick={() => setEditingPayment(payment)}
                            aria-label={`Editar cuota ${payment.payment_number}`}
                          >
                            <Pencil className='h-3.5 w-3.5' aria-hidden='true' />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value='ver'>
          <div className='space-y-4'>
            {filteredLoans.length === 0 ? (
              <Card>
                <CardContent className='flex flex-col items-center gap-3 py-12 text-center sm:py-12'>
                  <div className='flex h-14 w-14 items-center justify-center rounded-full bg-muted'>
                    <ArrowLeftRight className='h-7 w-7 text-muted-foreground' aria-hidden="true" />
                  </div>
                  <h3 className='text-title text-foreground'>
                    {isPaymentPlanMode ? 'No tienes planes de pago registrados' : 'No tienes prestamos registrados'}
                  </h3>
                  <p className='max-w-md text-sm text-muted-foreground'>
                    {isPaymentPlanMode
                      ? 'Registra planes de pago para hacer seguimiento de tus cuotas mensuales'
                      : 'Registra prestamos dados o recibidos para hacer seguimiento de tus deudas y cobros'}
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className='grid gap-4 md:grid-cols-2'>
                {filteredLoans.map((loan) => {
                  const paidCount = getPaidCount(loan.id);
                  const paidAmount = getPaidAmount(loan.id);
                  const progress = loan.total_amount > 0 ? (paidAmount / loan.total_amount) * 100 : 0;
                  const isGiven = loan.loan_type === 'given';
                  const isPlan = loan.loan_type === 'payment_plan';
                  const isCompleted = loan.status === 'completed';

                  return (
                    <Card key={loan.id} className='min-w-0'>
                      <CardHeader>
                        <div className='flex items-start justify-between gap-3'>
                          <div className='flex min-w-0 items-center gap-3'>
                            <div className={cn(
                              'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                              isPlan ? 'bg-brand-soft text-primary' : isGiven ? 'bg-brand-soft text-success' : 'bg-muted text-foreground'
                            )}>
                              {isPlan ? (
                                <DollarSign className='h-5 w-5' />
                              ) : isGiven ? (
                                <ArrowUpRight className='h-5 w-5' />
                              ) : (
                                <ArrowDownLeft className='h-5 w-5' />
                              )}
                            </div>
                            <div className='min-w-0'>
                              <CardTitle className='truncate'>
                                {loan.counterparty_name}
                              </CardTitle>
                              <CardDescription className='truncate'>{loan.description}</CardDescription>
                            </div>
                          </div>
                          <div className='flex shrink-0 flex-col items-end gap-1'>
                            {!isPlan && (
                              <Badge variant={isGiven ? 'default' : 'secondary'}>
                                {isGiven ? 'Prestado' : 'Recibido'}
                              </Badge>
                            )}
                            {isPlan && (
                              <Badge variant='outline'>
                                Plan de Pago
                              </Badge>
                            )}
                            {isCompleted && (
                              <Badge variant='success'>
                                <CheckCircle2 className='h-3 w-3' />
                                Completado
                              </Badge>
                            )}
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className='space-y-4'>
                        <div className='grid grid-cols-2 gap-3 border-t pt-4'>
                          <div className='min-w-0'>
                            <div className='text-label text-muted-foreground'>Capital</div>
                            <div className='text-title-sm tabular-nums text-foreground'>{formatCurrency(loan.principal_amount)}</div>
                          </div>
                          {loan.interest_rate > 0 && (
                            <div className='min-w-0'>
                              <div className='text-label text-muted-foreground'>Interes</div>
                              <div className='text-title-sm tabular-nums text-foreground'>{loan.interest_rate}%</div>
                            </div>
                          )}
                          <div className='min-w-0'>
                            <div className='text-label text-muted-foreground'>Total</div>
                            <div className={cn('text-title-sm tabular-nums', isGiven ? 'text-success' : 'text-foreground')}>
                              {formatCurrency(loan.total_amount)}
                              <OriginalAmount originalAmount={loan.original_amount} currency={loan.currency} />
                            </div>
                          </div>
                          <div className='min-w-0'>
                            <div className='text-label text-muted-foreground'>Cuotas</div>
                            <div className='text-title-sm tabular-nums text-foreground'>{paidCount}/{loan.installments_count}</div>
                          </div>
                        </div>

                        <div className='space-y-2'>
                          <div className='flex justify-between gap-3 text-sm tabular-nums'>
                            <span className='font-medium text-foreground'>{formatCurrency(paidAmount)}</span>
                            <span className='text-muted-foreground'>{formatCurrency(loan.total_amount)}</span>
                          </div>
                          <Progress value={progress} />
                        </div>

                        <div className='flex flex-wrap items-center justify-between gap-2 text-label text-muted-foreground'>
                          <span className='flex items-center gap-1'>
                            <Calendar className='h-3 w-3' aria-hidden="true" />
                            Inicio: {format(parseISO(loan.start_date), 'dd MMM yyyy', { locale: es })}
                          </span>
                          {loan.due_date && (
                            <span className='flex items-center gap-1'>
                              <Calendar className='h-3 w-3' aria-hidden="true" />
                              Vence: {format(parseISO(loan.due_date), 'dd MMM yyyy', { locale: es })}
                            </span>
                          )}
                        </div>

                        <div className='flex gap-2 border-t pt-3'>
                          <Button
                            variant='ghost'
                            className='flex-1'
                            onClick={() => setEditingLoan(loan)}
                          >
                            <Pencil className='h-4 w-4' aria-hidden='true' />
                            Editar
                          </Button>
                          {!isCompleted && (
                            <Button
                              variant='ghost'
                              className='flex-1 text-destructive hover:bg-error-container hover:text-error-on-container'
                              onClick={() => onDeleteLoan(loan.id)}
                            >
                              <Trash2 className='h-4 w-4' aria-hidden="true" />
                              Eliminar
                            </Button>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <AlertDialog open={confirmPayment !== null} onOpenChange={(open) => { if (!open) setConfirmPayment(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar pago</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmPayment && (
                <>
                  {isPaymentPlanMode ? 'Vas a registrar el pago de la cuota' : 'Vas a registrar el pago'}{' '}
                  <strong>
                    {confirmPayment.loan.description} - Cuota {confirmPayment.payment_number}/{confirmPayment.loan.installments_count}
                  </strong>{' '}
                  por{' '}
                  <strong className='tabular-nums'>
                    {formatCurrency(confirmPayment.original_amount, confirmPayment.currency)}
                  </strong>.
                  {' '}Se creará una transacción automáticamente.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {confirmPayment && (
            <RateInput
              currency={confirmPayment.currency}
              value={payRate}
              onChange={setPayRate}
              date={new Date().toISOString().split('T')[0]}
              amount={confirmPayment.original_amount}
              idPrefix='pay-loan'
            />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                if (!confirmPayment) return;
                let money: MoneyFields | undefined;
                if (confirmPayment.currency !== baseCurrency) {
                  const rate = parseDecimal(payRate.rate);
                  if (!Number.isFinite(rate) || rate <= 0) {
                    e.preventDefault();
                    toast.error('Ingresá una cotización válida para registrar el pago');
                    return;
                  }
                  money = buildMoneyFields({
                    originalAmount: confirmPayment.original_amount,
                    currency: confirmPayment.currency,
                    base: baseCurrency,
                    rate,
                    source: payRate.rateSource,
                  });
                }
                onPayLoanPayment(confirmPayment.id, money);
                setConfirmPayment(null);
                setPayRate({ rate: '', rateSource: 'auto' });
              }}
            >
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {editingLoan && (
        <EditLoanDialog
          loan={editingLoan}
          onClose={() => setEditingLoan(null)}
          onSave={onUpdateLoan}
        />
      )}

      {editingPayment && (
        <EditLoanPaymentDialog
          payment={editingPayment}
          onClose={() => setEditingPayment(null)}
          onSave={onUpdateLoanPayment}
        />
      )}
    </div>
  );
}
