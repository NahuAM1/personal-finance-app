"use client";

import { useState } from "react";
import type { JSX } from "react";
import { useRouter } from "next/navigation";
import type { OwnAiLoad } from "@/components/ai-settings/ai-settings-panel";
import { PROVIDER_NAMES } from "@/components/ai-settings/texts";
import { useCards } from "@/hooks/use-cards";
import { useCurrency } from "@/hooks/use-currency";
import { ARS_RATE_TYPE_LABELS } from "@/lib/currency/currencies";
import { findModel } from "@/lib/ai/model-registry";
import { completeOnboarding } from "./onboarding-client";
import { ReadyStepView } from "./ready-step-view";
import type { CompleteState } from "./ready-step-view";
import { ONBOARDING_TEXTS } from "./texts";

/** The AI that answers the person: their own key while it works, else the plan's. */
function aiInWords(aiIncluded: boolean, ownAi: OwnAiLoad): string {
  if (ownAi.state === "ready" && ownAi.ownAi?.status === "valid") {
    const { provider, model } = ownAi.ownAi;
    return `${PROVIDER_NAMES[provider]} · ${findModel(provider, model)?.label ?? model}`;
  }
  return aiIncluded ? ONBOARDING_TEXTS.ready.includedAi : "…";
}

interface ReadyStepProps {
  aiIncluded: boolean;
  ownAi: OwnAiLoad;
  /** The server still finds no AI that works: back to the AI step, with what it said. */
  onAiRequired: (message: string) => void;
}

/** Step 4: completes the onboarding on the server and opens the app. */
export function ReadyStep({ aiIncluded, ownAi, onAiRequired }: ReadyStepProps): JSX.Element {
  const router = useRouter();
  const { baseCurrency, rateType } = useCurrency();
  const { cards, loading } = useCards();
  const [state, setState] = useState<CompleteState>("idle");

  const complete = async (): Promise<void> => {
    setState("pending");
    const completed = await completeOnboarding();
    if (completed.ok) {
      router.replace("/");
      return;
    }
    if (completed.error.code === "ai_required") {
      setState("idle");
      onAiRequired(completed.error.message);
      return;
    }
    setState("failed");
  };

  return (
    <ReadyStepView
      summary={{
        baseCurrency,
        rateType: ARS_RATE_TYPE_LABELS[rateType],
        cards: loading ? null : cards.length,
        ai: aiInWords(aiIncluded, ownAi),
      }}
      state={state}
      onComplete={() => void complete()}
    />
  );
}
