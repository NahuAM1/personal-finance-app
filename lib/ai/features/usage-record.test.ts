import { describe, expect, it } from "vitest";
import { sumUsageRecords } from "./usage-record";
import type { UsageRecord } from "./usage-record";

// A turn of the chat makes several calls and records one row of ai_usage for all of them.

function call(changes: Partial<UsageRecord> = {}): UsageRecord {
  return {
    provider: "google",
    model: "gemini-3.5-flash-lite",
    purpose: "chat",
    inputTokens: 1_000,
    outputTokens: 50,
    cachedInputTokens: 800,
    estimatedCostMicros: 425,
    outcome: "ok",
    paidBy: "app",
    ...changes,
  };
}

describe("sumUsageRecords", () => {
  it("adds up what every call took and cost, and keeps how the last one ended", () => {
    const summed = sumUsageRecords([call(), call({ inputTokens: 2_000, estimatedCostMicros: 725, outcome: "aborted" })]);

    expect(summed).toEqual(
      call({ inputTokens: 3_000, outputTokens: 100, cachedInputTokens: 1_600, estimatedCostMicros: 1_150, outcome: "aborted" }),
    );
  });

  it("has no cost when the price of one call is not known", () => {
    expect(sumUsageRecords([call(), call({ estimatedCostMicros: null })])?.estimatedCostMicros).toBeNull();
  });

  it("is nothing when there was no call", () => {
    expect(sumUsageRecords([])).toBeNull();
  });
});
