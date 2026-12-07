import { describe, expect, it } from 'vitest';
import {
  buildLoanSchedule,
  formatInterestRate,
  loanTotals,
  loanTypeLabel,
  loansOfKind,
  paymentActionLabel,
  registerPaymentLabel,
  summarizeLoan,
  summarizeLoans,
} from '@/lib/cuotas/loan-progress';
import type { Loan, LoanPayment } from '@/types/database';

const MONEY = {
  currency: 'ARS',
  exchange_rate: 1,
  rate_source: 'auto' as const,
  base_currency: 'ARS',
};

function buildLoan(id: string, overrides: Partial<Loan> = {}): Loan {
  return {
    ...MONEY,
    id,
    user_id: 'user-1',
    loan_type: 'received',
    counterparty_name: 'Banco Galicia',
    description: 'Préstamo personal',
    principal_amount: 1000,
    interest_rate: 20,
    total_amount: 1200,
    payment_mode: 'installments',
    installments_count: 4,
    status: 'active',
    start_date: '2026-08-10',
    due_date: null,
    transaction_id: null,
    original_amount: 1200,
    created_at: '2026-08-10T00:00:00Z',
    updated_at: '2026-08-10T00:00:00Z',
    ...overrides,
  };
}

function buildPayment(
  id: string,
  loanId: string,
  paymentNumber: number,
  dueDate: string,
  amount: number,
  paidDate: string | null
): LoanPayment {
  return {
    ...MONEY,
    id,
    loan_id: loanId,
    payment_number: paymentNumber,
    due_date: dueDate,
    amount,
    paid: paidDate !== null,
    paid_date: paidDate,
    transaction_id: null,
    original_amount: amount,
    created_at: '2026-08-10T00:00:00Z',
    updated_at: '2026-08-10T00:00:00Z',
  };
}

const bank = buildLoan('loan-bank');
const bankPayments: LoanPayment[] = [
  // Stored out of order on purpose: the schedule follows the payment number.
  buildPayment('b3', 'loan-bank', 3, '2026-11-10', 300, null),
  buildPayment('b1', 'loan-bank', 1, '2026-09-10', 300, '2026-09-09'),
  buildPayment('b4', 'loan-bank', 4, '2026-12-10', 300, null),
  buildPayment('b2', 'loan-bank', 2, '2026-10-10', 300, '2026-10-11'),
];

const friend = buildLoan('loan-friend', {
  loan_type: 'given',
  counterparty_name: 'Juan',
  description: 'Arreglo del auto',
  interest_rate: 0,
  total_amount: 500,
  installments_count: 1,
  payment_mode: 'single',
});
const friendPayments = [buildPayment('fr1', 'loan-friend', 1, '2026-10-01', 500, null)];

const plan = buildLoan('loan-plan', {
  loan_type: 'payment_plan',
  counterparty_name: 'AFIP',
  description: 'Monotributo',
  interest_rate: 0,
  total_amount: 600,
  installments_count: 6,
});
const planPayments = [
  buildPayment('pl1', 'loan-plan', 1, '2026-09-20', 100, '2026-09-20'),
  buildPayment('pl2', 'loan-plan', 2, '2026-10-20', 100, null),
];

const done = buildLoan('loan-done', {
  counterparty_name: 'Abuela',
  status: 'completed',
  total_amount: 200,
  installments_count: 2,
});
const donePayments = [
  buildPayment('d1', 'loan-done', 1, '2026-05-10', 100, '2026-05-10'),
  buildPayment('d2', 'loan-done', 2, '2026-06-10', 100, '2026-06-10'),
];

const loans = [done, bank, plan, friend];
const payments = [...bankPayments, ...friendPayments, ...planPayments, ...donePayments];

describe('loansOfKind', () => {
  it('keeps payment plans apart from given and received loans', () => {
    expect(loansOfKind(loans, 'loans').map((loan) => loan.id)).toEqual(['loan-done', 'loan-bank', 'loan-friend']);
    expect(loansOfKind(loans, 'payment_plans').map((loan) => loan.id)).toEqual(['loan-plan']);
  });
});

describe('summarizeLoan', () => {
  const summary = summarizeLoan(bank, payments);

  it('counts the paid installments and amounts of the loan only', () => {
    expect(summary.paidCount).toBe(2);
    expect(summary.installmentsCount).toBe(4);
    expect(summary.paidAmount).toBe(600);
  });

  it('keeps the unpaid installments as the pending balance', () => {
    expect(summary.pendingAmount).toBe(600);
    expect(summary.pendingOriginalAmount).toBe(600);
  });

  it('measures progress as paid amount over the loan total', () => {
    expect(summary.progress).toBe(50);
  });

  it('takes the next payment as the first unpaid installment by number', () => {
    expect(summary.nextPayment?.id).toBe('b3');
    expect(summary.installmentAmount).toBe(300);
    expect(summary.isCompleted).toBe(false);
  });

  it('shows the last installment amount once the loan is paid off', () => {
    const doneSummary = summarizeLoan(done, payments);
    expect(doneSummary.nextPayment).toBeNull();
    expect(doneSummary.installmentAmount).toBe(100);
    expect(doneSummary.isCompleted).toBe(true);
    expect(doneSummary.progress).toBe(100);
  });

  it('caps progress at 100 when rounding makes the paid amount exceed the total', () => {
    const rounded = buildLoan('loan-rounded', { total_amount: 100 });
    const roundedPayments = [buildPayment('r1', 'loan-rounded', 1, '2026-09-10', 100.01, '2026-09-10')];
    expect(summarizeLoan(rounded, roundedPayments).progress).toBe(100);
  });

  it('reports no progress for a loan without a total', () => {
    const empty = buildLoan('loan-empty', { total_amount: 0 });
    expect(summarizeLoan(empty, []).progress).toBe(0);
    expect(summarizeLoan(empty, []).installmentAmount).toBeNull();
  });
});

describe('summarizeLoans', () => {
  it('lists active loans by next due date and completed loans last', () => {
    const summaries = summarizeLoans(loans, payments, 'loans');
    expect(summaries.map((summary) => summary.loan.id)).toEqual(['loan-friend', 'loan-bank', 'loan-done']);
  });

  it('only includes loans of the requested kind', () => {
    expect(summarizeLoans(loans, payments, 'payment_plans').map((summary) => summary.loan.id)).toEqual(['loan-plan']);
  });
});

describe('buildLoanSchedule', () => {
  const schedule = buildLoanSchedule(bank, payments, '2026-11-15');

  it('orders the installments by number and marks paid, next and pending', () => {
    expect(schedule.map((row) => [row.payment.id, row.status])).toEqual([
      ['b1', 'paid'],
      ['b2', 'paid'],
      ['b3', 'next'],
      ['b4', 'pending'],
    ]);
  });

  it('dates paid installments by their payment date and the rest by their due date', () => {
    expect(schedule.map((row) => row.date)).toEqual(['2026-09-09', '2026-10-11', '2026-11-10', '2026-12-10']);
  });

  it('flags unpaid installments whose due date already passed', () => {
    expect(schedule.map((row) => row.overdue)).toEqual([false, false, true, false]);
  });

  it('falls back to the due date for a paid installment without a payment date', () => {
    const legacy = buildPayment('x1', 'loan-bank', 1, '2026-09-10', 300, null);
    const row = buildLoanSchedule(bank, [{ ...legacy, paid: true }], '2026-11-15')[0];
    expect(row).toMatchObject({ status: 'paid', date: '2026-09-10', overdue: false });
  });
});

describe('labels', () => {
  it('formats the flat interest rate with a decimal comma', () => {
    expect(formatInterestRate(48.5)).toBe('48,5%');
    expect(formatInterestRate(20)).toBe('20%');
  });

  it('names the loan type', () => {
    expect(loanTypeLabel('given')).toBe('Prestado');
    expect(loanTypeLabel('received')).toBe('Recibido');
    expect(loanTypeLabel('payment_plan')).toBe('Plan de pago');
  });

  it('keeps the payment action wording of each loan type', () => {
    expect(paymentActionLabel('payment_plan')).toBe('Pagar Cuota');
    expect(paymentActionLabel('given')).toBe('Cobrar');
    expect(paymentActionLabel('received')).toBe('Pagar');
  });

  it('labels the footer action with the installment number', () => {
    expect(registerPaymentLabel('received', 3)).toBe('Registrar pago de cuota 3');
    expect(registerPaymentLabel('payment_plan', 2)).toBe('Registrar pago de cuota 2');
    expect(registerPaymentLabel('given', 1)).toBe('Registrar cobro de cuota 1');
  });
});

describe('loanTotals', () => {
  const loans = [
    buildLoan('given', { loan_type: 'given', total_amount: 5000 }),
    buildLoan('given-done', { loan_type: 'given', total_amount: 900, status: 'completed' }),
    buildLoan('received', { loan_type: 'received', total_amount: 1200 }),
    buildLoan('plan', { loan_type: 'payment_plan', total_amount: 3000 }),
  ];
  const payments = [
    buildPayment('p1', 'received', 1, '2026-09-10', 300, '2026-09-10'),
    buildPayment('p2', 'received', 2, '2026-10-10', 300, null),
    buildPayment('p3', 'given', 1, '2026-10-10', 2500, null),
    buildPayment('p4', 'plan', 1, '2026-10-10', 1000, null),
    buildPayment('p5', 'plan', 2, '2026-11-10', 1000, null),
  ];

  it('adds the active loans given and received and counts their unpaid payments', () => {
    expect(loanTotals(loans, payments, 'loans')).toEqual({ given: 5000, received: 1200, plans: 0, pendingPayments: 2 });
  });

  it('adds the active payment plans and counts their unpaid installments', () => {
    expect(loanTotals(loans, payments, 'payment_plans')).toEqual({ given: 0, received: 0, plans: 3000, pendingPayments: 2 });
  });
});
