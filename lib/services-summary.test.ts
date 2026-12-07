import { describe, expect, it } from 'vitest';
import type { Service, Transaction } from '@/types/database';
import type { ServiceWithStatus } from '@/lib/services';
import {
  servicesMonthLabel,
  serviceRowMeta,
  serviceRowTone,
  summarizeServicesMonth,
} from '@/lib/services-summary';

const TODAY = '2026-12-07';

function service(overrides: Partial<Service> = {}): Service {
  return {
    id: 'svc-1',
    user_id: 'user-1',
    name: 'Edenor',
    amount: 1000,
    due_day: 12,
    mode: 'manual',
    is_active: true,
    notes: null,
    currency: 'ARS',
    original_amount: 1000,
    exchange_rate: 1,
    rate_source: 'auto',
    base_currency: 'ARS',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  } as Service;
}

function paidTx(amount: number, date: string): Transaction {
  return { id: `tx-${amount}`, amount, date } as Transaction;
}

function item(overrides: Partial<ServiceWithStatus> & { service?: Service } = {}): ServiceWithStatus {
  return {
    service: service(),
    status: 'pending',
    dueDate: '2026-12-12',
    linkedTransaction: null,
    ...overrides,
  };
}

describe('summarizeServicesMonth', () => {
  it('splits the expected monthly amounts of active services into paid and pending', () => {
    const items = [
      item({ service: service({ id: 'a', amount: 28450 }), status: 'pending' }),
      item({ service: service({ id: 'b', amount: 20000 }), status: 'pending' }),
      // Paid at a different amount than expected: the month total keeps the expected amount,
      // as the Total mensual of the previous screen did.
      item({ service: service({ id: 'c', amount: 30000 }), status: 'paid', linkedTransaction: paidTx(37550, '2026-12-03') }),
      item({ service: service({ id: 'd', amount: 18250 }), status: 'paid', linkedTransaction: paidTx(18250, '2026-12-01') }),
    ];

    expect(summarizeServicesMonth(items)).toEqual({
      totalCount: 4,
      paidCount: 2,
      paidAmount: 48250,
      pendingAmount: 48450,
      total: 96700,
    });
  });

  it('ignores inactive services', () => {
    const items = [
      item({ service: service({ id: 'a', amount: 1000 }) }),
      item({ service: service({ id: 'b', amount: 5000, is_active: false }) }),
      item({ service: service({ id: 'c', amount: 700, is_active: false }), status: 'paid', linkedTransaction: paidTx(700, '2026-12-02') }),
    ];

    expect(summarizeServicesMonth(items)).toEqual({
      totalCount: 1,
      paidCount: 0,
      paidAmount: 0,
      pendingAmount: 1000,
      total: 1000,
    });
  });

  it('rounds the sums to cents', () => {
    const items = [
      item({ service: service({ id: 'a', amount: 0.1 }) }),
      item({ service: service({ id: 'b', amount: 0.2 }) }),
    ];

    expect(summarizeServicesMonth(items).pendingAmount).toBe(0.3);
  });

  it('returns zeros when there are no services', () => {
    expect(summarizeServicesMonth([])).toEqual({
      totalCount: 0,
      paidCount: 0,
      paidAmount: 0,
      pendingAmount: 0,
      total: 0,
    });
  });
});

describe('serviceRowTone', () => {
  it('marks a paid service as paid', () => {
    expect(serviceRowTone(item({ status: 'paid', linkedTransaction: paidTx(1, '2026-12-03') }), TODAY)).toBe('paid');
  });

  it('marks a pending service whose due date passed as overdue', () => {
    expect(serviceRowTone(item({ dueDate: '2026-12-05' }), TODAY)).toBe('overdue');
  });

  it('marks a pending service due within the next 7 days, today included, as due soon', () => {
    expect(serviceRowTone(item({ dueDate: '2026-12-07' }), TODAY)).toBe('due-soon');
    expect(serviceRowTone(item({ dueDate: '2026-12-14' }), TODAY)).toBe('due-soon');
  });

  it('marks a pending service due later as upcoming', () => {
    expect(serviceRowTone(item({ dueDate: '2026-12-15' }), TODAY)).toBe('upcoming');
  });

  it('marks an inactive service as inactive whatever its status', () => {
    expect(serviceRowTone(item({ service: service({ is_active: false }), dueDate: '2026-12-01' }), TODAY)).toBe('inactive');
  });
});

describe('serviceRowMeta', () => {
  it('shows the pay date of a paid service', () => {
    expect(serviceRowMeta(item({ status: 'paid', linkedTransaction: paidTx(1, '2026-12-03') }), TODAY)).toBe('Pagado · 03 dic');
  });

  it('shows the due date of a pending service', () => {
    expect(serviceRowMeta(item({ dueDate: '2026-12-12' }), TODAY)).toBe('Vence 12 dic');
  });

  it('shows the past due date of an overdue service', () => {
    expect(serviceRowMeta(item({ dueDate: '2026-12-05' }), TODAY)).toBe('Venció 05 dic');
  });

  it('shows the due day of an inactive service', () => {
    expect(serviceRowMeta(item({ service: service({ is_active: false, due_day: 12 }) }), TODAY)).toBe('Inactivo · día 12');
  });
});

describe('servicesMonthLabel', () => {
  it('names the current month with a capital letter', () => {
    expect(servicesMonthLabel(new Date(2026, 11, 7))).toBe('Total Diciembre');
    expect(servicesMonthLabel(new Date(2026, 0, 15))).toBe('Total Enero');
  });
});
