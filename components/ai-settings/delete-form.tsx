"use client";

import type { JSX } from "react";
import type { DeleteError, OwnAi } from "@/lib/ai/settings/ai-form";
import type { Result } from "@/lib/result";
import { SettingsForm } from "./settings-form";
import { MODEL_ERRORS, SETTINGS_TEXTS } from "./texts";
import { useSentForm } from "./use-sent-form";

interface DeleteFormProps {
  connection: Pick<OwnAi, "provider" | "last4">;
  deleteKey: (formData: FormData) => Promise<Result<"deleted", DeleteError>>;
  onDeleted: () => void;
  onCancel: () => void;
}

/** Deletes the key that the person sees, and no other one that took its place meanwhile. */
export function DeleteForm({ connection: { provider, last4 }, deleteKey, onDeleted, onCancel }: DeleteFormProps): JSX.Element {
  const t = SETTINGS_TEXTS.confirmDelete;
  const form = useSentForm(deleteKey, onDeleted);
  const error = form.pending ? null : form.error;

  return (
    <SettingsForm
      label={t.title}
      onSubmit={form.send}
      pending={form.pending}
      message={error ? MODEL_ERRORS[error.code] : null}
      submitLabel={t.submit}
      pendingLabel={t.pending}
      pendingNote={null}
      onCancel={onCancel}
      isDestructive
    >
      <h3 className="text-base font-semibold">{t.title}</h3>
      <p className="text-sm">{t.body(last4)}</p>
      <p className="text-sm text-muted-foreground">{t.provider}</p>
      <input type="hidden" name="provider" value={provider} />
      <input type="hidden" name="last4" value={last4} />
    </SettingsForm>
  );
}
