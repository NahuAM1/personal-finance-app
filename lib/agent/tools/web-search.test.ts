import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { searchWebOrFail } from "@/lib/agent/web-search";

// The search of the agent's tool (lib/agent/web-search): a search that fails is a failure,
// not "nothing found", and it stops when its signal says so. Nothing reaches a network.

interface Asked {
  url: string;
  signal: AbortSignal | null;
}

let asked: Asked[];

function answering(reply: (url: string) => Response): void {
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    const url = String(input);
    asked.push({ url, signal: init.signal ?? null });
    return reply(url);
  });
}

beforeEach(() => {
  asked = [];
  vi.stubEnv("TAVILY_API_KEY", "");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("searchWebOrFail", () => {
  it("answers what a source found, asking it with the signal", async () => {
    answering(() => Response.json(["plazo fijo", ["Plazo fijo"], ["Un depósito a plazo."], ["https://es.wikipedia.org/wiki/Plazo_fijo"]]));
    const signal = new AbortController().signal;

    const found = await searchWebOrFail("plazo fijo", signal);

    expect(found).toEqual({
      ok: true,
      value: [{ title: "Plazo fijo", content: "Un depósito a plazo.", url: "https://es.wikipedia.org/wiki/Plazo_fijo" }],
    });
    expect(asked.map(({ signal: sent }) => sent)).toEqual([signal]);
  });

  it("answers nothing found when a source answered without results", async () => {
    answering(() => Response.json(["xyz", [], [], []]));

    expect(await searchWebOrFail("xyz", new AbortController().signal)).toEqual({ ok: true, value: [] });
  });

  it("fails when no source answered", async () => {
    answering(() => new Response("down", { status: 503 }));

    expect(await searchWebOrFail("dólar", new AbortController().signal)).toEqual({ ok: false, error: { code: "unavailable" } });
  });

  it("asks Tavily first when there is a key, and falls back when it fails", async () => {
    vi.stubEnv("TAVILY_API_KEY", "tvly-test");
    answering((url) =>
      url.includes("tavily") ? new Response("down", { status: 500 }) : Response.json(["a", ["A"], ["B"], ["https://c"]]),
    );

    const found = await searchWebOrFail("a", new AbortController().signal);

    expect(found.ok && found.value).toHaveLength(1);
    expect(asked.map(({ url }) => new URL(url).host)).toEqual(["api.tavily.com", "es.wikipedia.org"]);
  });

  it("does not ask again once its signal aborted", async () => {
    const stop = new AbortController();
    answering(() => {
      stop.abort();
      throw new DOMException("aborted", "AbortError");
    });
    vi.stubEnv("TAVILY_API_KEY", "tvly-test");

    expect(await searchWebOrFail("a", stop.signal)).toEqual({ ok: false, error: { code: "unavailable" } });
    expect(asked).toHaveLength(1);
  });
});
