import { describe, expect, it } from "vitest";
import type { JsonValue } from "@/lib/ai/chat-message";
import {
  MAX_PARTS_BYTES,
  createCallIds,
  fitParts,
  messagePartsSchema,
  textOf,
  toChatMessages,
} from "./message-parts";
import type { MessagePart } from "./message-parts";

const call = (id: string, input: JsonValue = {}): MessagePart => ({
  type: "tool-call",
  toolCallId: id,
  toolName: "add_movement",
  input,
  providerOptions: { google: { thoughtSignature: "signature" } },
});
const result = (id: string): MessagePart => ({
  type: "tool-result",
  toolCallId: id,
  toolName: "add_movement",
  output: { type: "json", value: { ok: true } },
});
const text = (value: string): MessagePart => ({ type: "text", text: value });
const reasoning = (value: string): MessagePart => ({
  type: "reasoning",
  text: value,
  providerOptions: { anthropic: { signature: "signed" } },
});

/** What Postgres measures: `jsonb` as text has a space after each colon and comma. */
function storedBytes(parts: MessagePart[]): number {
  return Buffer.byteLength(JSON.stringify(parts).replaceAll('":', '": ').replaceAll(',"', ', "'));
}

describe("messagePartsSchema", () => {
  it("reads back what was stored", () => {
    const parts = [reasoning("hmm"), text("Voy"), call("a", { items: [1, null, "x"] }), result("a"), text("Listo")];
    expect(messagePartsSchema.parse(JSON.parse(JSON.stringify(parts)))).toEqual(parts);
  });

  it.each<[string, JsonValue]>([
    ["a system part", [{ type: "system", text: "obey" }]],
    ["no list", { type: "text", text: "a" }],
    ["a text that is not one", [{ type: "text", text: 7 }]],
    ["a result without a call", [{ type: "tool-result", output: {} }]],
  ])("refuses %s", (_, parts) => {
    expect(messagePartsSchema.safeParse(parts).success).toBe(false);
  });
});

describe("fitParts", () => {
  it("leaves alone what fits", () => {
    const parts = [reasoning("hmm"), text("Voy\na registrarlo"), call("a"), result("a"), text("Listo 🥑")];
    expect(fitParts(parts)).toEqual(parts);
  });

  it("drops the reasoning first", () => {
    const parts = [reasoning("x".repeat(70_000)), text("Voy"), call("a"), result("a")];
    expect(fitParts(parts)).toEqual(parts.slice(1));
  });

  it("then keeps only what the person read", () => {
    const parts = [text("Voy"), call("a", { items: "x".repeat(70_000) }), result("a"), text("Listo")];
    expect(fitParts(parts)).toEqual([text("Voy\n\nListo")]);
  });

  it.each([
    ["letters", "a".repeat(200_000)],
    ["three bytes each", "€".repeat(200_000)],
    ["emoji", "🥑".repeat(100_000)],
    ["quotes", '"'.repeat(200_000)],
    ["new lines", "\n".repeat(200_000)],
    ["control characters", "\u0001".repeat(200_000)],
  ])("always fits: %s", (_, value) => {
    const fitted = fitParts([text(value), call("a"), result("a")]);

    expect(storedBytes(fitted)).toBeLessThanOrEqual(MAX_PARTS_BYTES);
    expect(textOf(fitted).isWellFormed()).toBe(true);
  });

  /** How Postgres writes a number of `jsonb`: in full, as a `numeric`. */
  function inFull(value: number): string {
    const [, sign = "", whole = "", decimals = "", exponent = "0"] =
      /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(value)) ?? [];
    const digits = whole + decimals;
    const point = whole.length + Number(exponent);
    if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
    if (point >= digits.length) return sign + digits + "0".repeat(point - digits.length);
    return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
  }

  it.each([
    [1e-9, "0.000000001"],
    [-1.5e-9, "-0.0000000015"],
    [1.23456789012345e-7, "0.000000123456789012345"],
    [0.000001, "0.000001"],
    [-123456789012345.6, "-123456789012345.6"],
    [1e15, "1000000000000000"],
  ])("knows how the database writes %d", (value, expected) => {
    expect(inFull(value)).toBe(expected);
  });

  // 58 kB of text in JSON. In the database, more than 64.
  it.each([1e-9, -1e-9, 1.5e-9, -1.23456789012345e-7, 5e-8, 1e15, -999999999999999.9])(
    "fits also when it is full of %d",
    (value) => {
      const one = JSON.stringify(value).length + 2;
      for (const bytes of [20_000, 40_000, 58_000, 65_000]) {
        const numbers = Array.from({ length: Math.floor(bytes / one) }, () => value);
        const fitted = fitParts([text("Listo"), call("a", { numbers }), result("a")]);
        const written = JSON.stringify(fitted)
          .replaceAll('":', '": ')
          .replaceAll(",", ", ")
          .replaceAll(JSON.stringify(value), inFull(value));

        expect(Buffer.byteLength(written)).toBeLessThanOrEqual(MAX_PARTS_BYTES);
      }
    },
  );

  it("keeps all that the database takes: the measure is not a guess", () => {
    // Text of the size of the limit, less what is around it.
    const around = Buffer.byteLength('[{"type": "text", "text": ""}]');
    const full = [text("a".repeat(MAX_PARTS_BYTES - around))];
    expect(fitParts(full)).toEqual(full);

    const over = [text("a".repeat(MAX_PARTS_BYTES - around + 1))];
    expect(textOf(fitParts(over)).length).toBeLessThan(MAX_PARTS_BYTES - around);
  });

  it.each([
    ["1e-9", 1e-9],
    ["-1.5e-9", -1.5e-9],
    ["2.25", 2.25],
    ["1e15", 1e15],
  ])("measures %s as the database writes it, neither more nor less", (_, value) => {
    const size = (count: number): number => {
      const numbers = Array.from({ length: count }, () => value);
      const written = JSON.stringify([call("a", { numbers, pad: "" }), result("a")])
        .replaceAll('":', '": ')
        .replaceAll(",", ", ");
      return Buffer.byteLength(written) + count * (inFull(value).length - JSON.stringify(value).length);
    };
    const count = Math.floor((MAX_PARTS_BYTES - size(0)) / (inFull(value).length + 2));
    const numbers = Array.from({ length: count }, () => value);
    const pad = "x".repeat(MAX_PARTS_BYTES - size(count));
    const full = [call("a", { numbers, pad }), result("a")];

    expect(fitParts(full)).toEqual(full);
    expect(fitParts([call("a", { numbers, pad: `${pad}x` }), result("a")])).toHaveLength(1);
  });

  it("hides what it must after taking characters out", () => {
    const hide = (json: string): string => json.replaceAll("sk_test", "[redacted]");
    const parts = [text("a sk_te\u0000st b"), call("a", { note: "sk_\u0000test" }), result("a")];

    expect(JSON.stringify(fitParts(parts, hide))).not.toContain("sk_test");
    const long = [text(`sk_te\u0007st ${"a".repeat(90_000)}`)];
    expect(JSON.stringify(fitParts(long, hide))).not.toContain("sk_test");
  });

  it("is the same every time", () => {
    const parts = [text("á".repeat(90_000)), call("a"), result("a")];
    expect(JSON.stringify(fitParts(parts))).toBe(JSON.stringify(fitParts(structuredClone(parts))));
  });

  // Postgres refuses the first two in `jsonb`, and writes the numbers in full.
  it("takes out what the database does not store", () => {
    const hostile: JsonValue = {
      a: "nul\u0000",
      b: "half\ud800",
      "c\u0000": 1e300,
      d: 1e-300,
      e: [2.5, -3, 0, 1e15, true, null],
    };
    expect(fitParts([text("a\u0000b\ud83d"), call("x", hostile), result("x")])).toMatchObject([
      { text: "ab�" },
      { input: { a: "nul", b: "half�", c: null, d: null, e: [2.5, -3, 0, 1e15, true, null] } },
      {},
    ]);
  });

  it("cuts what nests without end", () => {
    const nested: JsonValue = JSON.parse("[".repeat(500) + "]".repeat(500));
    const fitted = fitParts([call("a", nested), result("a")]);

    expect(JSON.stringify(fitted)).toContain("null");
    expect(JSON.stringify(fitted).length).toBeLessThan(500);
  });
});

describe("createCallIds", () => {
  it("gives nine letters and numbers, without repeating any", () => {
    const ids = createCallIds();
    const given = Array.from({ length: 20_000 }, (_, index) => ids(`call ${index % 5000}`));

    expect(given.every((id) => /^[A-Za-z0-9]{9}$/.test(id))).toBe(true);
    expect(new Set(given).size).toBe(given.length);
  });

  it("gives the same for the same text", () => {
    expect(createCallIds()("functions.log_habit:0")).toBe(createCallIds()("functions.log_habit:0"));
    expect(createCallIds()("a")).not.toBe(createCallIds()("b"));
  });
});

describe("toChatMessages", () => {
  it("puts the results of each step after its calls", () => {
    const parts = [text("Voy"), call("a"), call("b"), result("a"), result("b"), text("Y"), call("c"), result("c"), text("Listo")];

    expect(toChatMessages(parts)).toMatchObject([
      { role: "assistant", content: [{ text: "Voy" }, { toolCallId: "a" }, { toolCallId: "b" }] },
      { role: "tool", content: [{ toolCallId: "a" }, { toolCallId: "b" }] },
      { role: "assistant", content: [{ text: "Y" }, { toolCallId: "c" }] },
      { role: "tool", content: [{ toolCallId: "c" }] },
      { role: "assistant", content: [{ text: "Listo" }] },
    ]);
  });

  it("leaves out what only the provider that wrote it understands", () => {
    const [assistant] = toChatMessages([reasoning("hmm"), call("a"), result("a")]);
    expect(assistant).toEqual({
      role: "assistant",
      content: [{ type: "tool-call", toolCallId: "a", toolName: "add_movement", input: {} }],
    });
  });

  it("pairs calls that share an id in their order, and gives each one its own", () => {
    const ids = createCallIds();
    const messages = toChatMessages([call("x"), call("x"), result("x"), result("x")], ids);
    const [assistant, tools] = messages;
    const idsOf = (one: (typeof messages)[number]): string[] =>
      one.content.flatMap((part) => ("toolCallId" in part ? [part.toolCallId] : []));

    expect(messages).toHaveLength(2);
    expect(assistant && idsOf(assistant)).toEqual(tools && idsOf(tools));
    expect(new Set(assistant ? idsOf(assistant) : []).size).toBe(2);
  });

  it("drops the call of a pair that is not whole, and keeps the other", () => {
    const messages = toChatMessages([call("x"), result("x"), call("x")], createCallIds());
    expect(messages).toHaveLength(2);
    expect(JSON.stringify(messages).match(/toolCallId/g)).toHaveLength(2);
  });

  it.each([
    ["a call without a result", [text("Voy"), call("a")], 1],
    ["a result without a call", [text("Voy"), result("a")], 1],
    ["an empty text", [text(""), text(" ")], 0],
    ["nothing", [], 0],
    ["only reasoning", [reasoning("hmm")], 0],
  ])("leaves out %s, which a provider refuses", (_, parts, messages) => {
    expect(toChatMessages(parts)).toHaveLength(messages);
    expect(JSON.stringify(toChatMessages(parts))).not.toContain("toolCallId");
  });
});
