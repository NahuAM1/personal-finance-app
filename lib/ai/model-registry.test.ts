import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AI_PROVIDERS,
  KEY_PAGES,
  MOST_PHOTO_TOKENS,
  PHOTO_TOKENS,
  findModel,
  listModels,
  takesPhotos,
} from "./model-registry";
import type { AiProvider } from "./model-registry";

describe("listModels", () => {
  it.each([
    ["anthropic", ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"]],
    ["openai", ["gpt-6.2-sol", "gpt-6-luna"]],
    ["google", ["gemini-4-hydrogen", "gemini-3.5-flash-lite"]],
    ["deepseek", ["deepseek-flash", "deepseek-v4-pro"]],
    // Any model, without a quality guarantee.
    ["openai_compatible", []],
  ] as const)("lists the models of %s", (provider, ids) => {
    const models = listModels(provider);

    expect(models.map(({ id }) => id)).toEqual(ids);
    expect(models.every((model) => model.provider === provider)).toBe(true);
  });

  it("holds only models that call tools, with a price and the date it was read", () => {
    const models = AI_PROVIDERS.flatMap((provider) => listModels(provider));

    expect(models).toHaveLength(9);
    for (const model of models) {
      expect(model).toMatchObject({ toolCalling: true });
      expect(model.readOn).toMatch(/^2026-11-2[45]$/);
      expect(model.label).not.toBe("");
      expect(model.inputPrice).toBeGreaterThan(0);
      expect(model.outputPrice).toBeGreaterThan(model.inputPrice);
    }
    expect(new Set(models.map(({ id }) => id)).size).toBe(models.length);
  });
});

describe("findModel", () => {
  it.each([
    ["anthropic", "claude-sonnet-5-5", 2, 10, true, null],
    ["anthropic", "claude-haiku-5-5", 0.1, 0.5, true, null],
    ["anthropic", "claude-opus-5-5", 4, 20, true, null],
    ["openai", "gpt-6.2-sol", 2, 10, true, true],
    ["openai", "gpt-6-luna", 0.1, 0.5, true, null],
    ["google", "gemini-4-hydrogen", 1.5, 7.5, true, true],
    ["google", "gemini-3.5-flash-lite", 0.3, 2.5, true, true],
    ["deepseek", "deepseek-flash", 0.15, 0.6, true, null],
    ["deepseek", "deepseek-v4-pro", 0.66, 1.98, false, null],
  ] as const)(
    "describes %s %s",
    (provider, id, inputPrice, outputPrice, imageInput, structuredOutput) => {
      expect(findModel(provider, id)).toMatchObject({
        id,
        provider,
        inputPrice,
        outputPrice,
        imageInput,
        structuredOutput,
      });
    },
  );

  it.each<[AiProvider, string]>([
    ["openai", "claude-sonnet-5-5"],
    ["anthropic", "claude-sonnet"],
    ["anthropic", ""],
    ["openai_compatible", "gpt-6.2-sol"],
  ])("does not find %s %j", (provider, id) => {
    expect(findModel(provider, id)).toBeNull();
  });
});

describe("KEY_PAGES", () => {
  it("links the page where each provider creates keys, where it is confirmed", () => {
    expect(KEY_PAGES).toEqual({
      anthropic: "https://platform.claude.com/settings/keys",
      openai: "https://platform.openai.com/api-keys",
      google: "https://aistudio.google.com/api-keys",
      deepseek: "https://platform.deepseek.com/api_keys",
      openai_compatible: null,
    });
  });
});

describe("takesPhotos", () => {
  it.each([
    ["anthropic", "claude-haiku-5-5", true],
    ["openai", "gpt-6-luna", true],
    ["google", "gemini-3.5-flash-lite", true],
    ["deepseek", "deepseek-flash", true],
    ["deepseek", "deepseek-v4-pro", false],
    // Not in the registry, or of any provider: nobody knows.
    ["openai_compatible", "any", false],
    ["openai", "gpt-unknown", false],
  ] as const)("of %s %s is %s", (provider, id, takes) => {
    expect(takesPhotos(provider, id)).toBe(takes);
  });

  it("is never true of a model whose image input is not confirmed", () => {
    for (const provider of AI_PROVIDERS) {
      for (const { id, imageInput } of listModels(provider)) {
        if (imageInput === true) continue;
        expect(takesPhotos(provider, id)).toBe(false);
      }
    }
  });
});

describe("PHOTO_TOKENS", () => {
  it("says the most that a photo may take, of the pages of each provider", () => {
    expect(PHOTO_TOKENS).toEqual({
      anthropic: {
        most: 1369,
        page: "https://platform.claude.com/docs/en/build-with-claude/vision",
        readOn: "2026-11-25",
      },
      openai: {
        most: 2521,
        page: "https://developers.openai.com/api/docs/guides/images-vision",
        readOn: "2026-11-25",
      },
      google: {
        most: 2240,
        page: "https://aistudio.google.com/docs/media-resolution",
        readOn: "2026-11-25",
      },
      deepseek: {
        most: 1024,
        page: "https://api-docs.deepseek.com/guides/vision/",
        readOn: "2026-11-25",
      },
      openai_compatible: null,
    });
  });
});

describe("MOST_PHOTO_TOKENS", () => {
  it("is enough for a photo of any provider", () => {
    const known = Object.values(PHOTO_TOKENS).flatMap((one) => (one ? [one.most] : []));

    expect(MOST_PHOTO_TOKENS).toBe(Math.max(...known));
  });
});

// The browser imports these: one import would bring server code with it.
describe.each(["model-registry.ts", "llm-port.ts"])("%s", (file) => {
  it("imports nothing but types", () => {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    const imports = source.match(/^import .*$/gm) ?? [];

    expect(imports.filter((line) => !line.startsWith("import type "))).toEqual([]);
    expect(source).not.toMatch(/require\(|import\(|process\./);
  });
});
