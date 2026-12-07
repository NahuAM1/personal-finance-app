import { describe, expect, it } from 'vitest';
import { computeBalanceUpdates } from './balances';

const row = (id: string, type: string, amount: number, balance_total: number | null) => ({ id, date: '2026-12-01', type, amount, balance_total });

describe('computeBalanceUpdates', () => {
  it('returns nothing when every stored running balance is right', () => {
    expect(computeBalanceUpdates([row('a', 'income', 100, 100), row('b', 'expense', 30, 70)])).toEqual([]);
  });

  it('fixes the edited movement and every later one, leaving earlier ones alone', () => {
    // "b" was edited from 30 to 50: b and c must move by -20, a stays.
    const rows = [row('a', 'income', 100, 100), row('b', 'expense', 50, 70), row('c', 'income', 10, 80)];
    expect(computeBalanceUpdates(rows)).toEqual([
      { id: 'b', balance_total: 50 },
      { id: 'c', balance_total: 60 },
    ]);
  });

  it('treats card payments (credit) as money going out, like the insert path', () => {
    expect(computeBalanceUpdates([row('a', 'income', 100, 100), row('b', 'credit', 40, null)])).toEqual([
      { id: 'b', balance_total: 60 },
    ]);
  });

  it('rounds to cents so float noise does not rewrite every row', () => {
    const rows = [row('a', 'income', 0.1, 0.1), row('b', 'income', 0.2, 0.3)];
    expect(computeBalanceUpdates(rows)).toEqual([]);
  });
});

describe('computeBalanceUpdates from a date', () => {
  const dated = (id: string, date: string, type: string, amount: number, balance_total: number | null) => ({ id, date, type, amount, balance_total });

  it('leaves the movements before that date alone, even when their stored balance is stale', () => {
    // "a" is stale (a deleted movement was never recomputed); the edit was on 2026-12-05.
    const rows = [
      dated('a', '2026-12-01', 'income', 100, 999),
      dated('b', '2026-12-05', 'expense', 50, 0),
      dated('c', '2026-12-06', 'income', 10, 0),
    ];
    expect(computeBalanceUpdates(rows, '2026-12-05')).toEqual([
      { id: 'b', balance_total: 50 },
      { id: 'c', balance_total: 60 },
    ]);
  });
});
