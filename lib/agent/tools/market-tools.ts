import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Failure, Result } from "@/lib/result";
import { defineTool, lineOfText, maybe } from "@/lib/ai/agent-tool";
import type { AgentTool, ToolError } from "@/lib/ai/agent-tool";
import type { ChangeLog } from "./change-log";
import { QUOTE_MARKETS } from "./market-data";
import type { MarketData } from "./market-data";

// What the agent reads outside of the person's data: quotes and the web. And the scanner of
// receipts, which the app opens for the person.

export interface SearchResult {
  title: string;
  content: string;
  url: string;
}

export interface SearchFailure {
  /** limit_reached: the person searched as much as a day allows (lib/attempt-limits, web_search). */
  code: "unavailable" | "limit_reached";
}

/**
 * `searchWebOrFail` of lib/agent/web-search in the app: nothing found is an empty list, a
 * search that could not be done is a failure. It stops when `signal` aborts.
 */
export type WebSearch = (query: string, signal: AbortSignal) => Promise<Result<SearchResult[], SearchFailure>>;

/**
 * The search, while `allow` says that the person is within their limit: it counts each one.
 * The searches are paid with the app's key, whoever pays the AI that asks for them.
 */
export function limitedSearch(search: WebSearch, allow: () => Promise<boolean>): WebSearch {
  return async (query, signal) => {
    if (!(await allow())) return err({ code: "limit_reached" });
    return search(query, signal);
  };
}

export interface MarketToolDeps {
  market: MarketData;
  search: WebSearch;
  /** How long a search may take: then its requests are aborted. */
  searchMs: number;
  log: ChangeLog;
}

const MAX_QUOTES = 10;
const MAX_RESULTS = 5;
const MAX_RESULT_LENGTH = 600;

/** What the search found in time. One that throws, or is late, failed. */
async function searchInTime(search: WebSearch, query: string, ms: number): Promise<Result<SearchResult[], SearchFailure>> {
  const signal = AbortSignal.timeout(ms);
  const late = new Promise<Failure<SearchFailure>>((resolve) => {
    signal.addEventListener("abort", () => resolve(err({ code: "unavailable" })), { once: true });
  });
  try {
    return await Promise.race([search(query, signal), late]);
  } catch {
    return err({ code: "unavailable" });
  }
}

function noQuotes(): Failure<ToolError> {
  return err({ code: "unavailable", message: "Las cotizaciones no responden ahora. Probá más tarde." });
}

export function createMarketTools({ market, search, searchMs, log }: MarketToolDeps): AgentTool[] {
  return [
    defineTool({
      name: "get_dollar_rates",
      description: "The quotes of the dollar in Argentina today: oficial, blue, bolsa (MEP), CCL, tarjeta...",
      inputSchema: z.strictObject({}),
      async handle() {
        const rates = await market.dollarRates();
        if (!rates.ok) return noQuotes();
        return ok({ rates: rates.value.map(({ name, buy, sell }) => ({ name, buy, sell })) });
      },
    }),

    defineTool({
      name: "get_market_quotes",
      description:
        "Prices of the day of the Argentine market (acciones, bonos, cedears, letras) or of bitcoin, with their change in percent.",
      inputSchema: z.strictObject({
        market: z.enum(QUOTE_MARKETS),
        symbols: maybe(z.array(z.string().max(20)).max(MAX_QUOTES)).describe(
          "Tickers, as GGAL or AL30. Leave it out for the first ones of the list.",
        ),
      }),
      async handle({ market: which, symbols }) {
        const quotes = await market.quotes(which);
        if (!quotes.ok) return noQuotes();
        const wanted = symbols?.map((symbol) => symbol.trim().toUpperCase()) ?? null;
        const chosen = wanted ? quotes.value.filter(({ symbol }) => wanted.includes(symbol.toUpperCase())) : quotes.value;
        return ok({
          quotes: chosen.slice(0, MAX_QUOTES).map(({ symbol, price, changePercent }) => ({
            symbol,
            price,
            change_percent: changePercent,
          })),
        });
      },
    }),

    defineTool({
      name: "search_web",
      description:
        "Searches the web. Only when the person asked for it, or said yes when you offered it, and their data does not answer.",
      inputSchema: z.strictObject({ query: lineOfText(200) }),
      async handle({ query }) {
        const found = await searchInTime(search, query, searchMs);
        if (!found.ok && found.error.code === "limit_reached") {
          return err({
            code: "limit_reached",
            message: "Llegaste al límite de búsquedas en la web por hoy. Probá de nuevo mañana.",
          });
        }
        if (!found.ok) {
          return err({ code: "unavailable", message: "La búsqueda en la web no respondió. No hay resultados." });
        }
        return ok({
          results: found.value.slice(0, MAX_RESULTS).map(({ title, content, url }) => ({
            title: title.slice(0, 200),
            content: content.slice(0, MAX_RESULT_LENGTH),
            url: url.slice(0, 500),
          })),
        });
      },
    }),

    defineTool({
      name: "open_receipt_scanner",
      description: "Opens the scanner of receipts (tickets) of the app, when the person wants to scan one.",
      inputSchema: z.strictObject({}),
      async handle() {
        log.ask("open_receipt_scanner");
        return ok({ opened: true });
      },
    }),
  ];
}
