import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { JsonValue } from "@/lib/ai/chat-message";

// The quotes that the agent reads, from the same public sources as app/api/market, without
// going through that route: the turn runs on the server already.

export interface MarketFailure {
  code: "unavailable";
}

export interface DollarRate {
  name: string;
  buy: number | null;
  sell: number | null;
}

export const QUOTE_MARKETS = ["acciones", "bonos", "cedears", "letras", "bitcoin"] as const;
export type QuoteMarket = (typeof QUOTE_MARKETS)[number];

export interface Quote {
  symbol: string;
  price: number;
  /** Of the day, in percent. Null: the source did not say it. */
  changePercent: number | null;
}

export interface MarketData {
  dollarRates(): Promise<Result<DollarRate[], MarketFailure>>;
  quotes(market: QuoteMarket): Promise<Result<Quote[], MarketFailure>>;
}

const MARKET_MS = 8_000;

/** The sources of app/api/market. */
const SOURCES: Readonly<Record<QuoteMarket | "dolar", string>> = {
  dolar: "https://dolarapi.com/v1/dolares",
  acciones: "https://data912.com/live/arg_stocks",
  bonos: "https://data912.com/live/arg_bonds",
  cedears: "https://data912.com/live/arg_cedears",
  letras: "https://data912.com/live/arg_notes",
  // The instrument of Bitcoin in eToro, as lib/agent/market-context reads it.
  bitcoin: "https://www.etoro.com/api/marketing-seo/v1/instruments/100000/es",
};

const number = z.number().finite();

const dollarsSchema = z.array(
  z.object({ nombre: z.string(), compra: number.nullable().catch(null), venta: number.nullable().catch(null) }),
);

const listSchema = z.array(
  z.object({ symbol: z.string(), c: number.optional(), price: number.optional(), pct_change: number.optional() }),
);

const cryptoSchema = z.object({
  displayName: z.string(),
  marketData: z.object({ currentPrice: number, dailyChangePercent: number.optional() }),
});

/** As the market page of the app asks (app/api/market): eToro answers only a browser. */
const BROWSER_HEADERS: Readonly<Record<string, string>> = {
  Accept: "application/json",
  "Accept-Language": "es-US,es;q=0.9,en;q=0.8",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  "sec-ch-ua": '"Chromium";v="142", "Google Chrome";v="142", "Not_A Brand";v="99"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "cross-site",
};

export interface MarketRequest {
  signal: AbortSignal;
  headers: Readonly<Record<string, string>>;
}

export type FetchJson = (url: string, request: MarketRequest) => Promise<Response>;

async function read(fetchJson: FetchJson, url: string): Promise<Result<JsonValue, MarketFailure>> {
  try {
    const response = await fetchJson(url, { signal: AbortSignal.timeout(MARKET_MS), headers: BROWSER_HEADERS });
    if (!response.ok) return err({ code: "unavailable" });
    return ok(z.json().parse(await response.json()));
  } catch {
    return err({ code: "unavailable" });
  }
}

function quotesOf(market: QuoteMarket, data: JsonValue): Quote[] | null {
  if (market === "bitcoin") {
    const parsed = cryptoSchema.safeParse(data);
    if (!parsed.success) return null;
    const { currentPrice, dailyChangePercent } = parsed.data.marketData;
    return [{ symbol: "BTC", price: currentPrice, changePercent: dailyChangePercent ?? null }];
  }
  const parsed = listSchema.safeParse(data);
  if (!parsed.success) return null;
  return parsed.data.flatMap(({ symbol, c, price, pct_change: change }) => {
    const value = c ?? price;
    return value === undefined ? [] : [{ symbol, price: value, changePercent: change ?? null }];
  });
}

/** `fetchJson` is `fetch` in the app, and a stub in the tests. */
export function createMarketData(fetchJson: FetchJson): MarketData {
  return {
    async dollarRates() {
      const data = await read(fetchJson, SOURCES.dolar);
      if (!data.ok) return data;
      const parsed = dollarsSchema.safeParse(data.value);
      if (!parsed.success) return err({ code: "unavailable" });
      return ok(parsed.data.map(({ nombre, compra, venta }) => ({ name: nombre, buy: compra, sell: venta })));
    },
    async quotes(market) {
      const data = await read(fetchJson, SOURCES[market]);
      if (!data.ok) return data;
      const quotes = quotesOf(market, data.value);
      return quotes ? ok(quotes) : err({ code: "unavailable" });
    },
  };
}
