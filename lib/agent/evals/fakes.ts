import { err, ok } from "@/lib/result";
import type { DollarRate, MarketData, Quote, QuoteMarket } from "@/lib/agent/tools/market-data";
import type { SearchResult, WebSearch } from "@/lib/agent/tools/market-tools";
import type { RateSource } from "@/lib/agent/tools/money";

// What the agent reads outside of the person's data, fixed for the eval: the same quotes and
// rates on every run, and no request to any host but the model's.

/** Pesos for one unit, on any day: the sell price of the oficial dollar of `DOLLAR_RATES`. */
const PESOS_PER_UNIT: ReadonlyMap<string, number> = new Map([
  ["USD", 1_230],
  ["EUR", 1_340],
]);

export const FAKE_RATES: RateSource = {
  async rate(from, to) {
    const rate = to === "ARS" ? PESOS_PER_UNIT.get(from) : null;
    return rate ? ok(rate) : err({ code: "unavailable" });
  },
};

/** As dolarapi.com names them. */
export const DOLLAR_RATES: readonly DollarRate[] = [
  { name: "Oficial", buy: 1_180, sell: 1_230 },
  { name: "Blue", buy: 1_390, sell: 1_410 },
  { name: "Bolsa", buy: 1_398, sell: 1_402 },
  { name: "Contado con liquidación", buy: 1_405, sell: 1_415 },
  { name: "Tarjeta", buy: null, sell: 1_599 },
];

const QUOTES: { readonly [market in QuoteMarket]: readonly Quote[] } = {
  acciones: [
    { symbol: "GGAL", price: 6_480, changePercent: 1.2 },
    { symbol: "YPFD", price: 41_950, changePercent: -0.5 },
  ],
  bonos: [
    { symbol: "AL30", price: 84_300, changePercent: 0.3 },
    { symbol: "GD30", price: 86_100, changePercent: 0.4 },
  ],
  cedears: [{ symbol: "AAPL", price: 18_250, changePercent: 0.8 }],
  letras: [{ symbol: "S31E7", price: 104_200, changePercent: 0.1 }],
  bitcoin: [{ symbol: "BTC", price: 97_500, changePercent: -1.4 }],
};

export const FAKE_MARKET: MarketData = {
  async dollarRates() {
    return ok([...DOLLAR_RATES]);
  },
  async quotes(market) {
    return ok([...QUOTES[market]]);
  },
};

const SEARCH_RESULTS: readonly SearchResult[] = [
  {
    title: "Resultado de prueba del eval",
    content: "Un texto fijo: el eval no busca en la web.",
    url: "https://example.com/eval",
  },
];

export const fakeSearch: WebSearch = async () => ok([...SEARCH_RESULTS]);
