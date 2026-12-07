"use client";

import type { JSX } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GUIDE_PAGES, GUIDE_STEPS } from "@/lib/ai/key-guide/guided-providers";
import type { GuideStep, GuidedProvider } from "@/lib/ai/key-guide/guided-providers";
import { GUIDE_TEXTS, PROVIDER_NAMES, STEP_TEXTS } from "../texts";
import { GoogleNotice } from "./google-notice";
import { PageLink } from "./page-link";
import { StageFrame } from "./stage-frame";
import type { GuidePlace } from "./stage-frame";
import { StageHeading } from "./stage-heading";
import type { Guide } from "./use-guide";

interface StepItemProps {
  place: GuidePlace;
  provider: GuidedProvider;
  step: GuideStep;
  number: number;
  isDone: boolean;
  onToggle: () => void;
}

function StepItem({ place, provider, step, number, isDone, onToggle }: StepItemProps): JSX.Element {
  const t = GUIDE_TEXTS.guide;
  const { title, detail } = STEP_TEXTS[provider][step];
  const page = step === "copy" ? null : GUIDE_PAGES[provider][step];
  const Heading = place.level === 2 ? "h3" : "h4";

  return (
    <li className="flex flex-col gap-2 rounded-md border bg-card p-4">
      <Heading className="font-medium">
        {number}. {title}
      </Heading>
      <p className="text-sm text-muted-foreground">{detail}</p>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        {page ? <PageLink href={page}>{t.openPage(new URL(page).host)}</PageLink> : null}
        <label className="relative ml-auto flex min-h-11 items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            aria-label={t.markDone(title)}
            checked={isDone}
            onChange={onToggle}
            className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
          <span
            aria-hidden
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border border-muted-foreground bg-card text-primary-foreground peer-checked:border-primary peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring [&>svg]:opacity-0 peer-checked:[&>svg]:opacity-100"
          >
            <Check strokeWidth={3} className="h-3.5 w-3.5" />
          </span>
          {t.done}
        </label>
      </div>
    </li>
  );
}

interface StepsStageProps {
  place: GuidePlace;
  guide: Pick<Guide, "takesFocus" | "doneSteps" | "toggleStep">;
  provider: GuidedProvider;
  onNext: () => void;
  onAnother: () => void;
}

/** How to get a key of this provider. Nothing here is required to go on. */
export function StepsStage({ place, guide, provider, onNext, onAnother }: StepsStageProps): JSX.Element {
  const t = GUIDE_TEXTS.guide;
  const providerName = PROVIDER_NAMES[provider];
  const isDone = (step: GuideStep): boolean => guide.doneSteps.includes(`${provider}/${step}`);

  return (
    <StageFrame place={place} nextLabel={t.next} onNext={onNext} missing={null}>
      <div className="flex flex-col gap-2">
        <StageHeading level={place.level} takesFocus={guide.takesFocus}>
          {t.title(providerName)}
        </StageHeading>
        <p className="text-sm text-muted-foreground">{t.intro(GUIDE_STEPS.length, providerName)}</p>
      </div>
      {provider === "google" ? <GoogleNotice /> : null}
      <ol role="list" className="flex flex-col gap-3">
        {GUIDE_STEPS.map((step, index) => (
          <StepItem
            key={step}
            place={place}
            provider={provider}
            step={step}
            number={index + 1}
            isDone={isDone(step)}
            onToggle={() => guide.toggleStep(`${provider}/${step}`)}
          />
        ))}
      </ol>
      <p role="status" className="text-sm tabular-nums text-muted-foreground">
        {t.progress(GUIDE_STEPS.filter(isDone).length, GUIDE_STEPS.length)}
      </p>
      <Button type="button" variant="ghost" onClick={onAnother} className="w-full">
        {t.another}
      </Button>
    </StageFrame>
  );
}
