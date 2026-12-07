import { describe, expect, it } from "vitest";
import { createTextMask, maskJson, maskText } from "./secret-mask";

const KEY = "sk_test_Kelvin-0123456789";
const HIDDEN = "[redacted]";

/** Ways of writing it that a later cleaning turns into the key. */
const SPELLINGS: [string, string][] = [
  ["as it is", KEY],
  ["with a NUL", KEY.replace("test", "te\u0000st")],
  ["with several control characters", KEY.replace("test", "t\u0007e\u001bst")],
  ["with zero width spaces", [...KEY].join("​")],
  ["with a soft hyphen", KEY.replace("test", "te­st")],
  ["with a byte order mark", KEY.replace("test", "te﻿st")],
  ["with marks of direction", KEY.replace("test", "‮te⁦st")],
  ["with tag characters", KEY.replace("test", "te\u{e0041}st")],
  ["with private characters", KEY.replace("test", "test")],
  ["with half a character", KEY.replace("test", "te\ud800st")],
  ["with letters that normalize to its own", KEY.replace("K", "K")],
];

/** In pieces of those sizes, over and over. */
function inPieces(text: string, sizes: number[]): string {
  const mask = createTextMask(KEY);
  let heard = "";
  for (let at = 0, turn = 0; at < text.length; turn += 1) {
    const size = sizes[turn % sizes.length] ?? 1;
    heard += mask.push(text.slice(at, at + size));
    at += size;
  }
  return heard + mask.end();
}

describe.each(SPELLINGS)("a key %s", (_, spelled) => {
  it("is hidden in a text", () => {
    expect(maskText(`a ${spelled} b ${spelled}`, KEY)).toBe(`a ${HIDDEN} b ${HIDDEN}`);
    expect(maskText(spelled, KEY)).toBe(HIDDEN);
  });

  it.each([[[1]], [[2, 3]], [[7]], [[1000]]])("is hidden in pieces of %j", (sizes) => {
    expect(inPieces(`a ${spelled} b ${spelled}`, sizes)).toBe(`a ${HIDDEN} b ${HIDDEN}`);
  });

  it("is hidden in JSON, in the values and in the names", () => {
    const json = JSON.stringify({ a: [spelled, { [spelled]: `x ${spelled}` }], b: 1, c: null });
    expect(JSON.parse(maskJson(json, KEY))).toEqual({
      a: [HIDDEN, { [HIDDEN]: `x ${HIDDEN}` }],
      b: 1,
      c: null,
    });
  });
});

describe("a text without the key", () => {
  it.each([
    "",
    "sk",
    "sk_test",
    KEY.slice(0, -1),
    KEY.slice(1),
    `${KEY.slice(0, 8)}${KEY.slice(0, 8)}`,
    "👩‍🍳 cena: ñandú́ ​ fin",
    "línea\n\ttabulada\n",
    "s​s​s",
  ])("stays as it is: %j", (text) => {
    expect(maskText(text, KEY)).toBe(text);
    for (const sizes of [[1], [2], [5, 1]]) expect(inPieces(text, sizes)).toBe(text);
    expect(JSON.parse(maskJson(JSON.stringify([text]), KEY))).toEqual([text]);
  });

  it("is given at once, but for what may be the start of the key", () => {
    const mask = createTextMask(KEY);
    expect(mask.push("Hola ")).toBe("Hola ");
    expect(mask.push("sk_te")).toBe("");
    expect(mask.push("mporal")).toBe("sk_temporal");
    expect(mask.end()).toBe("");
  });

  it("does not wait for ever for the rest of a key", () => {
    const mask = createTextMask(KEY);
    const started = performance.now();
    let heard = "";
    heard += mask.push("sk_te");
    for (let piece = 0; piece < 20_000; piece += 1) heard += mask.push("​".repeat(100));
    heard += mask.end();

    expect(heard).toHaveLength(5 + 2_000_000);
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe("a key with marks after it", () => {
  // Together they would normalize to another character. Apart, the key is there.
  it("is hidden", () => {
    const key = "sk_0123456789e";
    expect(maskText(`a ${key}\u0301 b`, key)).not.toContain(key);
  });
});

describe("no key", () => {
  it("hides nothing", () => {
    expect(maskText("hola", "")).toBe("hola");
    expect(createTextMask("").push("hola")).toBe("hola");
  });
});

describe("the key in JSON of a text", () => {
  it("is hidden when it has characters that JSON escapes", () => {
    const key = 'sk-"quoted\\0123456789';
    expect(JSON.parse(maskJson(JSON.stringify({ a: `x ${key}` }), key))).toEqual({ a: `x ${HIDDEN}` });
  });
});
