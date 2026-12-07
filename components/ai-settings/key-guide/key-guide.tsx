"use client";

import type { JSX } from "react";
import { isGuided } from "@/lib/ai/key-guide/guided-providers";
import type { AiProvider } from "@/lib/ai/model-registry";
import { ChooseStage } from "./choose-stage";
import type { GuidePlace } from "./stage-frame";
import { StepsStage } from "./steps-stage";
import type { Guide } from "./use-guide";

// Ported from AUREN's src/modules/onboarding/key-guide/components: the guide to get a key,
// which the settings show and the onboarding will show.

interface KeyGuideProps {
  guide: Guide;
  place: GuidePlace;
  provider: AiProvider | null;
  onProviderChange: (provider: AiProvider) => void;
}

/** What comes before the field, for who does not have a key yet. */
export function KeyGuide({ guide, place, provider, onProviderChange }: KeyGuideProps): JSX.Element {
  if (guide.stage === "steps" && isGuided(provider)) {
    return (
      <StepsStage
        key="steps"
        place={place}
        guide={guide}
        provider={provider}
        onNext={() => guide.paste(false)}
        onAnother={guide.choose}
      />
    );
  }

  return (
    <ChooseStage
      key="choose"
      place={place}
      takesFocus={guide.takesFocus}
      provider={provider}
      onProviderChange={onProviderChange}
      onNext={guide.follow}
      onHasKey={() => guide.paste(!isGuided(provider))}
      onAdvanced={guide.advance}
    />
  );
}
