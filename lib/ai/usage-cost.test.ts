import { describe, expect, it } from "vitest";
import { estimateCostMicros } from "./usage-cost";

const USAGE = { inputTokens: 1000, outputTokens: 200, cachedInputTokens: 900 };

describe("estimateCostMicros", () => {
  it.each([
    ["anthropic", "claude-sonnet-5-5", 1000 * 2 + 200 * 10],
    ["openai", "gpt-6-luna", 1000 * 0.1 + 200 * 0.5],
    ["deepseek", "deepseek-flash", 1000 * 0.15 + 200 * 0.6],
  ] as const)("goes by the prices of %s %s", (provider, model, micros) => {
    expect(estimateCostMicros({ provider, model }, USAGE)).toBe(micros);
  });

  it("is a whole number", () => {
    const usage = { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 };
    expect(estimateCostMicros({ provider: "openai", model: "gpt-6-luna" }, usage)).toBe(1);
  });

  it.each([
    ["openai_compatible", "acme/llm"],
    ["openai", "gpt-unknown"],
  ] as const)("does not know the price of %s %s", (provider, model) => {
    expect(estimateCostMicros({ provider, model }, USAGE)).toBeNull();
  });
});
