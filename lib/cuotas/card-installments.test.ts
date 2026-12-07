import { describe, expect, it } from 'vitest';
import {
  buildCardTiles,
  buildMonthInstallments,
  cuotasMonth,
  dueStateOf,
} from '@/lib/cuotas/card-installments';
import { computeExpectedMonthSpend } from '@/lib/expected-spend';
import type { Card, CreditInstallment, CreditPurchase } from '@/types/database';

const REF = new Date(2026, 11, 7); // December 7, 2026: installments due in November are paid now

const MONEY = {
  currency: 'ARS',
  exchange_rate: 1,
  rate_source: 'auto' as const,
  base_currency: 'ARS',
};

function buildCard(id: string, name: string): Card {
  return {
    id,
    user_id: 'user-1',
    name,
    network: 'visa',
    last_four: '1234',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

function buildPurchase(id: string, description: string, cardId: string | null, installments: number): CreditPurchase {
  return {
    ...MONEY,
    id,
    user_id: 'user-1',
    card_id: cardId,
    description,
    category: 'Tecnología',
    total_amount: 1200,
    installments,
    monthly_amount: 100,
    start_date: '2026-01-01',
    original_amount: 1200,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

function buildInstallment(
  id: string,
  purchaseId: string,
  installmentNumber: number,
  dueDate: string,
  amount: number,
  paid: boolean
): CreditInstallment {
  return {
    ...MONEY,
    id,
    credit_purchase_id: purchaseId,
    installment_number: installmentNumber,
    due_date: dueDate,
    amount,
    paid,
    paid_date: paid ? dueDate : null,
    transaction_id: null,
    original_amount: amount,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

const visa = buildCard('card-visa', 'Visa Galicia');
const master = buildCard('card-master', 'Master BBVA');

const monitor = buildPurchase('p-monitor', 'Monitor LG', 'card-visa', 12);
const flight = buildPurchase('p-flight', 'Aerolíneas', 'card-visa', 6);
const jacket = buildPurchase('p-jacket', 'Zara', 'card-master', 3);
const cash = buildPurchase('p-cash', 'Heladera', null, 4);

const installments: CreditInstallment[] = [
  // Monitor: 2 paid, 3rd due in November (billed now), 4th due in December (next month)
  buildInstallment('m1', 'p-monitor', 1, '2026-09-29', 100, true),
  buildInstallment('m2', 'p-monitor', 2, '2026-10-29', 100, true),
  buildInstallment('m3', 'p-monitor', 3, '2026-11-29', 100, false),
  buildInstallment('m4', 'p-monitor', 4, '2026-12-29', 100, false),
  // Flight: 4th unpaid from October (overdue), 5th due in November
  buildInstallment('f4', 'p-flight', 4, '2026-10-29', 50, false),
  buildInstallment('f5', 'p-flight', 5, '2026-11-29', 50, false),
  // Jacket: November installment already paid; the last one comes in December
  buildInstallment('j2', 'p-jacket', 2, '2026-11-29', 30, true),
  buildInstallment('j3', 'p-jacket', 3, '2026-12-29', 30, false),
  // Purchase without a card, billed in November
  buildInstallment('c1', 'p-cash', 1, '2026-11-29', 20, false),
];

const purchases = [monitor, flight, jacket, cash];
const cards = [visa, master];

describe('cuotasMonth', () => {
  it('bills the installments due the month before the reference month', () => {
    expect(cuotasMonth(REF)).toEqual({ periodKey: '2026-12', billedPeriodKey: '2026-11', monthName: 'Diciembre' });
  });
});

describe('dueStateOf', () => {
  it('reads a due date as overdue, due this month or upcoming against the billed month', () => {
    expect(dueStateOf('2026-10-29', '2026-11')).toBe('overdue');
    expect(dueStateOf('2026-11-29', '2026-11')).toBe('due');
    expect(dueStateOf('2026-12-29', '2026-11')).toBe('upcoming');
  });
});

describe('buildMonthInstallments', () => {
  const rows = buildMonthInstallments({ purchases, installments, cards }, REF);

  it('lists the installments billed this month plus the unpaid ones from earlier months', () => {
    expect(rows.map((row) => row.installmentId)).toEqual(['f4', 'f5', 'c1', 'm3', 'j2']);
  });

  it('puts unpaid rows first, oldest due date first, and paid rows last', () => {
    expect(rows.map((row) => row.paid)).toEqual([false, false, false, false, true]);
    expect(rows[0].overdue).toBe(true);
    expect(rows.slice(1).every((row) => !row.overdue)).toBe(true);
  });

  it('describes each row with its purchase, card and installment number', () => {
    const monitorRow = rows.find((row) => row.installmentId === 'm3');
    expect(monitorRow).toMatchObject({
      purchaseId: 'p-monitor',
      description: 'Monitor LG',
      cardId: 'card-visa',
      cardName: 'Visa Galicia',
      installmentNumber: 3,
      installmentsCount: 12,
      amount: 100,
      originalAmount: 100,
      currency: 'ARS',
      dueDate: '2026-11-29',
      paid: false,
    });
  });

  it('shows the purchase progress as paid installments over the purchase installments', () => {
    const monitorRow = rows.find((row) => row.installmentId === 'm3');
    expect(monitorRow?.paidCount).toBe(2);
    expect(monitorRow?.progress).toBeCloseTo((2 / 12) * 100);
  });

  it('leaves the card empty for purchases without a known card', () => {
    const cashRow = rows.find((row) => row.installmentId === 'c1');
    expect(cashRow?.cardId).toBeNull();
    expect(cashRow?.cardName).toBeNull();
  });

  it('skips installments whose purchase is not loaded', () => {
    const orphan = buildInstallment('o1', 'p-missing', 1, '2026-11-29', 999, false);
    const withOrphan = buildMonthInstallments({ purchases, installments: [...installments, orphan], cards }, REF);
    expect(withOrphan.some((row) => row.installmentId === 'o1')).toBe(false);
  });

  it('adds up to the cards part of Gasto esperado for the same month', () => {
    const expected = computeExpectedMonthSpend(
      { creditInstallments: installments, services: [], transactions: [], loans: [], loanPayments: [] },
      REF
    );
    const total = rows.reduce((sum, row) => sum + row.amount, 0);
    expect(total).toBe(expected.cards.total);
  });
});

describe('buildCardTiles', () => {
  const tiles = buildCardTiles({ purchases, installments, cards }, REF);

  it('builds one tile per card with installments, cards ordered by next due date and no card last', () => {
    expect(tiles.map((tile) => tile.cardId)).toEqual(['card-visa', 'card-master', null]);
    expect(tiles.map((tile) => tile.name)).toEqual(['Visa Galicia', 'Master BBVA', 'Sin tarjeta']);
  });

  it("totals each card's installments of the month", () => {
    expect(tiles.map((tile) => tile.monthTotal)).toEqual([200, 30, 20]);
  });

  it('shows the earliest unpaid due date of the card and how it compares with the billed month', () => {
    expect(tiles[0]).toMatchObject({ nextDueDate: '2026-10-29', dueState: 'overdue' });
    expect(tiles[1]).toMatchObject({ nextDueDate: '2026-12-29', dueState: 'upcoming' });
    expect(tiles[2]).toMatchObject({ nextDueDate: '2026-11-29', dueState: 'due' });
  });

  it('keeps the full card label for accessibility', () => {
    expect(tiles[0].label).toBe('Visa Galicia · Visa •••• 1234');
  });

  it('has no due date once every installment of the card is paid', () => {
    const paidOff = installments.map((inst) =>
      inst.credit_purchase_id === 'p-jacket' ? { ...inst, paid: true } : inst
    );
    const master = buildCardTiles({ purchases, installments: paidOff, cards }, REF).find(
      (tile) => tile.cardId === 'card-master'
    );
    expect(master).toMatchObject({ monthTotal: 30, nextDueDate: null, dueState: null });
  });

  it('leaves out cards with nothing billed this month and nothing pending', () => {
    const unused = buildCard('card-unused', 'Amex');
    const result = buildCardTiles({ purchases, installments, cards: [...cards, unused] }, REF);
    expect(result.some((tile) => tile.cardId === 'card-unused')).toBe(false);
  });

  it('groups installments of an unknown card under Sin tarjeta', () => {
    const lostCard = buildPurchase('p-lost', 'Celular', 'card-deleted', 2);
    const lost = buildInstallment('l1', 'p-lost', 1, '2026-11-29', 5, false);
    const result = buildCardTiles(
      { purchases: [...purchases, lostCard], installments: [...installments, lost], cards },
      REF
    );
    expect(result.find((tile) => tile.cardId === null)?.monthTotal).toBe(25);
  });
});
