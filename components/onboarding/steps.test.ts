import { describe, expect, it } from "vitest";
import type { OwnAiLoad } from "@/components/ai-settings/ai-settings-panel";
import type { OwnAi } from "@/lib/ai/settings/ai-form";
import { STEPS, canContinue, parseStep, shownStep, stepPath } from "./steps";

// Which step of the onboarding a person sees, and when they may go on from it.

const KEY: OwnAi = {
  provider: "anthropic",
  model: "claude-haiku-5-5",
  baseUrl: null,
  last4: "abcd",
  status: "valid",
};

const VALID: OwnAiLoad = { state: "ready", ownAi: KEY };
const REJECTED: OwnAiLoad = { state: "ready", ownAi: { ...KEY, status: "invalid" } };
const NONE: OwnAiLoad = { state: "ready", ownAi: null };
const LOADING: OwnAiLoad = { state: "loading" };
const UNAVAILABLE: OwnAiLoad = { state: "unavailable" };
const EVERY_LOAD: OwnAiLoad[] = [VALID, REJECTED, NONE, LOADING, UNAVAILABLE];

describe("the step in the address", () => {
  it("reads only the steps there are", () => {
    expect(["1", "2", "3", "4"].map(parseStep)).toEqual([1, 2, 3, 4]);
    for (const other of [null, "", "0", "5", "1.0", " 2", "dos"]) {
      expect(parseStep(other)).toBeNull();
    }
  });

  it("writes the address of each step", () => {
    expect(STEPS.map(stepPath)).toEqual([
      "/onboarding?step=1",
      "/onboarding?step=2",
      "/onboarding?step=3",
      "/onboarding?step=4",
    ]);
  });
});

describe("the step a person may be on", () => {
  it("starts at the first step when none is asked for", () => {
    expect(shownStep(null, false, NONE)).toBe(1);
    expect(shownStep(null, true, LOADING)).toBe(1);
  });

  it("lets anyone move among the first three steps, whatever their AI", () => {
    for (const step of [1, 2, 3] as const) {
      for (const load of EVERY_LOAD) {
        expect(shownStep(step, false, load)).toBe(step);
        expect(shownStep(step, true, load)).toBe(step);
      }
    }
  });

  it("keeps a free person without a working key on the AI step", () => {
    for (const load of [NONE, REJECTED, UNAVAILABLE]) {
      expect(shownStep(4, false, load)).toBe(3);
    }
  });

  it("waits to know the key of a free person before showing the last step", () => {
    expect(shownStep(4, false, LOADING)).toBeNull();
  });

  it("lets a free person with a valid key reach the last step", () => {
    expect(shownStep(4, false, VALID)).toBe(4);
  });

  it("lets whoever's plan includes the app's AI reach the last step without a key", () => {
    for (const load of EVERY_LOAD) {
      expect(shownStep(4, true, load)).toBe(4);
    }
  });
});

describe("when Continuar is enabled", () => {
  it("is enabled on the steps that ask for nothing, unless something is being saved", () => {
    for (const step of [1, 2, 4] as const) {
      expect(canContinue(step, { aiIncluded: false, ownAi: NONE, busy: false })).toBe(true);
      expect(canContinue(step, { aiIncluded: false, ownAi: NONE, busy: true })).toBe(false);
    }
  });

  it("on the AI step of the free plan, only once the key is valid", () => {
    expect(canContinue(3, { aiIncluded: false, ownAi: VALID, busy: false })).toBe(true);
    for (const load of [NONE, REJECTED, LOADING, UNAVAILABLE]) {
      expect(canContinue(3, { aiIncluded: false, ownAi: load, busy: false })).toBe(false);
    }
    expect(canContinue(3, { aiIncluded: false, ownAi: VALID, busy: true })).toBe(false);
  });

  it("on the AI step of a plan with the app's AI, with or without a key of their own", () => {
    for (const load of EVERY_LOAD) {
      expect(canContinue(3, { aiIncluded: true, ownAi: load, busy: false })).toBe(true);
    }
  });
});
