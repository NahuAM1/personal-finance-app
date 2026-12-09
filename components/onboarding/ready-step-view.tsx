"use client";

import type { JSX } from "react";
import { Button } from "@/components/ui/button";
import { StepLayout } from "./onboarding-shell";
import { ONBOARDING_TEXTS } from "./texts";

const TEXTS = ONBOARDING_TEXTS.ready;

/** What the person set up, said in words. */
export interface ReadySummary {
  baseCurrency: string;
  rateType: string;
  /** Null while the cards are being read. */
  cards: number | null;
  ai: string;
}

export type CompleteState = "idle" | "pending" | "failed";

interface ReadyStepViewProps {
  summary: ReadySummary;
  state: CompleteState;
  onComplete: () => void;
}

function Row({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right text-foreground">{value}</dd>
    </div>
  );
}

function submitLabel(state: CompleteState): string {
  if (state === "pending") return TEXTS.pending;
  return state === "failed" ? ONBOARDING_TEXTS.retry : TEXTS.submit;
}

/** Step 4: what was set up, and the way into the app. */
export function ReadyStepView({ summary, state, onComplete }: ReadyStepViewProps): JSX.Element {
  const footer = (
    <Button type="button" size="lg" onClick={onComplete} disabled={state === "pending"} className="w-full">
      {submitLabel(state)}
    </Button>
  );

  return (
    <StepLayout title={TEXTS.title} intro={TEXTS.intro} footer={footer}>
      <dl className="divide-y overflow-hidden rounded-md border bg-card">
        <Row label={TEXTS.baseCurrency} value={summary.baseCurrency} />
        <Row label={TEXTS.rateType} value={summary.rateType} />
        <Row label={TEXTS.cards} value={summary.cards === null ? "…" : TEXTS.cardCount(summary.cards)} />
        <Row label={TEXTS.ai} value={summary.ai} />
      </dl>
      {state === "failed" ? (
        <p role="alert" className="rounded-md bg-error-container p-3 text-sm text-error-on-container">
          {TEXTS.failed}
        </p>
      ) : null}
    </StepLayout>
  );
}
