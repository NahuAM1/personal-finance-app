// Ported from AUREN's src/modules/onboarding/key-guide/guide-stage.ts. The browser imports it.

import { findModel } from "@/lib/ai/model-registry";
import type { AiChoice, AiError } from "@/lib/ai/settings/ai-form";

/** One decision each. `advanced` has the provider, the model and the server. */
export type GuideStage = "choose" | "steps" | "key" | "advanced";

/** Whoever has something connected does not need to be guided to it again. */
export function firstStage(initial: AiChoice | null, reason: string | null): GuideStage {
  if (!initial) return "choose";
  const isListed = findModel(initial.provider, initial.model) !== null;
  return isListed && reason === null ? "key" : "advanced";
}

/** Whether what is wrong is a field that the simple screen does not have. */
export function needsAdvanced(error: AiError | null): boolean {
  return (
    error?.code === "invalid_input" &&
    (error.fields.model !== null || error.fields.baseUrl !== null)
  );
}
