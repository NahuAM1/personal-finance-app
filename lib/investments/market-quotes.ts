/** Quote shapes returned by /api/market and the pure transforms the market screens share. */

export type MarketQuoteType = 'dolar' | 'cedears' | 'bonos' | 'acciones' | 'crypto';

export interface DolarQuote {
  casa: string;
  nombre: string;
  compra: number;
  venta: number;
  fechaActualizacion: string;
}

export interface CedearQuote {
  ticker: string;
  price_ars?: number;
  change_ars?: number;
  price_usd?: number;
  change_usd?: number;
  ratio?: number;
}

export interface BonoQuote {
  ticker: string;
  name?: string;
  price_ars?: number;
  change_ars?: number;
  price_usd?: number;
  change_usd?: number;
  ratio?: number;
}

export interface AccionQuote {
  ticker: string;
  price_ars: number;
  change_ars: number;
  price_usd?: number;
  change_usd?: number;
}

interface RawStockQuote {
  symbol: string;
  c: number;
  pct_change: number;
}

export interface CryptoItem {
  instrumentId: number;
  /** Ticker, e.g. "BTC". */
  name: string;
  /** Full name, e.g. "Bitcoin". */
  displayName: string;
  iconUrl: string;
  slug: string;
  price: number;
  precision: number;
  aboveDollarPrecision: number;
  deltaPercent: number;
  sellCurrencyId: number;
}

export interface CryptoMarketData {
  priceData: {
    price: number;
    officialClosingPrice: number;
    delta: number;
    deltaPercent: number;
  };
  priceHistory: {
    priceDeltas: Record<string, { delta: number; deltaPercent: number }>;
  };
  financialData: {
    cryptoMarketCapitalization: number;
    cryptoVolume24Hours: number;
  };
}

export interface CryptoResponse {
  instrumentId: number;
  displayName: string;
  name: string;
  iconUrl: string;
  marketData: CryptoMarketData;
  popular: CryptoItem[];
  trending: CryptoItem[];
  dailyRaisers: CryptoItem[];
  dailyFallers: CryptoItem[];
}

type RawRow = Record<string, number | string>;

export function mapCedears(data: unknown): CedearQuote[] {
  return Array.isArray(data)
    ? data.map((item: RawRow) => ({
        ticker: item.symbol as string,
        price_ars: item.c as number,
        change_ars: item.pct_change as number,
        price_usd: undefined,
        change_usd: undefined,
        ratio: undefined,
      }))
    : [];
}

export function mapBonos(data: unknown): BonoQuote[] {
  return Array.isArray(data)
    ? data.map((item: RawRow) => ({
        ticker: item.symbol as string,
        name: item.name as string,
        price_ars: item.c as number,
        change_ars: item.pct_change as number,
        price_usd: undefined,
        change_usd: undefined,
        ratio: undefined,
      }))
    : [];
}

/**
 * One row per stock: the peso listing plus its dollar listing ("GGALD" or "YPF.D"). A dollar-only
 * listing without its peso symbol keeps its own row with no peso price.
 */
export function mapAcciones(data: unknown): AccionQuote[] {
  const rawStocks: RawStockQuote[] = Array.isArray(data) ? data : [];
  const allSymbols = new Set(rawStocks.map((s) => s.symbol));
  const stockMap = new Map<string, AccionQuote>();

  for (const stock of rawStocks) {
    const symbol = stock.symbol;
    if (symbol.includes('.')) continue;

    if (symbol.endsWith('D')) {
      const baseSymbol = symbol.slice(0, -1);
      if (allSymbols.has(baseSymbol)) continue;

      stockMap.set(symbol, {
        ticker: symbol,
        price_ars: 0,
        change_ars: 0,
        price_usd: stock.c,
        change_usd: stock.pct_change,
      });
      continue;
    }

    stockMap.set(symbol, {
      ticker: symbol,
      price_ars: stock.c,
      change_ars: stock.pct_change,
      price_usd: undefined,
      change_usd: undefined,
    });
  }

  for (const stock of rawStocks) {
    const symbol = stock.symbol;
    if (symbol.endsWith('D') && !symbol.includes('.')) {
      const existingStock = stockMap.get(symbol.slice(0, -1));
      if (existingStock) {
        existingStock.price_usd = stock.c;
        existingStock.change_usd = stock.pct_change;
      }
    }
    if (symbol.includes('.D')) {
      const existingStock = stockMap.get(symbol.replace('.D', ''));
      if (existingStock) {
        existingStock.price_usd = stock.c;
        existingStock.change_usd = stock.pct_change;
      }
    }
  }

  return Array.from(stockMap.values()).sort((a, b) => a.ticker.localeCompare(b.ticker));
}

export interface DollarTile {
  casa: string;
  label: string;
  /** Sell price in pesos. */
  venta: number;
  highlighted: boolean;
}

// Dollar quotes of the Inversiones market summary, in Stitch order; MEP ("bolsa") is highlighted.
const DOLLAR_TILES: { casa: string; label: string }[] = [
  { casa: 'oficial', label: 'Oficial' },
  { casa: 'blue', label: 'Blue' },
  { casa: 'bolsa', label: 'MEP' },
];
export const HIGHLIGHTED_DOLLAR = 'bolsa';

export function selectDollarTiles(quotes: DolarQuote[]): DollarTile[] {
  return DOLLAR_TILES.flatMap(({ casa, label }) => {
    const quote = quotes.find((q) => q.casa === casa);
    return quote ? [{ casa, label, venta: quote.venta, highlighted: casa === HIGHLIGHTED_DOLLAR }] : [];
  });
}

export interface CryptoRowSummary {
  instrumentId: number;
  symbol: string;
  label: string;
  /** Price in US dollars. */
  price: number;
}

/** Bitcoin and Ethereum rows of the market summary, from any list of the crypto response. */
export function selectCryptoRows(
  response: CryptoResponse | null,
  symbols: string[] = ['BTC', 'ETH']
): CryptoRowSummary[] {
  if (!response) return [];
  const items = [...response.popular, ...response.trending, ...response.dailyRaisers, ...response.dailyFallers];

  return symbols.flatMap((symbol) => {
    const item = items.find((candidate) => candidate.name === symbol);
    if (item) {
      return [{ instrumentId: item.instrumentId, symbol, label: `${item.displayName} (${symbol})`, price: item.price }];
    }
    if (response.name === symbol) {
      return [
        {
          instrumentId: response.instrumentId,
          symbol,
          label: `${response.displayName} (${symbol})`,
          price: response.marketData.priceData.price,
        },
      ];
    }
    return [];
  });
}
