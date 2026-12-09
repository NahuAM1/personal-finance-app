"use client";

import { useId, useState } from "react";
import type { ComponentPropsWithoutRef, JSX } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GUIDED_PROVIDERS, isGuided, startingModel } from "@/lib/ai/key-guide/guided-providers";
import type { GuidedProvider } from "@/lib/ai/key-guide/guided-providers";
import { isAnother } from "@/lib/ai/key-guide/key-recognition";
import { monthlyCost } from "@/lib/ai/key-guide/monthly-cost";
import { AI_PROVIDERS, KEY_PAGES, findModel, listModels } from "@/lib/ai/model-registry";
import type { AiModel, AiProvider } from "@/lib/ai/model-registry";
import type { AiChoice, AiError, AiErrors } from "@/lib/ai/settings/ai-form";
import { KeyField } from "./key-field";
import { ChoiceCard, ChoiceGroup } from "./key-guide/choice";
import { GoogleNotice } from "./key-guide/google-notice";
import { PageLink } from "./key-guide/page-link";
import { StageHeading } from "./key-guide/stage-heading";
import type { HeadingLevel } from "./key-guide/stage-heading";
import { troubleOf } from "./key-guide/trouble";
import type { Guide } from "./key-guide/use-guide";
import {
  FIELD_TEXTS,
  GUIDE_TEXTS,
  PROVIDER_NAMES,
  fieldErrorText,
  formatDollars,
  formatPrice,
  formatReadOn,
} from "./texts";

// Ported from AUREN's src/modules/onboarding/components/ai-fields.tsx: the last stage of the
// guide, with the key, and the fields of the advanced options.

/** What a month of a model costs, and its prices as the registry says them. */
export function priceText({ inputPrice, outputPrice, readOn, ...model }: AiModel): string {
  const month = FIELD_TEXTS.monthlyCost(formatDollars(monthlyCost({ inputPrice, outputPrice, ...model })));
  const prices = FIELD_TEXTS.price(
    formatPrice(inputPrice),
    formatPrice(outputPrice),
    formatReadOn(readOn),
  );
  return `${month} ${prices}`;
}

interface TextFieldProps extends ComponentPropsWithoutRef<"input"> {
  name: string;
  label: string;
  hint: string;
  error: string | null;
}

function TextField({ label, hint, error, ...input }: TextFieldProps): JSX.Element {
  const id = useId();
  const described = [...(error ? [`${id}-error`] : []), `${id}-hint`];

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        aria-invalid={error !== null}
        aria-describedby={described.join(" ")}
        className="h-11"
        {...input}
      />
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}

interface ModelFieldProps {
  provider: AiProvider;
  /** Empty without one. */
  initial: string;
  error: string | null;
}

/** A model of the list, with what a month of it costs, or the name of one that is not. */
export function ModelField({ provider, initial, error }: ModelFieldProps): JSX.Element {
  const id = useId();
  const [modelId, setModelId] = useState(initial);
  const model = findModel(provider, modelId);

  if (provider === "openai_compatible") {
    return (
      <TextField
        name="modelName"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        label={FIELD_TEXTS.modelName}
        hint={FIELD_TEXTS.modelNameHint}
        defaultValue={initial}
        error={error}
      />
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{FIELD_TEXTS.model}</Label>
      <select
        id={id}
        name="model"
        required
        aria-invalid={error !== null}
        aria-describedby={error ? `${id}-error` : undefined}
        // A model that left the list has to be chosen again.
        value={model?.id ?? ""}
        onChange={(event) => setModelId(event.target.value)}
        className="h-11 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value="">{FIELD_TEXTS.chooseModel}</option>
        {listModels(provider).map(({ id: optionId, label }) => (
          <option key={optionId} value={optionId}>
            {label}
          </option>
        ))}
      </select>
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {model ? priceText(model) : null}
      </p>
    </div>
  );
}

interface AdvancedFieldsProps {
  provider: AiProvider | null;
  onProviderChange: (provider: AiProvider) => void;
  initial: AiChoice | null;
  errors: AiErrors | null;
}

/** The provider, its model and its server. Another provider starts anew. */
function AdvancedFields({ provider, onProviderChange, initial, errors }: AdvancedFieldsProps): JSX.Element {
  const own = initial?.provider === provider ? initial : null;
  const firstModel = own?.model ?? (isGuided(provider) ? startingModel(provider).id : "");

  return (
    <>
      <ChoiceGroup
        legend={FIELD_TEXTS.provider}
        error={fieldErrorText(errors?.provider ?? null)}
        className="grid grid-cols-2 gap-2"
      >
        {AI_PROVIDERS.map((candidate) => (
          <ChoiceCard
            key={candidate}
            name="provider"
            value={candidate}
            required
            // Tapped before the page was ready, it is already chosen on the screen.
            ref={(input) => {
              if (input?.checked && provider !== candidate) onProviderChange(candidate);
            }}
            checked={provider === candidate}
            onChange={() => onProviderChange(candidate)}
            className={candidate === "openai_compatible" ? "col-span-2" : ""}
          >
            {PROVIDER_NAMES[candidate]}
          </ChoiceCard>
        ))}
      </ChoiceGroup>
      {provider ? (
        <ModelField
          key={provider}
          provider={provider}
          initial={firstModel}
          error={fieldErrorText(errors?.model ?? null)}
        />
      ) : null}
      {provider === "openai_compatible" ? (
        <TextField
          name="baseUrl"
          type="url"
          inputMode="url"
          autoComplete="off"
          required
          label={FIELD_TEXTS.baseUrl}
          hint={FIELD_TEXTS.baseUrlHint}
          defaultValue={own?.baseUrl ?? ""}
          error={fieldErrorText(errors?.baseUrl ?? null)}
        />
      ) : null}
    </>
  );
}

interface WhoseKeyProps {
  provider: AiProvider | null;
  onProviderChange: (provider: AiProvider) => void;
  error: string | null;
}

/** For a key that does not say whose it is. */
function WhoseKey({ provider, onProviderChange, error }: WhoseKeyProps): JSX.Element {
  return (
    <ChoiceGroup legend={GUIDE_TEXTS.key.askProvider} error={error} className="grid grid-cols-2 gap-2">
      {GUIDED_PROVIDERS.map((candidate) => (
        <ChoiceCard
          key={candidate}
          name="provider"
          value={candidate}
          required
          checked={provider === candidate}
          onChange={() => onProviderChange(candidate)}
        >
          {PROVIDER_NAMES[candidate]}
        </ChoiceCard>
      ))}
    </ChoiceGroup>
  );
}

/** The model that a key is tried with: the stored one, or the one that costs least. */
function chosenModel(provider: GuidedProvider, initial: AiChoice | null): AiModel {
  const stored = initial?.provider === provider ? findModel(provider, initial.model) : null;
  return stored ?? startingModel(provider);
}

interface AiFieldsProps {
  guide: Guide;
  level: HeadingLevel;
  provider: AiProvider | null;
  onProviderChange: (provider: AiProvider | null) => void;
  /** What is connected. Null without anything. */
  initial: AiChoice | null;
  error: AiError | null;
  pending: boolean;
}

/** The last stage of the guide: the key, with the AI it is of. */
export function AiFields({
  guide,
  level,
  provider,
  onProviderChange,
  initial,
  error,
  pending,
}: AiFieldsProps): JSX.Element {
  const t = GUIDE_TEXTS.key;
  // Another field is another key.
  const [fieldNumber, setFieldNumber] = useState(0);

  const { hasText, recognized } = guide.typedKey;
  const isAdvanced = guide.stage === "advanced";
  // Another server is only in the advanced options.
  const chosen = isAdvanced || isGuided(provider) ? provider : null;
  const shown = chosen ?? recognized;
  const asksWhose = !isAdvanced && guide.isDirect && hasText && recognized === null;
  const isOfAnother = isAnother(chosen, recognized);

  const trouble = troubleOf(error, shown);
  const errors = error?.code === "invalid_input" ? error.fields : null;
  const keyError = errors?.apiKey ?? null;
  const keyErrorText = keyError === "key_of_another_provider" ? t.ofAnotherError : fieldErrorText(keyError);

  const chooseAnew = (next: AiProvider): void => {
    // Nothing of one provider goes to another one.
    if (shown !== null) {
      setFieldNumber(fieldNumber + 1);
      guide.readKey("");
    }
    onProviderChange(next);
  };
  /** What is on the screen becomes what was chosen, and what went wrong is over. */
  const keepShown = (): void => onProviderChange(shown);

  const statusText = (): string | null => {
    if (isAdvanced || !isGuided(shown) || isOfAnother) return null;
    const name = PROVIDER_NAMES[shown];
    const model = chosenModel(shown, initial).label;
    return recognized === null ? t.using(name, model) : t.recognized(name, model);
  };

  return (
    <>
      <StageHeading
        key={guide.stage}
        level={level}
        // What is wrong takes it.
        takesFocus={guide.takesFocus && errors === null}
      >
        {isAdvanced ? t.advancedTitle : t.title}
      </StageHeading>
      {isAdvanced ? (
        <AdvancedFields provider={shown} onProviderChange={chooseAnew} initial={initial} errors={errors} />
      ) : null}
      {!isAdvanced && shown === null ? <p className="text-sm text-muted-foreground">{t.direct}</p> : null}
      {!isAdvanced && isGuided(shown) ? (
        <>
          {asksWhose ? null : <input type="hidden" name="provider" value={shown} />}
          <input type="hidden" name="model" value={chosenModel(shown, initial).id} />
        </>
      ) : null}
      <KeyField
        key={`key-${fieldNumber}`}
        keyPage={isAdvanced && shown ? KEY_PAGES[shown] : null}
        error={keyErrorText}
        help={trouble?.text ?? null}
        onType={guide.readKey}
      />
      {trouble?.page ? (
        <PageLink href={trouble.page}>{GUIDE_TEXTS.guide.openPage(new URL(trouble.page).host)}</PageLink>
      ) : null}
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {statusText()}
      </p>
      {isOfAnother && chosen && recognized ? (
        <div className="flex flex-col gap-3">
          <p role="alert" className="text-sm text-destructive">
            {t.ofAnother(PROVIDER_NAMES[recognized], PROVIDER_NAMES[chosen])}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={(event) => {
              onProviderChange(recognized);
              // The button leaves with the message.
              event.currentTarget.form?.querySelector<HTMLInputElement>("input[name=apiKey]")?.focus();
            }}
            className="w-full"
          >
            {t.useRecognized(PROVIDER_NAMES[recognized])}
          </Button>
        </div>
      ) : null}
      {asksWhose ? (
        <WhoseKey
          provider={chosen}
          onProviderChange={onProviderChange}
          error={fieldErrorText(errors?.provider ?? null)}
        />
      ) : null}
      {shown === "google" ? <GoogleNotice /> : null}
      <div className="flex flex-col gap-1">
        {!isAdvanced && isGuided(shown) ? (
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              keepShown();
              guide.follow();
            }}
            className="w-full"
          >
            {t.steps}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            keepShown();
            guide.choose();
          }}
          className="w-full"
        >
          {isAdvanced ? t.backToGuide : t.another}
        </Button>
        {isAdvanced ? null : (
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              keepShown();
              guide.advance();
            }}
            className="w-full"
          >
            {GUIDE_TEXTS.choose.advanced}
          </Button>
        )}
      </div>
    </>
  );
}
