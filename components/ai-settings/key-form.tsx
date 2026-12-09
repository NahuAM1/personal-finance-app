"use client";

import { useState } from "react";
import type { JSX } from "react";
import { firstStage } from "@/lib/ai/key-guide/guide-stage";
import type { AiProvider } from "@/lib/ai/model-registry";
import type { AiChoice, AiError, SavedModel } from "@/lib/ai/settings/ai-form";
import type { Result } from "@/lib/result";
import { AiFields } from "./ai-fields";
import { KeyGuide } from "./key-guide/key-guide";
import { useGuide } from "./key-guide/use-guide";
import { SettingsForm } from "./settings-form";
import { FIELD_TEXTS, REQUEST_ERRORS, SETTINGS_TEXTS } from "./texts";
import { useSentForm } from "./use-sent-form";

// Ported from AUREN's src/modules/settings/components/key-form.tsx and
// src/modules/onboarding/components/use-ai-form.ts.

/** Below the title of the window. */
const HEADING_LEVEL = 3;

interface KeyFormProps {
  label: string;
  /** What the fields start with. Null without anything connected. */
  initial: AiChoice | null;
  /** Why it is asked for, when it is not the person who wants to change it. */
  reason: string | null;
  saveKey: (formData: FormData) => Promise<Result<SavedModel, AiError>>;
  onSaved: (saved: SavedModel) => void;
  /** Null where there is nothing to go back to. */
  onCancel: (() => void) | null;
}

/** Another key, with the guide to get one. The stored one is not in it, not even hidden. */
export function KeyForm({ label, initial, reason, saveKey, onSaved, onCancel }: KeyFormProps): JSX.Element {
  const form = useSentForm(saveKey, onSaved);
  const [provider, setProvider] = useState<AiProvider | null>(initial?.provider ?? null);
  // What was wrong with another provider says nothing about this one.
  const error: AiError | null = form.pending ? null : form.error;
  // It takes the place of the button that opened it.
  const guide = useGuide(firstStage(initial, reason), initial !== null, error);

  const chooseProvider = (next: AiProvider | null): void => {
    setProvider(next);
    form.forget();
  };

  if (guide.stage === "choose" || guide.stage === "steps") {
    return (
      <KeyGuide
        guide={guide}
        place={{ level: HEADING_LEVEL, label, onCancel }}
        provider={provider}
        onProviderChange={chooseProvider}
      />
    );
  }

  return (
    <SettingsForm
      label={label}
      onSubmit={form.send}
      pending={form.pending}
      message={error && error.code !== "invalid_input" ? REQUEST_ERRORS[error.code] : null}
      submitLabel={SETTINGS_TEXTS.keySubmit}
      pendingLabel={FIELD_TEXTS.pending}
      pendingNote={FIELD_TEXTS.pendingNote}
      onCancel={onCancel}
    >
      {reason ? (
        <p role="alert" className="text-sm text-destructive">
          {reason}
        </p>
      ) : null}
      {initial ? <p className="text-sm text-muted-foreground">{SETTINGS_TEXTS.keyNote}</p> : null}
      <AiFields
        guide={guide}
        level={HEADING_LEVEL}
        provider={provider}
        onProviderChange={chooseProvider}
        initial={initial}
        error={error}
        pending={form.pending}
      />
    </SettingsForm>
  );
}
