import { describe, expect, it } from 'vitest';
import { computeBalanceUpdates } from './balances';

const row = (id: string, type: string, amount: number, balance_total: number | null) => ({ id, type, amount, balance_total });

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
