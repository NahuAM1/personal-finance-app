import { describe, expect, it } from "vitest";
import { findModel, listModels } from "@/lib/ai/model-registry";
import type { AiProvider } from "@/lib/ai/model-registry";
import { MONTH_DAYS, MONTH_USES, monthlyCost } from "./monthly-cost";

describe("monthlyCost", () => {
  it("is of a month of this app: the agent, the receipts, the dictations and the recommendations", () => {
    expect(MONTH_DAYS).toBe(30);
    expect(MONTH_USES).toEqual({
      chat: { perMonth: 300, readTokens: 12_000, writtenTokens: 500, photos: 0 },
      receipt_scan: { perMonth: 20, readTokens: 2_500, writtenTokens: 1_000, photos: 1 },
      dictation: { perMonth: 60, readTokens: 2_500, writtenTokens: 150, photos: 0 },
      shopping_recommendations: { perMonth: 4, readTokens: 5_000, writtenTokens: 1_500, photos: 0 },
    });
  });

  it.each<[AiProvider, string, number]>([
    ["anthropic", "claude-haiku-5-5", 0.48],
    ["openai", "gpt-6-luna", 0.48],
    ["google", "gemini-3.5-flash-lite", 1.62],
    ["deepseek", "deepseek-flash", 0.69],
    ["anthropic", "claude-opus-5-5", 19.09],
  ])("goes by the prices of the registry and the photos of its provider: %s %s", (provider, id, dollars) => {
    const model = findModel(provider, id);
    expect(model && monthlyCost(model)).toBe(dollars);
  });

  it("leaves out the receipts of a model that reads no photos: they are not scanned with it", () => {
    const model = findModel("deepseek", "deepseek-v4-pro");
    expect(model?.imageInput).toBe(false);
    expect(model && monthlyCost(model)).toBe(2.81);
  });

  it("adds up what each use reads and writes, at the price of each token", () => {
    for (const provider of ["anthropic", "openai", "google", "deepseek"] as const) {
      for (const model of listModels(provider)) {
        const free = { ...model, inputPrice: 0, outputPrice: 0 };
        expect(monthlyCost(free)).toBe(0);
        expect(monthlyCost({ ...model, inputPrice: 0 })).toBeGreaterThan(0);
      }
    }
  });
});
