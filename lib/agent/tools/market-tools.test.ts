import { describe, expect, it } from "vitest";
import { err, ok } from "@/lib/result";
import type { JsonObject, JsonValue } from "@/lib/ai/chat-message";
import type { ToolSession } from "@/lib/ai/agent-tool";
import { ChangeLog } from "./change-log";
import { APP_TIME_ZONE } from "@/lib/dates/local-time";
import { createMarketData } from "./market-data";
import type { FetchJson } from "./market-data";
import { createMarketTools, limitedSearch } from "./market-tools";
import type { WebSearch } from "./market-tools";

// The dollar, the market and the web: what the agent says of them comes from these answers.

const SESSION: ToolSession = {
  userId: "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1",
  timeZone: APP_TIME_ZONE,
  now: new Date("2026-12-07T15:00:00Z"),
  messageId: "m-1",
  heightCm: null,
};

const ANSWERS: ReadonlyMap<string, JsonValue> = new Map<string, JsonValue>([
  [
    "https://dolarapi.com/v1/dolares",
    [
      { nombre: "Oficial", compra: 1_000, venta: 1_050 },
      { nombre: "Blue", compra: 1_200, venta: "no" },
    ],
  ],
  [
    "https://data912.com/live/arg_stocks",
    [
      { symbol: "GGAL", c: 6_100.5, pct_change: 1.25 },
      { symbol: "YPFD", c: 40_000 },
      { symbol: "SIN", pct_change: 3 },
    ],
  ],
]);

const markets: FetchJson = async (url) => {
  const body = ANSWERS.get(url);
  return body === undefined ? new Response("down", { status: 503 }) : Response.json(body);
};

const nothingFound: WebSearch = async () => ok([]);

function setup(
  fetchJson: FetchJson = markets,
  search: WebSearch = nothingFound,
): { log: ChangeLog; run: (name: string, input: JsonValue) => Promise<JsonObject> } {
  const log = new ChangeLog();
  const tools = createMarketTools({ market: createMarketData(fetchJson), search, searchMs: 50, log });
  const run = async (name: string, input: JsonValue): Promise<JsonObject> => {
    const tool = tools.find((one) => one.name === name);
    if (!tool) throw new Error(`No tool ${name}`);
    return tool.run(input, SESSION);
  };
  return { log, run };
}

describe("get_dollar_rates", () => {
  it("answers the quotes of the day, without what is not a number", async () => {
    const { run } = setup();

    expect(await run("get_dollar_rates", {})).toEqual({
      ok: true,
      rates: [
        { name: "Oficial", buy: 1_000, sell: 1_050 },
        { name: "Blue", buy: 1_200, sell: null },
      ],
    });
  });

  it("says that the quotes are not available when their source is not", async () => {
    const { run } = setup(async () => new Response("down", { status: 500 }));

    expect(await run("get_dollar_rates", {})).toMatchObject({ ok: false, error: "unavailable" });
  });
});

describe("the sources of the market", () => {
  it("are asked as a browser asks them, as the market page of the app does", async () => {
    const asked: Headers[] = [];
    const { run } = setup(async (url, init) => {
      asked.push(new Headers(init.headers));
      return url.includes("etoro")
        ? Response.json({ displayName: "Bitcoin", marketData: { currentPrice: 90_000, dailyChangePercent: -1.5 } })
        : markets(url, init);
    });

    const output = await run("get_market_quotes", { market: "bitcoin" });

    expect(output).toEqual({ ok: true, quotes: [{ symbol: "BTC", price: 90_000, change_percent: -1.5 }] });
    expect(asked[0]?.get("user-agent")).toMatch(/^Mozilla\/5\.0 /);
    expect(asked[0]?.get("accept")).toBe("application/json");
    expect(asked[0]?.get("sec-fetch-mode")).toBe("cors");
  });
});

describe("get_market_quotes", () => {
  it("answers the prices of the symbols asked for", async () => {
    const { run } = setup();

    expect(await run("get_market_quotes", { market: "acciones", symbols: ["ggal "] })).toEqual({
      ok: true,
      quotes: [{ symbol: "GGAL", price: 6_100.5, change_percent: 1.25 }],
    });
  });

  it("leaves out the ones without a price", async () => {
    const { run } = setup();

    const output = await run("get_market_quotes", { market: "acciones" });

    expect(output).toMatchObject({ quotes: [{ symbol: "GGAL" }, { symbol: "YPFD", change_percent: null }] });
  });

  it.each([
    ["a market that does not answer", { market: "bonos" }, "unavailable"],
    ["a market that it does not know", { market: "forex" }, "invalid_input"],
  ])("refuses %s", async (_case, input, code) => {
    const { run } = setup();

    expect(await run("get_market_quotes", input)).toMatchObject({ ok: false, error: code });
  });
});

describe("search_web", () => {
  it("answers short results", async () => {
    const long = "x".repeat(2_000);
    const { run } = setup(markets, async () => ok([{ title: "Plazo fijo", content: long, url: "https://example.com" }]));

    const output = await run("search_web", { query: "tasa plazo fijo" });

    expect(output).toEqual({
      ok: true,
      results: [{ title: "Plazo fijo", content: "x".repeat(600), url: "https://example.com" }],
    });
  });

  it("answers that nothing was found when the search found nothing", async () => {
    const { run } = setup();

    expect(await run("search_web", { query: "dólar" })).toEqual({ ok: true, results: [] });
  });

  it.each([
    ["fails", (async () => err({ code: "unavailable" })) satisfies WebSearch],
    [
      "throws",
      (async () => {
        throw new Error("down");
      }) satisfies WebSearch,
    ],
  ])("is a failure, not an empty answer, when the search %s", async (_case, search) => {
    const { run } = setup(markets, search);

    expect(await run("search_web", { query: "dólar" })).toEqual({
      ok: false,
      error: "unavailable",
      message: "La búsqueda en la web no respondió. No hay resultados.",
    });
  });

  it("aborts a search that takes too long, and says that it failed", async () => {
    let aborted = false;
    const { run } = setup(markets, (_query, signal) => {
      const { promise, resolve } = Promise.withResolvers<Awaited<ReturnType<WebSearch>>>();
      signal.addEventListener("abort", () => {
        aborted = true;
        resolve(err({ code: "unavailable" }));
      });
      return promise;
    });

    expect(await run("search_web", { query: "dólar" })).toMatchObject({ ok: false, error: "unavailable" });
    expect(aborted).toBe(true);
  });

  it("says that the person searched too much today when the limit of the day stops it", async () => {
    const { run } = setup(markets, async () => err({ code: "limit_reached" }));

    expect(await run("search_web", { query: "dólar" })).toEqual({
      ok: false,
      error: "limit_reached",
      message: "Llegaste al límite de búsquedas en la web por hoy. Probá de nuevo mañana.",
    });
  });
});

describe("limitedSearch", () => {
  it("searches while the person is within the limit, with the query and the signal", async () => {
    const asked: [string, AbortSignal][] = [];
    const counted: string[] = [];
    const search = limitedSearch(
      async (query, signal) => {
        asked.push([query, signal]);
        return ok([]);
      },
      async () => {
        counted.push("search");
        return true;
      },
    );
    const signal = new AbortController().signal;

    expect(await search("dólar", signal)).toEqual(ok([]));
    expect(counted).toEqual(["search"]);
    expect(asked).toEqual([["dólar", signal]]);
  });

  it("does not search past the limit: the search is paid with the app's key", async () => {
    const asked: string[] = [];
    const search = limitedSearch(
      async (query) => {
        asked.push(query);
        return ok([]);
      },
      async () => false,
    );

    expect(await search("dólar", new AbortController().signal)).toEqual(err({ code: "limit_reached" }));
    expect(asked).toEqual([]);
  });
});

describe("open_receipt_scanner", () => {
  it("asks the app to open it", async () => {
    const { log, run } = setup();

    expect(await run("open_receipt_scanner", {})).toEqual({ ok: true, opened: true });
    expect(log.actions()).toEqual(["open_receipt_scanner"]);
  });
});
