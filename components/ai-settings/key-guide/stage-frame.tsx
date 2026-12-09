"use client";

import { useId } from "react";
import type { FormEvent, JSX, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SETTINGS_TEXTS } from "../texts";
import type { HeadingLevel } from "./stage-heading";

/** Where the guide is shown. */
export interface GuidePlace {
  level: HeadingLevel;
  /** What it changes, for the settings. Null in the onboarding, which says it in its title. */
  label: string | null;
  /** Null in the onboarding, which is not left halfway. */
  onCancel: (() => void) | null;
}

interface StageFrameProps {
  place: GuidePlace;
  nextLabel: string;
  onNext: () => void;
  /** What is missing to go on. Null when nothing is. */
  missing: string | null;
  children: ReactNode;
}

/** One stage, with its button. Nothing of it reaches the server. */
export function StageFrame({
  place: { label, onCancel },
  nextLabel,
  onNext,
  missing,
  children,
}: StageFrameProps): JSX.Element {
  const noteId = useId();

  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (missing === null) onNext();
  };

  // A form keeps its radio buttons apart from those of the stages that stay hidden.
  return (
    <form aria-label={label ?? undefined} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-col gap-5">{children}</div>
      <div className="flex flex-col gap-3">
        {missing === null ? null : (
          <p id={noteId} className="text-sm text-muted-foreground">
            {missing}
          </p>
        )}
        <Button
          type="submit"
          disabled={missing !== null}
          aria-describedby={missing === null ? undefined : noteId}
          className="w-full"
        >
          {nextLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel} className="w-full">
            {SETTINGS_TEXTS.cancel}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
