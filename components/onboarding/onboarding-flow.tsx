"use client";

import { useEffect, useState } from "react";
import type { JSX } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { SETTINGS_TEXTS } from "@/components/ai-settings/texts";
import { useAuth } from "@/contexts/auth-context";
import { useOwnAi } from "@/hooks/use-own-ai";
import type { OwnAiState } from "@/hooks/use-own-ai";
import { AiStepView } from "./ai-step-view";
import { CardsStep } from "./cards-step";
import { CurrencyStep } from "./currency-step";
import { OnboardingShell, StateMessage } from "./onboarding-shell";
import { ReadyStep } from "./ready-step";
import { AI_STEP, parseStep, shownStep, stepPath } from "./steps";
import type { OnboardingStep } from "./steps";
import { ONBOARDING_TEXTS } from "./texts";
import { useOnboardingStatus } from "./use-onboarding-status";

// The onboarding that every person completes once before using the app. The step lives in the
// address (?step=N); the server completes it, and only after checking the AI rule.

interface StepScreenProps {
  step: OnboardingStep;
  aiIncluded: boolean;
  ownAi: OwnAiState;
  aiMessage: string | null;
  goTo: (step: OnboardingStep) => void;
  onAiRequired: (message: string) => void;
}

function StepScreen({ step, aiIncluded, ownAi, aiMessage, goTo, onAiRequired }: StepScreenProps): JSX.Element {
  switch (step) {
    case 1:
      return <CurrencyStep onContinue={() => goTo(2)} />;
    case 2:
      return <CardsStep onContinue={() => goTo(3)} />;
    case 3:
      return (
        <AiStepView
          aiIncluded={aiIncluded}
          panel={{
            load: ownAi.load,
            view: ownAi.view,
            onViewChange: ownAi.setView,
            actions: ownAi.actions,
            onSaved: ownAi.finish,
            onDeleted: () => ownAi.finish(SETTINGS_TEXTS.deleted),
          }}
          message={aiMessage}
          onContinue={() => goTo(4)}
        />
      );
    case 4:
      return <ReadyStep aiIncluded={aiIncluded} ownAi={ownAi.load} onAiRequired={onAiRequired} />;
  }
}

export function OnboardingFlow(): JSX.Element {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { signOut } = useAuth();
  const onboarding = useOnboardingStatus();
  const ownAi = useOwnAi(true);
  // Why finishing was refused, shown on the AI step until the person goes on from it.
  const [aiMessage, setAiMessage] = useState<string | null>(null);

  const { load } = onboarding;
  const completed = load.state === "ready" && load.status.completed;

  useEffect(() => {
    if (completed) router.replace("/");
  }, [completed, router]);

  const handleSignOut = async (): Promise<void> => {
    const { error } = await signOut();
    if (error) toast.error(ONBOARDING_TEXTS.signOutFailed);
  };
  const onSignOut = (): void => void handleSignOut();

  if (load.state !== "ready" || completed) {
    return (
      <OnboardingShell step={null} onSignOut={onSignOut}>
        {load.state === "failed" ? (
          <StateMessage message={ONBOARDING_TEXTS.unavailable} onRetry={onboarding.reload} />
        ) : (
          <StateMessage message={ONBOARDING_TEXTS.loading} onRetry={null} />
        )}
      </OnboardingShell>
    );
  }

  const { aiIncluded } = load.status;
  const step = shownStep(parseStep(searchParams.get("step")), aiIncluded, ownAi.load);

  const goTo = (next: OnboardingStep): void => {
    if (next !== AI_STEP) setAiMessage(null);
    router.push(stepPath(next));
  };

  const onAiRequired = (message: string): void => {
    setAiMessage(message);
    ownAi.actions.reload();
    router.replace(stepPath(AI_STEP));
  };

  return (
    <OnboardingShell step={step} onSignOut={onSignOut}>
      {step === null ? (
        <StateMessage message={ONBOARDING_TEXTS.loading} onRetry={null} />
      ) : (
        <StepScreen
          step={step}
          aiIncluded={aiIncluded}
          ownAi={ownAi}
          aiMessage={aiMessage}
          goTo={goTo}
          onAiRequired={onAiRequired}
        />
      )}
    </OnboardingShell>
  );
}
