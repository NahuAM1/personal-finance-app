import { describe, expect, it } from 'vitest';
import { moneyInputToFields } from '@/lib/currency/money-input';
import { buildMoneyFields } from '@/lib/currency/money';
import type { Transaction } from '@/types/database';
import {
  buildMovementTransaction,
  categoryOptions,
  editDraftFromTransaction,
  formatTodayLabel,
  missingDraftFields,
  moneyInputFromTransaction,
} from './draft';

describe('missingDraftFields', () => {
  const complete = { amount: '1500', category: 'Compras', description: 'Coto' };

  it('returns nothing for a complete draft', () => {
    expect(missingDraftFields(complete)).toEqual([]);
  });

  it('lists amount, category and description when they are empty, in form order', () => {
    expect(missingDraftFields({ amount: '', category: '', description: '' })).toEqual([
      'amount',
      'category',
      'description',
    ]);
    expect(missingDraftFields({ ...complete, category: '' })).toEqual(['category']);
  });

  it('only requires the date when asked (edit mode)', () => {
    expect(missingDraftFields({ ...complete, date: '' })).toEqual([]);
    expect(missingDraftFields({ ...complete, date: '' }, { requireDate: true })).toEqual(['date']);
    expect(missingDraftFields({ ...complete, date: '2026-12-07' }, { requireDate: true })).toEqual([]);
  });
});

describe('categoryOptions', () => {
  const list = ['Compras', 'Servicios', 'Otros'];

  it('returns the real category list', () => {
    expect(categoryOptions(list, '')).toEqual(list);
    expect(categoryOptions(list, 'Servicios')).toEqual(list);
  });

  it('adds a category that is not in the list (set by voice or saved earlier) so it stays visible', () => {
    expect(categoryOptions(list, 'Supermercado')).toEqual(['Supermercado', ...list]);
  });
});

describe('buildMovementTransaction', () => {
  const money = buildMoneyFields({ originalAmount: 1500, currency: 'ARS', base: 'ARS', rate: 1 });

  it('builds the expense row the forms used to save', () => {
    expect(
      buildMovementTransaction({
        kind: 'expense',
        money,
        category: 'Compras',
        description: 'Coto',
        date: '2026-12-07',
      })
    ).toEqual({
      type: 'expense',
      ...money,
      category: 'Compras',
      description: 'Coto',
      date: '2026-12-07',
      is_recurring: null,
      installments: null,
      current_installment: null,
      paid: null,
      parent_transaction_id: null,
      due_date: null,
      balance_total: null,
      ticket_id: null,
      service_id: null,
    });
  });

  it('uses the income type for income', () => {
    const row = buildMovementTransaction({
      kind: 'income',
      money,
      category: 'Salario',
      description: 'Sueldo',
      date: '2026-12-07',
    });
    expect(row.type).toBe('income');
    expect(row.amount).toBe(1500);
  });
});

describe('formatTodayLabel', () => {
  it('reads "Hoy, dd mmm yyyy" in Spanish', () => {
    expect(formatTodayLabel(new Date(2026, 11, 7))).toBe('Hoy, 07 dic 2026');
    expect(formatTodayLabel(new Date(2026, 0, 15))).toBe('Hoy, 15 ene 2026');
  });
});

function row(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    user_id: 'user-1',
    type: 'expense',
    amount: 1500,
    category: 'Compras',
    description: 'Coto',
    date: '2026-12-01',
    is_recurring: null,
    installments: null,
    current_installment: null,
    paid: null,
    parent_transaction_id: null,
    due_date: null,
    balance_total: 10000,
    ticket_id: null,
    service_id: null,
    currency: 'ARS',
    original_amount: 1500,
    exchange_rate: 1,
    rate_source: 'auto',
    base_currency: 'ARS',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  };
}

describe('moneyInputFromTransaction', () => {
  it('reads a base-currency row as the base currency with no rate', () => {
    expect(moneyInputFromTransaction(row({ original_amount: 1500.5, amount: 1500.5 }), 'ARS')).toEqual({
      amount: '1500.5',
      currency: null,
      rate: '',
      rateSource: 'auto',
    });
  });

  it('reads a foreign row with its original amount, currency, rate and rate source', () => {
    const foreign = row({
      currency: 'USD',
      original_amount: 20,
      exchange_rate: 1185.5,
      rate_source: 'manual',
      amount: 23710,
    });
    expect(moneyInputFromTransaction(foreign, 'ARS')).toEqual({
      amount: '20',
      currency: 'USD',
      rate: '1185.5',
      rateSource: 'manual',
    });
  });

  it('is the inverse of moneyInputToFields', () => {
    const foreign = row({
      currency: 'EUR',
      original_amount: 12.34,
      exchange_rate: 1290.25,
      rate_source: 'auto',
      amount: 15921.69,
    });
    const fields = moneyInputToFields(moneyInputFromTransaction(foreign, 'ARS'), 'ARS');
    expect(fields).toEqual({
      amount: foreign.amount,
      original_amount: foreign.original_amount,
      currency: foreign.currency,
      exchange_rate: foreign.exchange_rate,
      rate_source: foreign.rate_source,
      base_currency: 'ARS',
    });

    const local = row({});
    expect(moneyInputToFields(moneyInputFromTransaction(local, 'ARS'), 'ARS')).toEqual({
      amount: 1500,
      original_amount: 1500,
      currency: 'ARS',
      exchange_rate: 1,
      rate_source: 'auto',
      base_currency: 'ARS',
    });
  });
});

describe('editDraftFromTransaction', () => {
  it('prefills type, category, description, date and money from the row', () => {
    expect(editDraftFromTransaction(row({ type: 'income', category: 'Salario', description: 'Sueldo' }), 'ARS')).toEqual({
      kind: 'income',
      category: 'Salario',
      description: 'Sueldo',
      date: '2026-12-01',
      money: { amount: '1500', currency: null, rate: '', rateSource: 'auto' },
    });
  });

  it('keeps only the day when the stored date carries a time', () => {
    expect(editDraftFromTransaction(row({ date: '2026-12-01T00:00:00' }), 'ARS').date).toBe('2026-12-01');
  });
});
