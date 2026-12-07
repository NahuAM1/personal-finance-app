import { describe, expect, it } from "vitest";
import type { AiProvider } from "@/lib/ai/model-registry";
import { isKeyOfAnother, recognizeProvider } from "./key-recognition";

/** Only the beginning counts, so what follows is nothing that a key has. */
const starting = (...parts: string[]): string => [...parts, "example"].join("-");

const ANTHROPIC = starting("sk", "ant");
const OPENAI = starting("sk", "proj");
const OPENAI_SERVICE = starting("sk", "svcacct");
const GOOGLE = `${["AI", "za"].join("")}-example`;
const GOOGLE_AUTH = `${["A", "Q"].join("")}.example`;

describe("recognizeProvider", () => {
  it.each([
    [ANTHROPIC, "anthropic"],
    [OPENAI, "openai"],
    [OPENAI_SERVICE, "openai"],
    [GOOGLE, "google"],
    [GOOGLE_AUTH, "google"],
  ])("knows %j by its beginning", (key, provider) => {
    expect(recognizeProvider(key)).toBe(provider);
    expect(recognizeProvider(`  ${key}\n`)).toBe(provider);
    // As people copy it: between quotes, with its name, or inside of a sentence.
    for (const copied of [`"${key}"`, `'${key}'`, `API_KEY=${key}`, `export API_KEY="${key}"`, `mi clave es ${key}`]) {
      expect(recognizeProvider(copied)).toBe(provider);
    }
    // In the middle of something else it is not a beginning.
    for (const other of [`x${key}`, `0-${key}`, `_${key}`]) expect(recognizeProvider(other)).toBeNull();
  });

  it.each([
    // DeepSeek and the older keys of OpenAI begin with the same letters.
    starting("sk"),
    starting("sk", "test"),
    starting("sk", "anthology"),
    "sk-",
    "sk-ant",
    "",
    "   ",
    "AQUA",
    "aiza-example",
    `x${ANTHROPIC}`,
    "example.person@example.test",
  ])("says nothing of %j", (key) => {
    expect(recognizeProvider(key)).toBeNull();
  });
});

describe("isKeyOfAnother", () => {
  it.each<[AiProvider, string]>([
    ["anthropic", OPENAI],
    ["openai", ANTHROPIC],
    ["google", ANTHROPIC],
    ["deepseek", GOOGLE],
    ["deepseek", GOOGLE_AUTH],
  ])("with %s, %j is", (provider, key) => {
    expect(isKeyOfAnother(provider, key)).toBe(true);
  });

  it.each<[AiProvider, string]>([
    ["anthropic", ANTHROPIC],
    ["openai", OPENAI],
    ["google", GOOGLE_AUTH],
    // Not certain: the provider says.
    ["deepseek", starting("sk")],
    ["openai", starting("sk")],
    ["anthropic", starting("sk")],
    ["anthropic", ""],
    // The person says where it goes.
    ["openai_compatible", ANTHROPIC],
    ["openai_compatible", GOOGLE],
  ])("with %s, %j is not", (provider, key) => {
    expect(isKeyOfAnother(provider, key)).toBe(false);
  });
});
