import { describe, expect, it } from 'vitest';
import {
  mapAcciones,
  mapBonos,
  mapCedears,
  selectCryptoRows,
  selectDollarTiles,
  type CryptoItem,
  type CryptoResponse,
  type DolarQuote,
} from '@/lib/investments/market-quotes';

function dolar(casa: string, venta: number): DolarQuote {
  return { casa, nombre: casa, compra: venta - 20, venta, fechaActualizacion: '2026-12-07T12:00:00Z' };
}

function crypto(instrumentId: number, name: string, displayName: string, price: number): CryptoItem {
  return {
    instrumentId,
    name,
    displayName,
    iconUrl: '',
    slug: name.toLowerCase(),
    price,
    precision: 2,
    aboveDollarPrecision: 2,
    deltaPercent: 1,
    sellCurrencyId: 1,
  };
}

function cryptoResponse(overrides: Partial<CryptoResponse> = {}): CryptoResponse {
  return {
    instrumentId: 100000,
    displayName: 'Bitcoin',
    name: 'BTC',
    iconUrl: '',
    marketData: {
      priceData: { price: 98000, officialClosingPrice: 97000, delta: 1000, deltaPercent: 1.03 },
      priceHistory: { priceDeltas: {} },
      financialData: { cryptoMarketCapitalization: 1, cryptoVolume24Hours: 1 },
    },
    popular: [],
    trending: [],
    dailyRaisers: [],
    dailyFallers: [],
    ...overrides,
  };
}

describe('selectDollarTiles', () => {
  it('picks Oficial, Blue and MEP in that order with their sell price, highlighting MEP', () => {
    const tiles = selectDollarTiles([
      dolar('contadoconliqui', 1200),
      dolar('bolsa', 1162.4),
      dolar('mayorista', 1000),
      dolar('blue', 1185),
      dolar('oficial', 1035),
    ]);

    expect(tiles).toEqual([
      { casa: 'oficial', label: 'Oficial', venta: 1035, highlighted: false },
      { casa: 'blue', label: 'Blue', venta: 1185, highlighted: false },
      { casa: 'bolsa', label: 'MEP', venta: 1162.4, highlighted: true },
    ]);
  });

  it('skips the quotes the API did not return', () => {
    expect(selectDollarTiles([dolar('bolsa', 1162.4), dolar('oficial', 1035)]).map((tile) => tile.label)).toEqual([
      'Oficial',
      'MEP',
    ]);
    expect(selectDollarTiles([])).toEqual([]);
  });
});

describe('selectCryptoRows', () => {
  it('returns Bitcoin and Ethereum from the lists, in that order', () => {
    const rows = selectCryptoRows(
      cryptoResponse({
        popular: [crypto(2, 'ETH', 'Ethereum', 3640), crypto(1, 'BTC', 'Bitcoin', 98420), crypto(3, 'SOL', 'Solana', 200)],
      })
    );

    expect(rows).toEqual([
      { instrumentId: 1, symbol: 'BTC', label: 'Bitcoin (BTC)', price: 98420 },
      { instrumentId: 2, symbol: 'ETH', label: 'Ethereum (ETH)', price: 3640 },
    ]);
  });

  it('looks in the trending list and falls back to the main instrument price', () => {
    const rows = selectCryptoRows(cryptoResponse({ trending: [crypto(2, 'ETH', 'Ethereum', 3640)] }));

    expect(rows).toEqual([
      { instrumentId: 100000, symbol: 'BTC', label: 'Bitcoin (BTC)', price: 98000 },
      { instrumentId: 2, symbol: 'ETH', label: 'Ethereum (ETH)', price: 3640 },
    ]);
  });

  it('returns no rows without data', () => {
    expect(selectCryptoRows(null)).toEqual([]);
  });
});

describe('quote mappers', () => {
  it('maps CEDEARs and bonds from the raw quote rows', () => {
    expect(mapCedears([{ symbol: 'AAPL', c: 15000, pct_change: 1.5 }])).toEqual([
      { ticker: 'AAPL', price_ars: 15000, change_ars: 1.5, price_usd: undefined, change_usd: undefined, ratio: undefined },
    ]);
    expect(mapBonos([{ symbol: 'AL30', name: 'Bonar 2030', c: 70000, pct_change: -0.4 }])).toEqual([
      {
        ticker: 'AL30',
        name: 'Bonar 2030',
        price_ars: 70000,
        change_ars: -0.4,
        price_usd: undefined,
        change_usd: undefined,
        ratio: undefined,
      },
    ]);
    expect(mapCedears(null)).toEqual([]);
    expect(mapBonos({ error: 'x' })).toEqual([]);
  });

  it('merges the dollar listings of a stock into its peso row, sorted by ticker', () => {
    expect(
      mapAcciones([
        { symbol: 'YPF', c: 30000, pct_change: 2 },
        { symbol: 'GGALD', c: 5.2, pct_change: 0.5 },
        { symbol: 'TXD', c: 1.1, pct_change: -1 },
        { symbol: 'GGAL', c: 6000, pct_change: 1 },
        { symbol: 'YPF.D', c: 25, pct_change: 3 },
        { symbol: 'PAMP.X', c: 1, pct_change: 1 },
      ])
    ).toEqual([
      { ticker: 'GGAL', price_ars: 6000, change_ars: 1, price_usd: 5.2, change_usd: 0.5 },
      { ticker: 'TXD', price_ars: 0, change_ars: 0, price_usd: 1.1, change_usd: -1 },
      { ticker: 'YPF', price_ars: 30000, change_ars: 2, price_usd: 25, change_usd: 3 },
    ]);
  });
});
