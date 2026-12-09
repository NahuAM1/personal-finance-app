"use client";

import type { JSX, ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { STEPS, stepPath } from "./steps";
import type { OnboardingStep } from "./steps";
import { ONBOARDING_TEXTS } from "./texts";

interface OnboardingShellProps {
  /** Null while it is not known. */
  step: OnboardingStep | null;
  onSignOut: () => void;
  children: ReactNode;
}

/** The way back, the way out, and how much is left: around every step. */
export function OnboardingShell({ step, onSignOut, children }: OnboardingShellProps): JSX.Element {
  const previous = STEPS.find((candidate) => candidate + 1 === step) ?? null;

  return (
    <div className="flex min-h-dvh flex-col bg-background pb-safe text-foreground">
      <header className="mx-auto flex w-full max-w-md flex-col gap-3 px-4 pt-safe">
        <div className="flex min-h-14 items-center justify-between gap-3 pt-2">
          {previous ? (
            <Button asChild variant="ghost" className="-ml-2 px-2 text-muted-foreground">
              <Link href={stepPath(previous)}>
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                {ONBOARDING_TEXTS.back}
              </Link>
            </Button>
          ) : (
            <span />
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={onSignOut}
            className="-mr-2 px-2 text-destructive hover:bg-error-container hover:text-error-on-container"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {ONBOARDING_TEXTS.signOut}
          </Button>
        </div>
        <div className="flex min-h-9 flex-col gap-1.5">
          <h1 className="text-label text-muted-foreground">{ONBOARDING_TEXTS.heading}</h1>
          {step ? (
            <>
              <p className="text-xs tabular-nums text-muted-foreground">
                {ONBOARDING_TEXTS.progress(step, STEPS.length)}
              </p>
              <div aria-hidden="true" className="flex gap-1">
                {STEPS.map((candidate) => (
                  <span
                    key={candidate}
                    className={cn("h-1.5 flex-1 rounded-full", candidate <= step ? "bg-primary" : "bg-muted")}
                  />
                ))}
              </div>
            </>
          ) : null}
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-6 pt-4">{children}</main>
    </div>
  );
}

interface StepLayoutProps {
  title: string;
  intro: string;
  children: ReactNode;
  /** The ways on, at the end of the screen. */
  footer: ReactNode;
}

/** A step: what it is about, what it asks, and how to go on. */
export function StepLayout({ title, intro, children, footer }: StepLayoutProps): JSX.Element {
  return (
    <section aria-labelledby="onboarding-step-title" className="flex flex-1 flex-col gap-6">
      <div className="space-y-2">
        <h2 id="onboarding-step-title" className="text-headline text-foreground">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{intro}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
      <div className="mt-auto flex flex-col gap-2 pt-2">{footer}</div>
    </section>
  );
}

interface StateMessageProps {
  message: string;
  /** Null when there is nothing to try again. */
  onRetry: (() => void) | null;
}

/** While a step is not known yet, or could not be read. */
export function StateMessage({ message, onRetry }: StateMessageProps): JSX.Element {
  if (!onRetry) {
    return (
      <p role="status" className="py-8 text-center text-sm text-muted-foreground">
        {message}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3 py-8">
      <p role="alert" className="text-sm">
        {message}
      </p>
      <Button type="button" variant="outline" onClick={onRetry} className="w-full">
        {ONBOARDING_TEXTS.retry}
      </Button>
    </div>
  );
}
