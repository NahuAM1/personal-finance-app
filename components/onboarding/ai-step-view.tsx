"use client";

import { useState } from "react";
import type { ComponentProps, JSX } from "react";
import { AiSettingsPanel } from "@/components/ai-settings/ai-settings-panel";
import { Button } from "@/components/ui/button";
import { StepLayout } from "./onboarding-shell";
import { AI_STEP, canContinue } from "./steps";
import { ONBOARDING_TEXTS } from "./texts";

// Step 3. On the free plan, a key that works is required and nothing skips it. A plan with the
// app's AI needs nothing, and offers the person's own AI as an option, as AUREN's
// src/modules/onboarding/components/ai-step.tsx does.

type PanelProps = ComponentProps<typeof AiSettingsPanel>;

const TEXTS = ONBOARDING_TEXTS.ai;

interface AiStepViewProps {
  aiIncluded: boolean;
  /** The person's own AI, as the window "Tu IA" shows it. */
  panel: PanelProps;
  /** Why finishing was refused, when it was. */
  message: string | null;
  onContinue: () => void;
}

function Refusal({ message }: { message: string | null }): JSX.Element | null {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md bg-error-container p-3 text-sm text-error-on-container">
      {message}
    </p>
  );
}

interface GoOnProps {
  enabled: boolean;
  onContinue: () => void;
}

function GoOn({ enabled, onContinue }: GoOnProps): JSX.Element {
  return (
    <>
      <Button type="button" size="lg" onClick={onContinue} disabled={!enabled} className="w-full">
        {ONBOARDING_TEXTS.continue}
      </Button>
      {enabled ? null : <p className="text-center text-label text-muted-foreground">{TEXTS.continueHint}</p>}
    </>
  );
}

interface IncludedAiStepProps {
  panel: PanelProps;
  message: string | null;
  onContinue: () => void;
}

/** The AI of the plan, and the person's own for whoever prefers it. */
function IncludedAiStep({ panel, message, onContinue }: IncludedAiStepProps): JSX.Element {
  const [ownKey, setOwnKey] = useState<boolean>(false);
  const footer = <GoOn enabled onContinue={onContinue} />;

  if (ownKey) {
    return (
      <StepLayout title={TEXTS.title} intro={TEXTS.intro} footer={footer}>
        <Refusal message={message} />
        <Button type="button" variant="outline" onClick={() => setOwnKey(false)} className="w-full">
          {TEXTS.included.back}
        </Button>
        <AiSettingsPanel {...panel} />
      </StepLayout>
    );
  }

  return (
    <StepLayout title={TEXTS.included.title} intro={TEXTS.included.intro} footer={footer}>
      <Refusal message={message} />
      <div className="flex flex-col gap-3 rounded-md border bg-card p-4">
        <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-title-sm text-foreground">
          {TEXTS.included.name}
          <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-medium text-primary">
            {TEXTS.included.badge}
          </span>
        </p>
        <p className="text-sm text-muted-foreground">{TEXTS.included.meaning}</p>
      </div>
      <div className="flex flex-col gap-2">
        <Button type="button" variant="outline" onClick={() => setOwnKey(true)} className="w-full">
          {TEXTS.included.useOwn}
        </Button>
        <p className="text-label text-muted-foreground">{TEXTS.included.ownNote}</p>
      </div>
    </StepLayout>
  );
}

export function AiStepView({ aiIncluded, panel, message, onContinue }: AiStepViewProps): JSX.Element {
  const { load } = panel;
  const connected = load.state === "ready" && load.ownAi?.status === "valid";

  if (aiIncluded && !connected) {
    return <IncludedAiStep panel={panel} message={message} onContinue={onContinue} />;
  }

  const enabled = canContinue(AI_STEP, { aiIncluded, ownAi: load, busy: false });
  return (
    <StepLayout title={TEXTS.title} intro={TEXTS.intro} footer={<GoOn enabled={enabled} onContinue={onContinue} />}>
      <Refusal message={message} />
      {aiIncluded || connected ? null : <p className="text-sm font-medium">{TEXTS.required}</p>}
      <AiSettingsPanel {...panel} />
    </StepLayout>
  );
}
