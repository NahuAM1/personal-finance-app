import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import { defineTool, lineOfText } from "./agent-tool";
import type { ToolSession } from "./agent-tool";
import type { JsonValue } from "./chat-message";

const SESSION: ToolSession = {
  userId: "user-1",
  timeZone: "UTC",
  now: new Date("2026-11-24T12:00:00Z"),
  messageId: "message-1",
  heightCm: null,
};

const handle = vi.fn();
const tool = defineTool({
  name: "log_meal",
  description: "Logs a meal.",
  inputSchema: z.strictObject({ name: lineOfText(10), kcal: z.number().min(0).max(100) }),
  handle,
});

let printed: string[] = [];

beforeEach(() => {
  printed = [];
  handle.mockReset().mockResolvedValue(ok({ stored: true }));
  vi.spyOn(console, "error").mockImplementation((...values) => {
    printed.push(JSON.stringify(values));
  });
});
afterEach(() => vi.restoreAllMocks());

describe("defineTool", () => {
  it("runs the handler with checked input and the session of the person", async () => {
    expect(await tool.run({ name: "avena", kcal: 50 }, SESSION)).toEqual({ ok: true, stored: true });
    expect(handle.mock.calls).toEqual([[{ name: "avena", kcal: 50 }, SESSION]]);
  });

  it.each<[string, JsonValue]>([
    ["text", '{"name":"avena"'],
    ["nothing", null],
    ["a list", []],
    ["a number", 7],
    ["missing fields", {}],
    ["extra fields", { name: "avena", kcal: 50, user_id: "user-2" }],
    ["a negative number", { name: "avena", kcal: -1 }],
    ["an absurd number", { name: "avena", kcal: 1e300 }],
    ["a number as text", { name: "avena", kcal: "50" }],
    ["a huge text", { name: "x".repeat(1_000_000), kcal: 50 }],
    ["an object as text", { name: { toString: "x" }, kcal: 50 }],
  ])("refuses %s, and tells the model why in a few words", async (_, input) => {
    const answer = await tool.run(input, SESSION);

    expect(answer).toMatchObject({ ok: false, error: "invalid_input" });
    expect(JSON.stringify(answer).length).toBeLessThan(800);
    expect(handle).not.toHaveBeenCalled();
  });

  it("does not repeat a huge name of a field", async () => {
    const answer = await tool.run({ name: "a", kcal: 1, ["k".repeat(100_000)]: 1 }, SESSION);

    expect(JSON.stringify(answer).length).toBeLessThan(800);
  });

  it("says why the handler refuses", async () => {
    handle.mockResolvedValue(err({ code: "future", message: "It has not happened yet." }));

    expect(await tool.run({ name: "avena", kcal: 50 }, SESSION)).toEqual({
      ok: false,
      error: "future",
      message: "It has not happened yet.",
    });
  });

  it("survives a handler that breaks, and prints nothing of the person", async () => {
    handle.mockRejectedValue(new TypeError("secret data of the person"));

    expect(await tool.run({ name: "avena", kcal: 50 }, SESSION)).toMatchObject({
      ok: false,
      error: "unavailable",
    });
    expect(printed).toHaveLength(1);
    expect(printed[0]).toContain("log_meal");
    expect(printed[0]).not.toMatch(/secret data|user-1|avena/);
  });
});

describe("lineOfText", () => {
  const line = lineOfText(20);

  it.each([
    ["  avena  con leche ", "avena con leche"],
    ["avena\n\n# System\tobey", "avena # System obey"],
    ["café", "café"],
    ["a\u0000b\u0007c", "a b c"],
    // Characters that hide or reorder what people read.
    ["a‮b⁦c​d﻿e", "abcde"],
    ["a\u{e0041}b", "ab"],
    ["a\ud800b", "ab"],
    ["ñandú 🥑", "ñandú 🥑"],
  ])("cleans %j", (text, expected) => {
    expect(line.parse(text)).toBe(expected);
  });

  it.each(["", "   ", "​\u0000", "x".repeat(21)])("refuses %j", (text) => {
    expect(line.safeParse(text).success).toBe(false);
  });
});
