import type { OwnAiLoad } from "@/components/ai-settings/ai-settings-panel";

// The steps of the onboarding, kept in the address as ?step=N, as AUREN does
// (src/modules/onboarding/steps.ts). Nothing of the first three is required, except the AI on
// the free plan; the last one is never shown before it.

export const ONBOARDING_PATH = "/onboarding";

export const STEPS = [1, 2, 3, 4] as const;

export type OnboardingStep = (typeof STEPS)[number];

export const AI_STEP = 3;
export const READY_STEP = 4;

/** The step of the address, when it is one. */
export function parseStep(value: string | null): OnboardingStep | null {
  return STEPS.find((step) => String(step) === value) ?? null;
}

export function stepPath(step: OnboardingStep): string {
  return `${ONBOARDING_PATH}?step=${step}`;
}

/** The plan includes the app's AI, or the person connected a key that works. */
export function hasWorkingAi(aiIncluded: boolean, ownAi: OwnAiLoad): boolean {
  return aiIncluded || (ownAi.state === "ready" && ownAi.ownAi?.status === "valid");
}

/**
 * The step asked for, or the first one when none is. Past the AI only with one that works.
 * Null while the person's key is still being read.
 */
export function shownStep(
  requested: OnboardingStep | null,
  aiIncluded: boolean,
  ownAi: OwnAiLoad,
): OnboardingStep | null {
  const step = requested ?? STEPS[0];
  if (step !== READY_STEP || hasWorkingAi(aiIncluded, ownAi)) return step;
  return ownAi.state === "loading" ? null : AI_STEP;
}

export interface ContinueState {
  aiIncluded: boolean;
  ownAi: OwnAiLoad;
  /** Something of the step is being saved. */
  busy: boolean;
}

/** Whether "Continuar" goes on from the step. */
export function canContinue(step: OnboardingStep, { aiIncluded, ownAi, busy }: ContinueState): boolean {
  if (busy) return false;
  return step !== AI_STEP || hasWorkingAi(aiIncluded, ownAi);
}
