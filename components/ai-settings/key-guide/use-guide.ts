"use client";

import { useState } from "react";
import { needsAdvanced } from "@/lib/ai/key-guide/guide-stage";
import type { GuideStage } from "@/lib/ai/key-guide/guide-stage";
import type { GuideStep, GuidedProvider } from "@/lib/ai/key-guide/guided-providers";
import { recognizeProvider } from "@/lib/ai/key-guide/key-recognition";
import type { AiProvider } from "@/lib/ai/model-registry";
import type { AiError } from "@/lib/ai/settings/ai-form";

// Ported from AUREN's src/modules/onboarding/key-guide/components/use-guide.ts.

/** What is known of the key that is being typed. Never the key. */
export interface TypedKey {
  hasText: boolean;
  /** Null when it is not certain. */
  recognized: AiProvider | null;
}

export type DoneStep = `${GuidedProvider}/${GuideStep}`;

export interface Guide {
  stage: GuideStage;
  /** Whether the stage replaced something that had the focus. */
  takesFocus: boolean;
  /** Whether the person came to the field without choosing an AI. */
  isDirect: boolean;
  typedKey: TypedKey;
  /** Only on the screen. */
  doneSteps: readonly DoneStep[];
  choose: () => void;
  follow: () => void;
  paste: (isDirect: boolean) => void;
  advance: () => void;
  readKey: (key: string) => void;
  toggleStep: (step: DoneStep) => void;
}

const NOTHING_TYPED: TypedKey = { hasText: false, recognized: null };

/** Where the person is, one decision at a time. */
export function useGuide(first: GuideStage, takesFocus: boolean, error: AiError | null): Guide {
  const [stage, setStage] = useState<GuideStage>(first);
  const [hasMoved, setHasMoved] = useState(false);
  const [isDirect, setIsDirect] = useState(false);
  const [typedKey, setTypedKey] = useState<TypedKey>(NOTHING_TYPED);
  const [doneSteps, setDoneSteps] = useState<readonly DoneStep[]>([]);

  // What is wrong has to be on the screen, and it stays there.
  if (stage === "key" && needsAdvanced(error)) setStage("advanced");

  const goTo = (next: GuideStage): void => {
    setStage(next);
    setHasMoved(true);
  };
  /** The field leaves, and what was typed goes with it. */
  const leaveField = (next: GuideStage): void => {
    setTypedKey(NOTHING_TYPED);
    goTo(next);
  };

  const paste = (direct: boolean): void => {
    setIsDirect(direct);
    goTo("key");
  };
  const readKey = (key: string): void =>
    setTypedKey({ hasText: key.trim() !== "", recognized: recognizeProvider(key) });
  const toggleStep = (step: DoneStep): void =>
    setDoneSteps((done) =>
      done.includes(step) ? done.filter((other) => other !== step) : [...done, step],
    );

  return {
    stage,
    takesFocus: takesFocus || hasMoved,
    isDirect,
    typedKey,
    doneSteps,
    choose: () => leaveField("choose"),
    follow: () => leaveField("steps"),
    paste,
    advance: () => goTo("advanced"),
    readKey,
    toggleStep,
  };
}
