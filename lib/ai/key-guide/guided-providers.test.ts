import { describe, expect, it } from "vitest";
import { AI_PROVIDERS, KEY_PAGES, findModel, listModels } from "@/lib/ai/model-registry";
import {
  GUIDED_PROVIDERS,
  GUIDE_PAGES,
  GUIDE_STEPS,
  RECOMMENDED_PROVIDER,
  isGuided,
  startingModel,
} from "./guided-providers";
import { monthlyCost } from "./monthly-cost";

describe("the providers of the guide", () => {
  it("are those of the registry with models of their own, the recommended one first", () => {
    expect([...GUIDED_PROVIDERS].sort()).toEqual(
      AI_PROVIDERS.filter((provider) => listModels(provider).length > 0).sort(),
    );
    expect(GUIDED_PROVIDERS[0]).toBe(RECOMMENDED_PROVIDER);
    expect(isGuided("openai_compatible")).toBe(false);
    expect(isGuided(null)).toBe(false);
  });

  it("start with a model of the registry, the cheapest one of each", () => {
    for (const provider of GUIDED_PROVIDERS) {
      const model = findModel(provider, startingModel(provider).id);
      expect(model).toEqual(startingModel(provider));
      const costs = listModels(provider).map(monthlyCost);
      expect(monthlyCost(startingModel(provider))).toBe(Math.min(...costs));
    }
  });

  it("the recommended one costs as little as any", () => {
    const costs = GUIDED_PROVIDERS.map((provider) => monthlyCost(startingModel(provider)));
    expect(monthlyCost(startingModel(RECOMMENDED_PROVIDER))).toBe(Math.min(...costs));
  });

  it("have a page for every step but the last one, and create keys where the registry says", () => {
    expect(GUIDE_STEPS).toEqual(["open", "credit", "create", "copy"]);
    for (const provider of GUIDED_PROVIDERS) {
      expect(Object.keys(GUIDE_PAGES[provider])).toEqual(["open", "credit", "create"]);
      for (const page of Object.values(GUIDE_PAGES[provider])) {
        expect(new URL(page)).toMatchObject({ protocol: "https:", search: "", hash: "" });
      }
      expect(GUIDE_PAGES[provider].create).toBe(KEY_PAGES[provider]);
    }
  });
});
