"use client";

import { useId, useState } from "react";
import type { JSX } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FIELD_TEXTS } from "./texts";

// Ported from AUREN's src/modules/onboarding/components/key-field.tsx.

interface KeyFieldProps {
  /** Where the provider creates keys, when it is known. */
  keyPage: string | null;
  error: string | null;
  /** What to do about what went wrong. Null when nothing did. */
  help: string | null;
  onType: (key: string) => void;
}

/** The key is only what is being typed: the stored one never comes back. */
export function KeyField({ keyPage, error, help, onType }: KeyFieldProps): JSX.Element {
  const id = useId();
  const [isShown, setIsShown] = useState(false);
  const described = [...(error ? [`${id}-error`] : []), ...(help ? [`${id}-help`] : []), `${id}-hint`];

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{FIELD_TEXTS.apiKey}</Label>
      <div className="relative">
        <Input
          id={id}
          name="apiKey"
          type={isShown ? "text" : "password"}
          required
          // A password manager would fill in the password of this site.
          autoComplete="new-password"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby={described.join(" ")}
          onChange={(event) => onType(event.target.value)}
          className="h-11 pr-12"
        />
        <Button
          type="button"
          variant="ghost"
          aria-label={isShown ? FIELD_TEXTS.hideKey : FIELD_TEXTS.showKey}
          onClick={() => setIsShown(!isShown)}
          className="absolute right-0 top-0 h-11 w-11 p-0 text-muted-foreground"
        >
          {isShown ? (
            <EyeOff aria-hidden strokeWidth={1.75} className="h-5 w-5" />
          ) : (
            <Eye aria-hidden strokeWidth={1.75} className="h-5 w-5" />
          )}
        </Button>
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {help ? (
        <p id={`${id}-help`} className="text-sm">
          {help}
        </p>
      ) : null}
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {FIELD_TEXTS.apiKeyHint}
      </p>
      {keyPage ? (
        <a
          href={keyPage}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center self-start rounded-sm text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {FIELD_TEXTS.keyPage}
        </a>
      ) : null}
    </div>
  );
}
