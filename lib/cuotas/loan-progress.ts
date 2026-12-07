import type { Loan, LoanPayment } from '@/types/database';

/** Préstamos lists given and received loans; Planes de pago lists payment plans. */
export type LoanKind = 'loans' | 'payment_plans';

export interface LoanSummary {
  loan: Loan;
  paidCount: number;
  installmentsCount: number;
  /** Paid installments, base currency. */
  paidAmount: number;
  /** Unpaid installments, base currency. */
  pendingAmount: number;
  /** Unpaid installments in the loan currency. */
  pendingOriginalAmount: number;
  /** Paid amount over the loan total, 0 to 100. */
  progress: number;
  /** First unpaid installment by number, null once everything is paid. */
  nextPayment: LoanPayment | null;
  /** Value of one installment: the next one, or the last one when the loan is paid off. */
  installmentAmount: number | null;
  isCompleted: boolean;
}

export type ScheduleStatus = 'paid' | 'next' | 'pending';

export interface ScheduleRow {
  payment: LoanPayment;
  status: ScheduleStatus;
  /** Payment date for paid installments, due date otherwise (yyyy-MM-dd). */
  date: string;
  /** Unpaid and already past its due date. */
  overdue: boolean;
}

export function loansOfKind(loans: readonly Loan[], kind: LoanKind): Loan[] {
  return kind === 'payment_plans'
    ? loans.filter((loan: Loan) => loan.loan_type === 'payment_plan')
    : loans.filter((loan: Loan) => loan.loan_type !== 'payment_plan');
}

export interface LoanTotals {
  /** Active loans the user gave (por cobrar). */
  given: number;
  /** Active loans the user received (por pagar). */
  received: number;
  /** Active payment plans (total comprometido). */
  plans: number;
  /** Unpaid payments of the loans or plans of this kind. */
  pendingPayments: number;
}

/** Figures of the previous "Resumen de Préstamos" and "Resumen de Planes de Pago" tiles. */
export function loanTotals(loans: readonly Loan[], payments: readonly LoanPayment[], kind: LoanKind): LoanTotals {
  const ofKind = loansOfKind(loans, kind);
  const active = (type: Loan['loan_type']) =>
    sum(ofKind.filter((loan: Loan) => loan.loan_type === type && loan.status === 'active').map((loan: Loan) => loan.total_amount));
  const ids = new Set(ofKind.map((loan: Loan) => loan.id));
  return {
    given: active('given'),
    received: active('received'),
    plans: active('payment_plan'),
    pendingPayments: payments.filter((payment: LoanPayment) => ids.has(payment.loan_id) && !payment.paid).length,
  };
}

function paymentsOf(loanId: string, payments: readonly LoanPayment[]): LoanPayment[] {
  return payments
    .filter((payment: LoanPayment) => payment.loan_id === loanId)
    .sort((a: LoanPayment, b: LoanPayment) => a.payment_number - b.payment_number);
}

function sum(values: readonly number[]): number {
  return values.reduce((total: number, value: number) => total + value, 0);
}

export function summarizeLoan(loan: Loan, payments: readonly LoanPayment[]): LoanSummary {
  const own: LoanPayment[] = paymentsOf(loan.id, payments);
  const paid: LoanPayment[] = own.filter((payment: LoanPayment) => payment.paid);
  const unpaid: LoanPayment[] = own.filter((payment: LoanPayment) => !payment.paid);
  const paidAmount: number = sum(paid.map((payment: LoanPayment) => payment.amount));
  const nextPayment: LoanPayment | null = unpaid[0] ?? null;
  const lastPayment: LoanPayment | null = own[own.length - 1] ?? null;
  const rawProgress: number = loan.total_amount > 0 ? (paidAmount / loan.total_amount) * 100 : 0;

  return {
    loan,
    paidCount: paid.length,
    installmentsCount: loan.installments_count,
    paidAmount,
    pendingAmount: sum(unpaid.map((payment: LoanPayment) => payment.amount)),
    pendingOriginalAmount: sum(unpaid.map((payment: LoanPayment) => payment.original_amount)),
    progress: Math.min(100, Math.max(0, rawProgress)),
    nextPayment,
    installmentAmount: nextPayment?.amount ?? lastPayment?.amount ?? null,
    isCompleted: loan.status === 'completed',
  };
}

function compareSummaries(a: LoanSummary, b: LoanSummary): number {
  if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
  const aDue: string | null = a.nextPayment?.due_date ?? null;
  const bDue: string | null = b.nextPayment?.due_date ?? null;
  if (aDue !== bDue) {
    if (aDue === null) return 1;
    if (bDue === null) return -1;
    return aDue < bDue ? -1 : 1;
  }
  return a.loan.counterparty_name.localeCompare(b.loan.counterparty_name);
}

/** Loans of one kind, active ones by next due date first and completed ones last. */
export function summarizeLoans(loans: readonly Loan[], payments: readonly LoanPayment[], kind: LoanKind): LoanSummary[] {
  return loansOfKind(loans, kind)
    .map((loan: Loan) => summarizeLoan(loan, payments))
    .sort(compareSummaries);
}

/** Cronograma of one loan. `today` is yyyy-MM-dd; an installment due today is not overdue yet. */
export function buildLoanSchedule(loan: Loan, payments: readonly LoanPayment[], today: string): ScheduleRow[] {
  const own: LoanPayment[] = paymentsOf(loan.id, payments);
  const nextId: string | null = own.find((payment: LoanPayment) => !payment.paid)?.id ?? null;

  return own.map(
    (payment: LoanPayment): ScheduleRow => ({
      payment,
      status: payment.paid ? 'paid' : payment.id === nextId ? 'next' : 'pending',
      date: payment.paid ? payment.paid_date ?? payment.due_date : payment.due_date,
      overdue: !payment.paid && payment.due_date < today,
    })
  );
}

/** `interest_rate` is a flat rate over the whole loan, shown as "48,5%". */
export function formatInterestRate(rate: number): string {
  return `${rate.toLocaleString('es-AR', { maximumFractionDigits: 2 })}%`;
}

const LOAN_TYPE_LABELS: Readonly<Record<Loan['loan_type'], string>> = {
  given: 'Prestado',
  received: 'Recibido',
  payment_plan: 'Plan de pago',
};

export function loanTypeLabel(loanType: Loan['loan_type']): string {
  return LOAN_TYPE_LABELS[loanType];
}

/** Action wording of one installment: you collect what you lent and pay what you owe. */
export function paymentActionLabel(loanType: Loan['loan_type']): string {
  if (loanType === 'payment_plan') return 'Pagar Cuota';
  return loanType === 'given' ? 'Cobrar' : 'Pagar';
}

export function registerPaymentLabel(loanType: Loan['loan_type'], paymentNumber: number): string {
  return `Registrar ${loanType === 'given' ? 'cobro' : 'pago'} de cuota ${paymentNumber}`;
}
