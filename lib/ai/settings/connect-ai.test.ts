import { describe, expect, it } from "vitest";
import {
  AI_SETTINGS_HREF,
  CONNECT_AI_LABEL,
  asksForAiSettings,
  offersToConnectAi,
  routeProblemOf,
} from "./connect-ai";

describe("the action that connects the person's own AI", () => {
  it.each([
    "no_key",
    "rejected_key",
    "unreadable_key",
    "model_without_photos",
    "not_allowed",
    "daily_limit",
    "month_limit",
    // Their own AI, with another model or server, gets past these too.
    "model_unavailable",
    "no_tool_support",
    "invalid_base_url",
  ])("comes with a refusal of %s", (code) => {
    expect(offersToConnectAi(code)).toBe(true);
  });

  it.each([
    "unavailable",
    "no_credit",
    "timed_out",
    "invalid_output",
    "photo_too_large",
    "constructor",
    "toString",
    "",
    null,
  ])("does not come with %j", (code) => {
    expect(offersToConnectAi(code)).toBe(false);
  });

  it("is called as the row of Configuración that it opens", () => {
    expect(CONNECT_AI_LABEL).toBe("Conectar tu IA");
  });

  it("opens the settings of the AI on the home page", () => {
    const url = new URL(AI_SETTINGS_HREF, "https://app.example");
    expect(url.pathname).toBe("/");
    expect(asksForAiSettings(url.search)).toBe(true);
  });
});

describe("asksForAiSettings", () => {
  it.each([
    ["?settings=ai", true],
    ["?tab=tickets&settings=ai", true],
    ["settings=ai", true],
    ["", false],
    ["?settings=other", false],
    ["?settings=AI", false],
  ])("of %j is %s", (search, expected) => {
    expect(asksForAiSettings(search)).toBe(expected);
  });
});

describe("routeProblemOf", () => {
  function reply(body: string, status = 403): Response {
    return new Response(body, { status, headers: { "Content-Type": "application/json" } });
  }

  it("reads the sentence of the route and its code", async () => {
    const body = JSON.stringify({ error: "Conectá tu propia IA en Configuración.", code: "no_key" });
    expect(await routeProblemOf(reply(body))).toEqual({
      message: "Conectá tu propia IA en Configuración.",
      code: "no_key",
    });
  });

  it.each([
    ["no JSON", "<html>Gateway Timeout</html>"],
    ["no object", "[1, 2]"],
    ["empty fields", JSON.stringify({ error: " ", code: 7 })],
  ])("is nothing of %s", async (_, body) => {
    expect(await routeProblemOf(reply(body, 504))).toEqual({ message: null, code: null });
  });

  it("keeps the sentence of a route without a code", async () => {
    expect(await routeProblemOf(reply(JSON.stringify({ error: "No image provided" }), 400))).toEqual({
      message: "No image provided",
      code: null,
    });
  });
});
