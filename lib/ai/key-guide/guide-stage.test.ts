import { describe, expect, it } from "vitest";
import { NO_AI_ERRORS } from "@/lib/ai/settings/ai-form";
import type { AiChoice } from "@/lib/ai/settings/ai-form";
import { firstStage, needsAdvanced } from "./guide-stage";

const ANTHROPIC: AiChoice = { provider: "anthropic", model: "claude-haiku-5-5", baseUrl: null };

describe("firstStage", () => {
  it("guides who has nothing connected", () => {
    expect(firstStage(null, null)).toBe("choose");
  });

  it("goes straight to the field with a provider and a model of the list", () => {
    expect(firstStage(ANTHROPIC, null)).toBe("key");
  });

  it.each<[string, AiChoice, string | null]>([
    ["a model that left the list", { ...ANTHROPIC, model: "claude-0" }, null],
    [
      "another server",
      { provider: "openai_compatible", model: "acme/llm-1", baseUrl: "https://api.example.com/v1" },
      null,
    ],
    ["a model that was just chosen", ANTHROPIC, "why"],
  ])("shows every field with %s", (_, initial, reason) => {
    expect(firstStage(initial, reason)).toBe("advanced");
  });
});

describe("needsAdvanced", () => {
  it.each([
    { ...NO_AI_ERRORS, model: "model_unavailable" as const },
    { ...NO_AI_ERRORS, baseUrl: "base_url_not_api" as const },
  ])("shows the field that is wrong: %j", (fields) => {
    expect(needsAdvanced({ code: "invalid_input", fields })).toBe(true);
  });

  it("does not, with what the simple screen has", () => {
    expect(needsAdvanced(null)).toBe(false);
    expect(needsAdvanced({ code: "key_without_credit" })).toBe(false);
    expect(
      needsAdvanced({ code: "invalid_input", fields: { ...NO_AI_ERRORS, apiKey: "key_rejected" } }),
    ).toBe(false);
    expect(
      needsAdvanced({
        code: "invalid_input",
        fields: { ...NO_AI_ERRORS, provider: "provider_required" },
      }),
    ).toBe(false);
  });
});
