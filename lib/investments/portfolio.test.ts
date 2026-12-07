import { describe, expect, it } from 'vitest';
import type { Investment } from '@/types/database';
import {
  buildInvestmentUpdate,
  getHoldingStatus,
  getHoldingSubtitle,
  getHoldingValue,
  sortHoldings,
  summarizePortfolio,
} from '@/lib/investments/portfolio';

function makeInvestment(overrides: Partial<Investment> = {}): Investment {
  return {
    id: 'inv-1',
    user_id: 'user-1',
    description: 'Plazo fijo Galicia',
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

const TODAY = '2026-12-07';
const formatDate = (iso: string) => `<${iso}>`;

describe('summarizePortfolio', () => {
  it('totals only the active investments', () => {
    const summary = summarizePortfolio([
      makeInvestment({ id: 'a', amount: 1000, estimated_return: 100 }),
      makeInvestment({ id: 'b', amount: 500, estimated_return: 20, investment_type: 'fci' }),
      makeInvestment({ id: 'c', amount: 9000, estimated_return: 900, is_liquidated: true }),
    ]);

    expect(summary.activeCount).toBe(2);
    expect(summary.totalInvested).toBe(1500);
    expect(summary.totalEstimatedReturns).toBe(120);
  });

  it('builds allocation slices by type, largest first, with cumulative offsets', () => {
    const summary = summarizePortfolio([
      makeInvestment({ id: 'a', amount: 250, investment_type: 'fci' }),
      makeInvestment({ id: 'b', amount: 500, investment_type: 'plazo_fijo' }),
      makeInvestment({ id: 'c', amount: 250, investment_type: 'plazo_fijo' }),
    ]);

    expect(summary.allocation).toEqual([
      { label: 'Plazo Fijo', percent: 75, offset: 0 },
      { label: 'FCI', percent: 25, offset: 75 },
    ]);
  });

  it('groups the smallest types into "Otros" beyond five slices', () => {
    const types: Investment['investment_type'][] = ['plazo_fijo', 'fci', 'bonos', 'acciones', 'crypto', 'letras'];
    const summary = summarizePortfolio(
      types.map((type, index) => makeInvestment({ id: type, investment_type: type, amount: 600 - index * 100 }))
    );

    expect(summary.allocation.map((slice) => slice.label)).toEqual([
      'Plazo Fijo',
      'FCI',
      'Bonos',
      'Acciones',
      'Otros',
    ]);
    // crypto (200) + letras (100) out of 2100
    expect(summary.allocation[4].percent).toBeCloseTo((300 / 2100) * 100);
  });

  it('returns zero totals and no slices without active investments', () => {
    expect(summarizePortfolio([makeInvestment({ is_liquidated: true })])).toEqual({
      activeCount: 0,
      totalInvested: 0,
      totalEstimatedReturns: 0,
      allocation: [],
    });
  });
});

describe('sortHoldings', () => {
  it('lists active holdings first, then the newest start date first', () => {
    const sorted = sortHoldings([
      makeInvestment({ id: 'old-active', start_date: '2026-01-01' }),
      makeInvestment({ id: 'liquidated', start_date: '2026-12-01', is_liquidated: true }),
      makeInvestment({ id: 'new-active', start_date: '2026-06-01' }),
    ]);

    expect(sorted.map((inv) => inv.id)).toEqual(['new-active', 'old-active', 'liquidated']);
  });
});

describe('getHoldingValue', () => {
  it('adds the estimated return to an active investment', () => {
    expect(getHoldingValue(makeInvestment({ amount: 1000, estimated_return: 120 }))).toBe(1120);
  });

  it('adds the actual return to a liquidated investment', () => {
    expect(
      getHoldingValue(makeInvestment({ amount: 1000, estimated_return: 120, is_liquidated: true, actual_return: 90 }))
    ).toBe(1090);
    expect(getHoldingValue(makeInvestment({ amount: 1000, is_liquidated: true, actual_return: null }))).toBe(1000);
  });

  it('shows the invested capital of an active currency purchase', () => {
    expect(
      getHoldingValue(makeInvestment({ investment_type: 'compra_divisas', amount: 1020000, estimated_return: 50 }))
    ).toBe(1020000);
  });

  it('shows the liquidated total of a sold currency purchase', () => {
    expect(
      getHoldingValue(
        makeInvestment({ investment_type: 'compra_divisas', amount: 1000, is_liquidated: true, actual_return: -40 })
      )
    ).toBe(960);
  });
});

describe('getHoldingStatus', () => {
  it('reports liquidated investments', () => {
    expect(getHoldingStatus(makeInvestment({ is_liquidated: true, maturity_date: '2026-01-01' }), TODAY)).toBe(
      'liquidated'
    );
  });

  it('reports matured investments once the maturity day has passed', () => {
    expect(getHoldingStatus(makeInvestment({ maturity_date: '2026-12-06' }), TODAY)).toBe('matured');
  });

  it('keeps investments maturing today or later, or without maturity, active', () => {
    expect(getHoldingStatus(makeInvestment({ maturity_date: TODAY }), TODAY)).toBe('active');
    expect(getHoldingStatus(makeInvestment({ maturity_date: '2027-01-10' }), TODAY)).toBe('active');
    expect(getHoldingStatus(makeInvestment(), TODAY)).toBe('active');
  });
});

describe('getHoldingSubtitle', () => {
  it('joins the rate and the maturity like the Stitch rows', () => {
    expect(
      getHoldingSubtitle(makeInvestment({ annual_rate: 37, maturity_date: '2026-12-20' }), { today: TODAY, formatDate })
    ).toEqual({ text: 'TNA 37,0% · Vence <2026-12-20>', tone: 'default' });
  });

  it('keeps up to two rate decimals', () => {
    expect(getHoldingSubtitle(makeInvestment({ annual_rate: 32.75 }), { today: TODAY, formatDate }).text).toBe(
      'TNA 32,75%'
    );
  });

  it('says "Vence hoy" on the maturity day', () => {
    expect(
      getHoldingSubtitle(makeInvestment({ annual_rate: 37, maturity_date: TODAY }), { today: TODAY, formatDate }).text
    ).toBe('TNA 37,0% · Vence hoy');
  });

  it('flags a matured investment as a warning', () => {
    expect(getHoldingSubtitle(makeInvestment({ maturity_date: '2026-12-01' }), { today: TODAY, formatDate })).toEqual({
      text: 'Venció <2026-12-01>',
      tone: 'warning',
    });
  });

  it('shows the units held by a currency purchase', () => {
    expect(
      getHoldingSubtitle(
        makeInvestment({ investment_type: 'compra_divisas', currency: 'USD', amount: 1020000, exchange_rate: 1200 }),
        { today: TODAY, formatDate }
      ).text
    ).toBe('850,00 USD');
  });

  it('falls back to the type label when there is nothing else to show', () => {
    expect(
      getHoldingSubtitle(makeInvestment({ investment_type: 'crypto', currency: 'BTC' }), { today: TODAY, formatDate })
    ).toEqual({ text: 'Crypto', tone: 'default' });
  });

  it('shows the liquidation date of a liquidated investment', () => {
    expect(
      getHoldingSubtitle(
        makeInvestment({ annual_rate: 37, is_liquidated: true, liquidation_date: '2026-11-12' }),
        { today: TODAY, formatDate }
      )
    ).toEqual({ text: 'Plazo Fijo · Liquidada <2026-11-12>', tone: 'muted' });
  });
});

describe('buildInvestmentUpdate', () => {
  it('applies the edited fields and recomputes the estimated return from rate and term', () => {
    expect(
      buildInvestmentUpdate(makeInvestment({ start_date: '2026-01-01' }), {
        description: 'Plazo fijo BNA',
        amount: '1000',
        annualRate: '36.5',
        maturityDate: '2026-04-11',
      })
    ).toEqual({
      description: 'Plazo fijo BNA',
      amount: 1000,
      annual_rate: 36.5,
      maturity_date: '2026-04-11',
      // 1000 * 0.365 * 100 / 365
      estimated_return: 100,
    });
  });

  it('clears an empty rate and maturity and keeps the estimated return', () => {
    expect(
      buildInvestmentUpdate(makeInvestment({ estimated_return: 55 }), {
        description: 'FCI',
        amount: '2500',
        annualRate: '',
        maturityDate: '',
      })
    ).toEqual({ description: 'FCI', amount: 2500, annual_rate: null, maturity_date: null });
  });

  it('keeps the estimated return when the maturity is not after the start', () => {
    expect(
      buildInvestmentUpdate(makeInvestment({ start_date: '2026-05-01' }), {
        description: 'X',
        amount: '1000',
        annualRate: '40',
        maturityDate: '2026-05-01',
      })
    ).not.toHaveProperty('estimated_return');
  });
});
