import { describe, expect, it } from 'vitest';
import { buildUpcomingPayments, type UpcomingPaymentsInput } from '@/lib/dashboard/upcoming-payments';
import type { Card, CreditInstallment, CreditPurchase, Loan, LoanPayment, Service, Transaction } from '@/types/database';

const REF = new Date(2026, 11, 7); // 7 December 2026

const MONEY = {
  currency: 'ARS',
  exchange_rate: 1,
  rate_source: 'auto' as const,
  base_currency: 'ARS',
};

const STAMPS = {
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

function buildCard(id: string, name: string, lastFour: string | null = null): Card {
  return { ...STAMPS, id, user_id: 'user-1', name, network: 'visa', last_four: lastFour };
}

function buildPurchase(id: string, cardId: string | null, description: string, installments: number = 12): CreditPurchase {
  return {
    ...MONEY,
    ...STAMPS,
    id,
    user_id: 'user-1',
    card_id: cardId,
    description,
    category: 'Compras',
    total_amount: 1200,
    installments,
    monthly_amount: 100,
    start_date: '2026-06-01',
    original_amount: 1200,
  };
}

function buildInstallment(
  id: string,
  purchaseId: string,
  dueDate: string,
  amount: number,
  options: { paid?: boolean; number?: number; currency?: string; originalAmount?: number } = {},
): CreditInstallment {
  return {
    ...MONEY,
    ...STAMPS,
    id,
    credit_purchase_id: purchaseId,
    installment_number: options.number ?? 1,
    due_date: dueDate,
    amount,
    paid: options.paid ?? false,
    paid_date: null,
    transaction_id: null,
    currency: options.currency ?? 'ARS',
    original_amount: options.originalAmount ?? amount,
  };
}

function buildService(id: string, name: string, amount: number, dueDay: number, isActive: boolean = true): Service {
  return {
    ...MONEY,
    ...STAMPS,
    id,
    user_id: 'user-1',
    name,
    amount,
    due_day: dueDay,
    mode: 'manual',
    icon: null,
    color: null,
    notes: null,
    is_active: isActive,
    original_amount: amount,
  };
}

function buildServicePayment(serviceId: string, date: string, amount: number): Transaction {
  return {
    ...MONEY,
    ...STAMPS,
    id: `tx-${serviceId}-${date}`,
    user_id: 'user-1',
    type: 'expense',
    amount,
    category: 'Servicios',
    description: serviceId,
    date,
    is_recurring: null,
    installments: null,
    current_installment: null,
    paid: true,
    parent_transaction_id: null,
    due_date: null,
    balance_total: null,
    ticket_id: null,
    service_id: serviceId,
    original_amount: amount,
  };
}

function buildLoan(id: string, loanType: Loan['loan_type'], counterparty: string, installmentsCount: number = 6): Loan {
  return {
    ...MONEY,
    ...STAMPS,
    id,
    user_id: 'user-1',
    loan_type: loanType,
    counterparty_name: counterparty,
    description: 'Préstamo',
    principal_amount: 600,
    interest_rate: 0,
    total_amount: 600,
    payment_mode: 'installments',
    installments_count: installmentsCount,
    status: 'active',
    start_date: '2026-06-01',
    due_date: null,
    transaction_id: null,
    original_amount: 600,
  };
}

function buildLoanPayment(id: string, loanId: string, dueDate: string, amount: number, paid: boolean = false, number: number = 1): LoanPayment {
  return {
    ...MONEY,
    ...STAMPS,
    id,
    loan_id: loanId,
    payment_number: number,
    due_date: dueDate,
    amount,
    paid,
    paid_date: null,
    transaction_id: null,
    original_amount: amount,
  };
}

function emptyInput(overrides: Partial<UpcomingPaymentsInput> = {}): UpcomingPaymentsInput {
  return {
    creditInstallments: [],
    creditPurchases: [],
    cards: [],
    services: [],
    transactions: [],
    loans: [],
    loanPayments: [],
    ...overrides,
  };
}

describe('buildUpcomingPayments: card installments', () => {
  const galicia: Card = buildCard('card-1', 'Galicia', '1234');
  const purchases: CreditPurchase[] = [
    buildPurchase('p-tv', 'card-1', 'Televisor'),
    buildPurchase('p-phone', 'card-1', 'Celular'),
  ];

  it('groups the unpaid installments of one card due the same day into one payment named after the card', () => {
    const payments = buildUpcomingPayments(
      emptyInput({
        cards: [galicia],
        creditPurchases: purchases,
        creditInstallments: [
          buildInstallment('i-1', 'p-tv', '2026-12-29', 100),
          buildInstallment('i-2', 'p-phone', '2026-12-29', 250),
        ],
      }),
      REF,
    );
    expect(payments).toEqual([
      {
        id: 'card:card-1:2026-12-29',
        kind: 'card',
        name: 'Galicia',
        detail: 'Galicia · Visa •••• 1234 · 2 cuotas',
        dueDate: '2026-12-29',
        amount: 350,
        overdue: false,
        original: { amount: 350, currency: 'ARS' },
      },
    ]);
  });

  it('skips paid installments and installments whose purchase no longer exists', () => {
    const payments = buildUpcomingPayments(
      emptyInput({
        cards: [galicia],
        creditPurchases: purchases,
        creditInstallments: [
          buildInstallment('i-paid', 'p-tv', '2026-12-29', 100, { paid: true }),
          buildInstallment('i-orphan', 'p-missing', '2026-12-29', 999),
        ],
      }),
      REF,
    );
    expect(payments).toEqual([]);
  });

  it('keeps every overdue statement of a card but only its next upcoming one', () => {
    const payments = buildUpcomingPayments(
      emptyInput({
        cards: [galicia],
        creditPurchases: purchases,
        creditInstallments: [
          buildInstallment('i-nov', 'p-tv', '2026-11-29', 100),
          buildInstallment('i-dec', 'p-tv', '2026-12-29', 100),
          buildInstallment('i-jan', 'p-tv', '2027-01-29', 100),
        ],
      }),
      REF,
    );
    expect(payments.map((payment) => [payment.dueDate, payment.overdue])).toEqual([
      ['2026-11-29', true],
      ['2026-12-29', false],
    ]);
  });

  it('lists an installment without a known card under its purchase description', () => {
    const payments = buildUpcomingPayments(
      emptyInput({
        creditPurchases: [buildPurchase('p-sofa', null, 'Sillón', 6)],
        creditInstallments: [
          buildInstallment('i-3', 'p-sofa', '2026-12-29', 80, { number: 3 }),
          buildInstallment('i-4', 'p-sofa', '2027-01-29', 80, { number: 4 }),
        ],
      }),
      REF,
    );
    expect(payments).toEqual([
      {
        id: 'installment:i-3',
        kind: 'card',
        name: 'Sillón',
        detail: 'Cuota 3 de 6',
        dueDate: '2026-12-29',
        amount: 80,
        overdue: false,
        original: { amount: 80, currency: 'ARS' },
      },
    ]);
  });

  it('sums the original amounts only when the grouped installments share one currency', () => {
    const sameCurrency = buildUpcomingPayments(
      emptyInput({
        cards: [galicia],
        creditPurchases: purchases,
        creditInstallments: [
          buildInstallment('i-1', 'p-tv', '2026-12-29', 1000, { currency: 'USD', originalAmount: 1 }),
          buildInstallment('i-2', 'p-phone', '2026-12-29', 2000, { currency: 'USD', originalAmount: 2 }),
        ],
      }),
      REF,
    );
    expect(sameCurrency[0].original).toEqual({ amount: 3, currency: 'USD' });

    const mixed = buildUpcomingPayments(
      emptyInput({
        cards: [galicia],
        creditPurchases: purchases,
        creditInstallments: [
          buildInstallment('i-1', 'p-tv', '2026-12-29', 1000, { currency: 'USD', originalAmount: 1 }),
          buildInstallment('i-2', 'p-phone', '2026-12-29', 2000),
        ],
      }),
      REF,
    );
    expect(mixed[0].original).toBeNull();
  });
});

describe('buildUpcomingPayments: services', () => {
  it('lists the active services still unpaid this month with their due date of the month', () => {
    const payments = buildUpcomingPayments(
      emptyInput({
        services: [
          buildService('s-light', 'Edenor', 28450, 12),
          buildService('s-paid', 'Fibra', 37550, 15),
          buildService('s-off', 'Gimnasio', 20000, 20, false),
        ],
        transactions: [buildServicePayment('s-paid', '2026-12-03', 37550)],
      }),
      REF,
    );
    expect(payments).toEqual([
      {
        id: 'service:s-light',
        kind: 'service',
        name: 'Edenor',
        detail: null,
        dueDate: '2026-12-12',
        amount: 28450,
        overdue: false,
        original: { amount: 28450, currency: 'ARS' },
      },
    ]);
  });

  it('marks an unpaid service whose due day already passed as overdue', () => {
    const payments = buildUpcomingPayments(
      emptyInput({ services: [buildService('s-water', 'AySA', 9000, 5)] }),
      REF,
    );
    expect(payments[0]).toMatchObject({ dueDate: '2026-12-05', overdue: true });
  });
});

describe('buildUpcomingPayments: loans', () => {
  it('lists the next unpaid payment of each loan the user pays back, plus overdue ones', () => {
    const payments = buildUpcomingPayments(
      emptyInput({
        loans: [
          buildLoan('l-bank', 'received', 'Banco Nación', 6),
          buildLoan('l-plan', 'payment_plan', 'AFIP', 12),
          buildLoan('l-given', 'given', 'Sofía'),
        ],
        loanPayments: [
          buildLoanPayment('lp-1', 'l-bank', '2026-11-20', 100, false, 1),
          buildLoanPayment('lp-2', 'l-bank', '2026-12-20', 100, false, 2),
          buildLoanPayment('lp-3', 'l-bank', '2027-01-20', 100, false, 3),
          buildLoanPayment('lp-plan-paid', 'l-plan', '2026-12-01', 50, true, 1),
          buildLoanPayment('lp-plan-next', 'l-plan', '2027-01-01', 50, false, 2),
          buildLoanPayment('lp-given', 'l-given', '2026-12-15', 300, false, 1),
        ],
      }),
      REF,
    );
    expect(payments.map((payment) => [payment.id, payment.name, payment.detail, payment.overdue])).toEqual([
      ['loan:lp-1', 'Banco Nación', 'Cuota 1 de 6', true],
      ['loan:lp-2', 'Banco Nación', 'Cuota 2 de 6', false],
      ['loan:lp-plan-next', 'AFIP', 'Cuota 2 de 12', false],
    ]);
  });
});

describe('buildUpcomingPayments: ordering', () => {
  it('orders every source by due date, earliest first', () => {
    const payments = buildUpcomingPayments(
      emptyInput({
        cards: [buildCard('card-1', 'Galicia')],
        creditPurchases: [buildPurchase('p-tv', 'card-1', 'Televisor')],
        creditInstallments: [buildInstallment('i-1', 'p-tv', '2026-12-29', 100)],
        services: [buildService('s-light', 'Edenor', 28450, 12)],
        loans: [buildLoan('l-bank', 'received', 'Banco Nación')],
        loanPayments: [buildLoanPayment('lp-1', 'l-bank', '2026-12-10', 100)],
      }),
      REF,
    );
    expect(payments.map((payment) => payment.name)).toEqual(['Banco Nación', 'Edenor', 'Galicia']);
  });
});
