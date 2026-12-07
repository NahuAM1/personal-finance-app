"use client";

import { useId } from "react";
import type { JSX } from "react";
import { Button } from "@/components/ui/button";
import {
  GUIDED_PROVIDERS,
  RECOMMENDED_PROVIDER,
  isGuided,
  startingModel,
} from "@/lib/ai/key-guide/guided-providers";
import type { GuidedProvider } from "@/lib/ai/key-guide/guided-providers";
import { monthlyCost } from "@/lib/ai/key-guide/monthly-cost";
import type { AiProvider } from "@/lib/ai/model-registry";
import { GUIDED_PROVIDER_TEXTS, GUIDE_TEXTS, costNote, formatDollars } from "../texts";
import { ChoiceCard, ChoiceGroup } from "./choice";
import { GoogleNotice } from "./google-notice";
import { StageFrame } from "./stage-frame";
import type { GuidePlace } from "./stage-frame";
import { StageHeading } from "./stage-heading";

interface ProviderCardProps {
  candidate: GuidedProvider;
  checked: boolean;
  onChoose: () => void;
}

/** An AI in plain words, with what a month of it costs. */
function ProviderCard({ candidate, checked, onChoose }: ProviderCardProps): JSX.Element {
  const t = GUIDE_TEXTS.choose;
  const { name, about } = GUIDED_PROVIDER_TEXTS[candidate];
  const id = useId();

  return (
    <ChoiceCard
      name="guideProvider"
      value={candidate}
      aria-label={name}
      aria-describedby={id}
      // Tapped before the page was ready, it is already chosen on the screen.
      ref={(input) => {
        if (input?.checked && !checked) onChoose();
      }}
      checked={checked}
      onChange={onChoose}
    >
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-base">{name}</span>
        <span id={id} className="flex flex-col items-start gap-1 font-normal">
          {candidate === RECOMMENDED_PROVIDER ? (
            <span className="rounded-full border border-primary px-2.5 py-0.5 text-xs font-medium text-primary">
              {t.recommended}
            </span>
          ) : null}
          <span className="tabular-nums">{t.cost(formatDollars(monthlyCost(startingModel(candidate))))}</span>
          <span className="text-muted-foreground">{about}</span>
        </span>
      </span>
    </ChoiceCard>
  );
}

interface ChooseStageProps {
  place: GuidePlace;
  takesFocus: boolean;
  provider: AiProvider | null;
  onProviderChange: (provider: AiProvider) => void;
  onNext: () => void;
  onHasKey: () => void;
  onAdvanced: () => void;
}

/** Which AI, and what a key is for who never heard of one. */
export function ChooseStage({
  place,
  takesFocus,
  provider,
  onProviderChange,
  onNext,
  onHasKey,
  onAdvanced,
}: ChooseStageProps): JSX.Element {
  const t = GUIDE_TEXTS.choose;
  const { readOn } = startingModel(RECOMMENDED_PROVIDER);

  return (
    <StageFrame
      place={place}
      nextLabel={t.next}
      onNext={onNext}
      missing={isGuided(provider) ? null : t.incomplete}
    >
      <StageHeading level={place.level} takesFocus={takesFocus}>
        {t.title}
      </StageHeading>
      <div className="flex flex-col gap-1 text-sm">
        <p className="font-medium">{GUIDE_TEXTS.whatIsIt.title}</p>
        <p className="text-muted-foreground">{GUIDE_TEXTS.whatIsIt.text}</p>
      </div>
      <Button type="button" variant="outline" onClick={onHasKey} className="w-full">
        {t.hasKey}
      </Button>
      <ChoiceGroup legend={t.legend} error={null} className="flex flex-col gap-3">
        {GUIDED_PROVIDERS.map((candidate) => (
          <ProviderCard
            key={candidate}
            candidate={candidate}
            checked={provider === candidate}
            onChoose={() => onProviderChange(candidate)}
          />
        ))}
      </ChoiceGroup>
      {provider === "google" ? <GoogleNotice /> : null}
      <p className="text-sm text-muted-foreground">{costNote(readOn)}</p>
      <Button type="button" variant="ghost" onClick={onAdvanced} className="w-full">
        {t.advanced}
      </Button>
    </StageFrame>
  );
}
