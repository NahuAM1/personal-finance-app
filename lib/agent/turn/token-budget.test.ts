import { describe, expect, it } from "vitest";
import type { ToolResultPart } from "@/lib/ai/chat-message";
import { fitResults } from "./token-budget";

function result(value: ToolResultPart["output"]["value"]): ToolResultPart {
  return { type: "tool-result", toolCallId: "a", toolName: "add_movement", output: { type: "json", value } };
}

describe("fitResults", () => {
  it("keeps whole what fits", () => {
    const whole = [result({ ok: true, movement: { id: "m-1", description: "Café" } })];
    expect(fitResults(whole, 10_000)).toEqual(whole);
  });

  it("keeps whether it worked and the ids of what was written when it does not fit", () => {
    const long = { id: "m-1", description: "x".repeat(20_000) };
    const [cut] = fitResults([result({ ok: true, movement: long, note: "y".repeat(100) })], 1_000) ?? [];

    expect(cut?.output.value).toEqual({ ok: true, movement: { id: "m-1" }, truncated: true });
  });

  it("is null when not even the short ones fit", () => {
    expect(fitResults([result({ ok: false, error: "not_found" })], 5)).toBeNull();
  });
});
