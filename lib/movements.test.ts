import { describe, expect, it } from 'vitest';
import {
  activeInvestmentsAt,
  filterMovements,
  formatDayLabel,
  formatMonthLabel,
  getMovementTime,
  groupMovementsByDay,
  listMovementMonths,
  normalizeText,
} from '@/lib/movements';
import type { Investment, Transaction } from '@/types/database';

const TODAY = new Date(2026, 11, 7, 12, 0); // Monday 7 December 2026, local time

function localIso(year: number, month: number, day: number, hours: number, minutes: number): string {
  return new Date(year, month, day, hours, minutes).toISOString();
}

function buildTransaction(overrides: Partial<Transaction> & Pick<Transaction, 'id'>): Transaction {
  return {
    user_id: 'user-1',
    type: 'expense',
    amount: 100,
    category: 'Compras',
    description: 'Movimiento',
    date: '2026-12-07',
    is_recurring: false,
    installments: null,
    current_installment: null,
    paid: null,
    parent_transaction_id: null,
    due_date: null,
    balance_total: null,
    ticket_id: null,
    service_id: null,
    currency: 'ARS',
    original_amount: 100,
    exchange_rate: 1,
    rate_source: 'auto',
    base_currency: 'ARS',
    created_at: localIso(2026, 11, 7, 10, 0),
    updated_at: localIso(2026, 11, 7, 10, 0),
    ...overrides,
  };
}

function buildInvestment(overrides: Partial<Investment> & Pick<Investment, 'id'>): Investment {
  return {
    user_id: 'user-1',
    description: 'Plazo fijo',
    investment_type: 'plazo_fijo',
    amount: 1000,
    start_date: '2026-11-01',
    maturity_date: null,
    annual_rate: null,
    estimated_return: 0,
    is_liquidated: false,
    liquidation_date: null,
    actual_return: null,
    transaction_id: null,
    currency: 'ARS',
    exchange_rate: 1,
    original_amount: 1000,
    rate_source: 'auto',
    base_currency: 'ARS',
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
    ...overrides,
  };
}

describe('normalizeText', () => {
  it('lowercases, strips accents and trims', () => {
    expect(normalizeText('  Tecnología ÁÉÍ  ')).toBe('tecnologia aei');
  });
});

describe('filterMovements', () => {
  const salary = buildTransaction({ id: 'salary', type: 'income', category: 'Salario', description: 'Sueldo diciembre', date: '2026-12-01' });
  const market = buildTransaction({ id: 'market', type: 'expense', category: 'Compras', description: 'Carrefour Express', date: '2026-12-07' });
  const cuota = buildTransaction({ id: 'cuota', type: 'credit', category: 'Tecnología', description: 'Notebook', date: '2026-11-29' });
  const all = [salary, market, cuota];

  it('returns every movement with no query, type "all" and no month', () => {
    expect(filterMovements(all, { query: '', type: 'all', month: null }).map((t) => t.id)).toEqual([
      'salary',
      'market',
      'cuota',
    ]);
  });

  it('matches the query against the description ignoring case and accents', () => {
    expect(filterMovements(all, { query: 'carrefour', type: 'all', month: null }).map((t) => t.id)).toEqual(['market']);
  });

  it('matches the query against the category ignoring case and accents', () => {
    expect(filterMovements(all, { query: 'tecnologia', type: 'all', month: null }).map((t) => t.id)).toEqual(['cuota']);
  });

  it('ignores surrounding spaces in the query', () => {
    expect(filterMovements(all, { query: '  SUELDO ', type: 'all', month: null }).map((t) => t.id)).toEqual(['salary']);
  });

  it('"income" keeps only income movements', () => {
    expect(filterMovements(all, { query: '', type: 'income', month: null }).map((t) => t.id)).toEqual(['salary']);
  });

  it('"expense" keeps expenses and credit movements', () => {
    expect(filterMovements(all, { query: '', type: 'expense', month: null }).map((t) => t.id)).toEqual([
      'market',
      'cuota',
    ]);
  });

  it('keeps only movements of the selected month (yyyy-MM)', () => {
    expect(filterMovements(all, { query: '', type: 'all', month: '2026-11' }).map((t) => t.id)).toEqual(['cuota']);
  });

  it('combines query, type and month', () => {
    expect(filterMovements(all, { query: 'notebook', type: 'income', month: '2026-11' })).toEqual([]);
    expect(filterMovements(all, { query: 'notebook', type: 'expense', month: '2026-11' }).map((t) => t.id)).toEqual(['cuota']);
  });

  it('does not mutate the input array', () => {
    const input = [...all];
    filterMovements(input, { query: 'x', type: 'income', month: '2026-12' });
    expect(input).toEqual(all);
  });
});

describe('groupMovementsByDay', () => {
  it('groups by date, newest day first, with the net total of the day', () => {
    const groups = groupMovementsByDay([
      buildTransaction({ id: 'a', date: '2026-12-05', amount: 38400 }),
      buildTransaction({ id: 'b', date: '2026-12-07', amount: 42850 }),
      buildTransaction({ id: 'c', date: '2026-12-06', type: 'income', amount: 120000 }),
      buildTransaction({ id: 'd', date: '2026-12-07', amount: 18450 }),
      buildTransaction({ id: 'e', date: '2026-12-06', amount: 13500 }),
    ]);

    expect(groups.map((g) => g.dateKey)).toEqual(['2026-12-07', '2026-12-06', '2026-12-05']);
    expect(groups.map((g) => g.net)).toEqual([-61300, 106500, -38400]);
  });

  it('subtracts credit movements from the day total', () => {
    const [group] = groupMovementsByDay([
      buildTransaction({ id: 'a', type: 'income', amount: 500 }),
      buildTransaction({ id: 'b', type: 'credit', amount: 200 }),
    ]);
    expect(group.net).toBe(300);
  });

  it('orders the movements of a day by creation time, latest first', () => {
    const [group] = groupMovementsByDay([
      buildTransaction({ id: 'morning', created_at: localIso(2026, 11, 7, 10, 15) }),
      buildTransaction({ id: 'afternoon', created_at: localIso(2026, 11, 7, 14, 32) }),
    ]);
    expect(group.movements.map((t) => t.id)).toEqual(['afternoon', 'morning']);
  });

  it('returns no groups for no movements', () => {
    expect(groupMovementsByDay([])).toEqual([]);
  });

  it('does not mutate the input array', () => {
    const input = [
      buildTransaction({ id: 'old', date: '2026-12-01' }),
      buildTransaction({ id: 'new', date: '2026-12-07' }),
    ];
    groupMovementsByDay(input);
    expect(input.map((t) => t.id)).toEqual(['old', 'new']);
  });
});

describe('formatDayLabel', () => {
  it('labels today as "Hoy · dd MMM"', () => {
    expect(formatDayLabel('2026-12-07', TODAY)).toBe('Hoy · 07 dic');
  });

  it('labels yesterday as "Ayer · dd MMM"', () => {
    expect(formatDayLabel('2026-12-06', TODAY)).toBe('Ayer · 06 dic');
  });

  it('labels older days of this year with the capitalized weekday', () => {
    expect(formatDayLabel('2026-12-05', TODAY)).toBe('Sábado · 05 dic');
  });

  it('adds the year for days of another year', () => {
    expect(formatDayLabel('2025-12-05', TODAY)).toBe('Viernes · 05 dic 2025');
  });
});

describe('formatMonthLabel', () => {
  it('shows the capitalized month name for the current year', () => {
    expect(formatMonthLabel('2026-12', TODAY)).toBe('Diciembre');
  });

  it('adds the year for other years', () => {
    expect(formatMonthLabel('2025-11', TODAY)).toBe('Noviembre 2025');
  });
});

describe('listMovementMonths', () => {
  it('lists the distinct months, newest first', () => {
    expect(
      listMovementMonths([
        buildTransaction({ id: 'a', date: '2026-11-03' }),
        buildTransaction({ id: 'b', date: '2026-12-07' }),
        buildTransaction({ id: 'c', date: '2026-11-29' }),
        buildTransaction({ id: 'd', date: '2025-12-31' }),
      ])
    ).toEqual(['2026-12', '2026-11', '2025-12']);
  });
});

describe('getMovementTime', () => {
  it('returns the local creation time when the movement was created on its own date', () => {
    expect(
      getMovementTime(buildTransaction({ id: 'a', date: '2026-12-07', created_at: localIso(2026, 11, 7, 14, 32) }))
    ).toBe('14:32');
  });

  it('returns null when the movement was registered on another day, so no false time is shown', () => {
    expect(
      getMovementTime(buildTransaction({ id: 'a', date: '2026-12-01', created_at: localIso(2026, 11, 7, 14, 32) }))
    ).toBeNull();
  });

  it('returns null for an invalid creation timestamp', () => {
    expect(getMovementTime(buildTransaction({ id: 'a', created_at: 'not-a-date' }))).toBeNull();
  });
});

describe('activeInvestmentsAt (Balance Líquido, unchanged from the old history)', () => {
  const now = new Date('2026-12-07T12:00:00Z');

  it('sums the investments that started on or before the date and are still open', () => {
    const investments = [
      buildInvestment({ id: 'open', amount: 1000, start_date: '2026-11-01' }),
      buildInvestment({ id: 'same-day', amount: 500, start_date: '2026-12-01' }),
      buildInvestment({ id: 'later', amount: 700, start_date: '2026-12-05' }),
    ];
    expect(activeInvestmentsAt(investments, '2026-12-01', now)).toBe(1500);
  });

  it('excludes liquidated investments', () => {
    const investments = [
      buildInvestment({ id: 'liquidated', amount: 1000, start_date: '2026-11-01', is_liquidated: true, liquidation_date: '2026-12-31' }),
    ];
    expect(activeInvestmentsAt(investments, '2026-12-01', now)).toBe(0);
  });

  it('excludes investments whose liquidation date is before the movement', () => {
    const investments = [
      buildInvestment({ id: 'ended', amount: 1000, start_date: '2026-10-01', liquidation_date: '2026-11-15' }),
    ];
    expect(activeInvestmentsAt(investments, '2026-12-01', now)).toBe(0);
  });

  it('returns 0 with no investments', () => {
    expect(activeInvestmentsAt([], '2026-12-01', now)).toBe(0);
  });
});
