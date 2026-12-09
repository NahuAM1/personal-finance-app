import type { UserAppMetadata } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_APP_AI_MODEL,
  includedAi,
  includesAppAi,
  readAppAi,
  roleFromAppMetadata,
} from "./app-ai";
import { findModel } from "./model-registry";

// Ported from AUREN's src/modules/ai/auren-ai.test.ts. The app's AI is Gemini, and its key
// is the GEMINI_API_KEY that the rest of the app already uses.

const KEY = ["some", "key", "of", "a", "provider"].join("-");

const VARIABLES = {
  APP_AI_PROVIDER: "google",
  APP_AI_MODEL: "gemini-3.5-flash-lite",
  GEMINI_API_KEY: KEY,
  APP_AI_DAILY_MESSAGES: "15",
  APP_AI_MONTHLY_USD: "20",
};

type Variable = keyof typeof VARIABLES;

/** None of its own: GEMINI_API_KEY stays, since the rest of the app uses it. */
const NONE_OF_ITS_OWN = {
  APP_AI_PROVIDER: "",
  APP_AI_MODEL: "",
  APP_AI_DAILY_MESSAGES: "",
  APP_AI_MONTHLY_USD: "",
};

function stub(changes: Partial<{ [name in Variable]: string }> = {}): void {
  for (const [name, value] of Object.entries({ ...VARIABLES, ...changes })) vi.stubEnv(name, value);
}

describe("includesAppAi", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["free", false],
    ["premium", true],
    ["admin", true],
  ] as const)("%s: %s", (role, included) => {
    stub();
    expect(includesAppAi(role)).toBe(included);
    stub(NONE_OF_ITS_OWN);
    expect(includesAppAi(role)).toBe(false);
  });
});

describe("includedAi", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["free", null],
    ["premium", { dailyMessages: 15 }],
    ["admin", { dailyMessages: null }],
  ] as const)("is what the plan of %s includes, and nothing else of it: %j", (role, included) => {
    stub();
    // It goes to the browser: neither the key, nor the provider, nor what the app spends.
    expect(includedAi(role)).toEqual(included);
  });

  it.each(["free", "premium", "admin"] as const)("is nothing for %s without the variables", (role) => {
    stub({ ...NONE_OF_ITS_OWN, GEMINI_API_KEY: "" });
    expect(includedAi(role)).toBeNull();
  });
});

describe("readAppAi", () => {
  const logged = vi.spyOn(console, "error");

  beforeEach(() => {
    logged.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is the connection that the app pays, with its limits", () => {
    stub();

    expect(readAppAi()).toEqual({
      connection: { provider: "google", model: "gemini-3.5-flash-lite", apiKey: KEY, baseUrl: null },
      dailyMessages: 15,
      monthlyLimitMicros: 20_000_000,
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it("is Gemini with the key of GEMINI_API_KEY when it names no provider nor model", () => {
    stub({ APP_AI_PROVIDER: "", APP_AI_MODEL: "" });

    expect(readAppAi()?.connection).toEqual({
      provider: "google",
      model: DEFAULT_APP_AI_MODEL,
      apiKey: KEY,
      baseUrl: null,
    });
    // Its price is known: what the app spends could not be counted otherwise.
    expect(findModel("google", DEFAULT_APP_AI_MODEL)).not.toBeNull();
    expect(logged).not.toHaveBeenCalled();
  });

  it("is null without its variables, and that is not a mistake, also with GEMINI_API_KEY", () => {
    stub(NONE_OF_ITS_OWN);
    expect(readAppAi()).toBeNull();

    stub({ ...NONE_OF_ITS_OWN, GEMINI_API_KEY: "" });
    expect(readAppAi()).toBeNull();
    expect(logged).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<{ [name in Variable]: string }>]>([
    ["only some of them", { APP_AI_MONTHLY_USD: "" }],
    ["a provider and nothing else", { ...NONE_OF_ITS_OWN, APP_AI_PROVIDER: "google" }],
    ["no key", { GEMINI_API_KEY: "" }],
    ["a limit that makes no sense", { APP_AI_DAILY_MESSAGES: "0" }],
    ["a provider that the app does not know", { APP_AI_PROVIDER: "mistral" }],
    ["a model that the app does not know, so nor its price", { APP_AI_MODEL: "gemini-99" }],
    ["a model of another provider", { APP_AI_PROVIDER: "openai" }],
    ["another provider, whose key is not GEMINI_API_KEY", { APP_AI_PROVIDER: "anthropic", APP_AI_MODEL: "claude-haiku-5-5" }],
    ["a server of its own, whose prices are not known", { APP_AI_PROVIDER: "openai_compatible" }],
    ["a provider of the prototype of an object", { APP_AI_PROVIDER: "constructor" }],
  ])("is null with %s, and says why without the key", (_case, changes) => {
    stub(changes);

    expect(readAppAi()).toBeNull();
    expect(logged).toHaveBeenCalledOnce();
    const said = JSON.stringify(logged.mock.calls);
    expect(said).toMatch(/APP_AI_|GEMINI_API_KEY/);
    expect(said).not.toContain(KEY);
  });
});

describe("roleFromAppMetadata", () => {
  // The same field that app/api/agent/route.ts reads: `user.app_metadata.role`.
  it.each<[string, UserAppMetadata | null, string]>([
    ["premium", { role: "premium" }, "premium"],
    ["admin", { role: "admin" }, "admin"],
    ["free", { role: "free" }, "free"],
    ["missing", { provider: "email" }, "free"],
    ["null", { role: null }, "free"],
    ["unknown", { role: "owner" }, "free"],
    ["in capitals", { role: "Premium" }, "free"],
    ["a list", { role: ["admin"] }, "free"],
    ["of nothing at all", null, "free"],
  ])("is %s", (_case, metadata, role) => {
    expect(roleFromAppMetadata(metadata)).toBe(role);
  });
});
