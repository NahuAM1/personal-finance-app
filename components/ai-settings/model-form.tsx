"use client";

import { useState } from "react";
import type { JSX } from "react";
import type { AiChoice, AiError, ModelError, SavedModel } from "@/lib/ai/settings/ai-form";
import type { Result } from "@/lib/result";
import { ModelField } from "./ai-fields";
import { KeyForm } from "./key-form";
import { SettingsForm } from "./settings-form";
import { FIELD_TEXTS, MODEL_ERRORS, SETTINGS_TEXTS, fieldErrorText } from "./texts";
import { useSentForm } from "./use-sent-form";

// Ported from AUREN's src/modules/settings/components/model-form.tsx.

interface ModelFormProps {
  connection: AiChoice;
  changeModel: (formData: FormData) => Promise<Result<SavedModel, ModelError>>;
  saveKey: (formData: FormData) => Promise<Result<SavedModel, AiError>>;
  onSaved: (saved: SavedModel) => void;
  onCancel: () => void;
}

/** Another model of the same provider, with the key that is stored. */
export function ModelForm({ connection, changeModel, saveKey, onSaved, onCancel }: ModelFormProps): JSX.Element {
  // What the form is about: what is connected may change while it is open.
  const [{ provider, model, baseUrl }] = useState(connection);
  const [sentModel, setSentModel] = useState(model);
  const form = useSentForm(changeModel, onSaved);
  const error = form.pending ? null : form.error;

  const send = (formData: FormData): void => {
    const sent = formData.get(provider === "openai_compatible" ? "modelName" : "model");
    setSentModel(typeof sent === "string" ? sent : "");
    form.send(formData);
  };

  // The stored key is of no use any more: it is asked for, with the same model.
  if (error?.code === "key_unreadable" || error?.code === "key_refused") {
    return (
      <KeyForm
        label={SETTINGS_TEXTS.changeKey}
        initial={{ provider, model: sentModel, baseUrl }}
        reason={MODEL_ERRORS[error.code]}
        saveKey={saveKey}
        onSaved={onSaved}
        onCancel={onCancel}
      />
    );
  }

  return (
    <SettingsForm
      label={SETTINGS_TEXTS.changeModel}
      onSubmit={send}
      pending={form.pending}
      message={error && error.code !== "invalid_input" ? MODEL_ERRORS[error.code] : null}
      submitLabel={SETTINGS_TEXTS.modelSubmit}
      pendingLabel={SETTINGS_TEXTS.modelPending}
      pendingNote={FIELD_TEXTS.pendingNote}
      onCancel={onCancel}
    >
      <p className="text-sm text-muted-foreground">{SETTINGS_TEXTS.modelNote}</p>
      <input type="hidden" name="provider" value={provider} />
      <ModelField
        provider={provider}
        initial={model}
        error={fieldErrorText(error?.code === "invalid_input" ? error.fields.model : null)}
      />
    </SettingsForm>
  );
}
