"use client";

import { useId } from "react";
import type { FormEvent, JSX, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SETTINGS_TEXTS } from "./texts";

// AUREN's src/modules/settings/components/settings-form.tsx, sent with fetch.

interface SettingsFormProps {
  label: string;
  onSubmit: (formData: FormData) => void;
  pending: boolean;
  /** What went wrong that is not of a field. Null when nothing did. */
  message: string | null;
  submitLabel: string;
  pendingLabel: string;
  /** What to expect while it is on its way. Null: nothing to say. */
  pendingNote: string | null;
  /** Null where there is nothing to go back to. */
  onCancel: (() => void) | null;
  /** What it does cannot be undone. */
  isDestructive?: boolean;
  children: ReactNode;
}

/** One change of the settings, with its button. */
export function SettingsForm({
  label,
  onSubmit,
  pending,
  message,
  submitLabel,
  pendingLabel,
  pendingNote,
  onCancel,
  isDestructive = false,
  children,
}: SettingsFormProps): JSX.Element {
  const noteId = useId();

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!pending) onSubmit(new FormData(event.currentTarget));
  };

  return (
    <form aria-label={label} aria-busy={pending} onSubmit={submit} noValidate className="flex flex-col gap-5">
      {children}
      {message ? (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      ) : null}
      <div className="flex flex-col gap-3">
        {pending && pendingNote ? (
          <p id={noteId} role="status" className="text-sm text-muted-foreground">
            {pendingNote}
          </p>
        ) : null}
        <Button
          type="submit"
          variant={isDestructive ? "destructive" : "default"}
          disabled={pending}
          aria-describedby={pending && pendingNote ? noteId : undefined}
          className="w-full"
        >
          {pending ? pendingLabel : submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="outline" disabled={pending} onClick={onCancel} className="w-full">
            {SETTINGS_TEXTS.cancel}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
