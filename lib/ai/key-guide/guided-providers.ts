// Ported from AUREN's src/modules/onboarding/key-guide/guided-providers.ts. The browser imports it.

import { listModels } from "@/lib/ai/model-registry";
import type { AiModel, AiProvider } from "@/lib/ai/model-registry";
import { monthlyCost } from "./monthly-cost";

export type GuidedProvider = Exclude<AiProvider, "openai_compatible">;

/** As they are offered, the recommended one first. */
export const GUIDED_PROVIDERS = [
  "anthropic",
  "openai",
  "google",
  "deepseek",
] as const satisfies readonly GuidedProvider[];

/**
 * To start with: as cheap as any, and with every step confirmed. It says nothing of how
 * well a model does: that is for the extraction eval.
 */
export const RECOMMENDED_PROVIDER: GuidedProvider = "anthropic";

/** The same ones for every provider, in this order. */
export const GUIDE_STEPS = ["open", "credit", "create", "copy"] as const;

export type GuideStep = (typeof GUIDE_STEPS)[number];

/** Where a step is done. What is copied is on the page of the step before. */
export type GuidePages = { readonly [step in Exclude<GuideStep, "copy">]: string };

/** Read from the documentation of each provider on 2026-11-25. */
export const GUIDE_PAGES: { readonly [provider in GuidedProvider]: GuidePages } = {
  anthropic: {
    open: "https://platform.claude.com/",
    credit: "https://platform.claude.com/settings/billing",
    create: "https://platform.claude.com/settings/keys",
  },
  openai: {
    open: "https://platform.openai.com/",
    credit: "https://platform.openai.com/account/billing",
    create: "https://platform.openai.com/api-keys",
  },
  google: {
    open: "https://aistudio.google.com/",
    credit: "https://aistudio.google.com/api-keys",
    create: "https://aistudio.google.com/api-keys",
  },
  deepseek: {
    open: "https://platform.deepseek.com/",
    credit: "https://platform.deepseek.com/top_up",
    create: "https://platform.deepseek.com/api_keys",
  },
};

/** What Google says of the key that costs nothing. */
export const GOOGLE_TERMS_PAGE = "https://aistudio.google.com/docs/terms";

export function isGuided(provider: AiProvider | null): provider is GuidedProvider {
  return provider !== null && provider !== "openai_compatible";
}

/** The model that is chosen for the person: the one that costs least. */
export function startingModel(provider: GuidedProvider): AiModel {
  const [first, ...rest] = listModels(provider);
  if (!first) throw new Error(`No models of ${provider}`);
  return rest.reduce(
    (cheapest, model) => (monthlyCost(model) < monthlyCost(cheapest) ? model : cheapest),
    first,
  );
}
