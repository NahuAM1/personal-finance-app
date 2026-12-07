"use client";

import { forwardRef, useId } from "react";
import type { ComponentPropsWithoutRef, JSX, ReactNode } from "react";
import { cn } from "@/lib/utils";

// AUREN's shared/ui/choice-group, with plain radio buttons: one card each.

interface ChoiceGroupProps {
  legend: string;
  /** What is wrong with the choice. Null when nothing is. */
  error: string | null;
  className?: string;
  children: ReactNode;
}

export function ChoiceGroup({ legend, error, className, children }: ChoiceGroupProps): JSX.Element {
  const errorId = useId();

  return (
    <fieldset aria-describedby={error ? errorId : undefined} className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className={className}>{children}</div>
      {error ? (
        <p id={errorId} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

type ChoiceCardProps = Omit<ComponentPropsWithoutRef<"input">, "type"> & { children: ReactNode };

/** A radio button that looks like a card, and is all of it. */
export const ChoiceCard = forwardRef<HTMLInputElement, ChoiceCardProps>(function ChoiceCard(
  { className, children, ...input },
  ref,
) {
  return (
    <label
      className={cn(
        "relative flex min-h-11 cursor-pointer items-start gap-3 rounded-md border bg-card p-3 text-sm font-medium transition-colors hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-brand-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
        className,
      )}
    >
      <input ref={ref} type="radio" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" {...input} />
      {children}
    </label>
  );
});
