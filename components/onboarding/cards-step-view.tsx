"use client";

import type { JSX, ReactNode } from "react";
import { CreditCard, PlusCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCardLabel } from "@/lib/cards";
import type { Card } from "@/types/database";
import { StepLayout } from "./onboarding-shell";
import { ONBOARDING_TEXTS } from "./texts";

const TEXTS = ONBOARDING_TEXTS.cards;

interface CardsStepViewProps {
  cards: Card[];
  loading: boolean;
  adding: boolean;
  /** The form of a new card, shown while adding one. */
  form: ReactNode;
  onAdd: () => void;
  onContinue: () => void;
}

function CardList({ cards }: { cards: Card[] }): JSX.Element {
  return (
    <ul aria-label={TEXTS.listLabel} className="divide-y overflow-hidden rounded-md border bg-card">
      {cards.map((card) => (
        <li key={card.id} className="flex min-h-14 items-center gap-3 px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary">
            <CreditCard className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 break-words text-title-sm text-foreground">{formatCardLabel(card)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Step 2: the person's credit cards, all optional. */
export function CardsStepView({ cards, loading, adding, form, onAdd, onContinue }: CardsStepViewProps): JSX.Element {
  const hasCards = cards.length > 0;
  const footer = hasCards ? (
    <Button type="button" size="lg" onClick={onContinue} className="w-full">
      {ONBOARDING_TEXTS.continue}
    </Button>
  ) : (
    <Button type="button" variant="ghost" size="lg" onClick={onContinue} className="w-full">
      {TEXTS.skip}
    </Button>
  );

  return (
    <StepLayout title={TEXTS.title} intro={TEXTS.intro} footer={footer}>
      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          {TEXTS.loading}
        </p>
      ) : hasCards ? (
        <CardList cards={cards} />
      ) : (
        <p className="text-sm text-muted-foreground">{TEXTS.empty}</p>
      )}
      {adding ? (
        <div className="min-w-0 space-y-3 rounded-md border bg-card p-4">
          <h3 className="text-title-sm text-foreground">{TEXTS.formTitle}</h3>
          {form}
        </div>
      ) : (
        <Button type="button" variant="outline" onClick={onAdd} className="w-full">
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          {hasCards ? TEXTS.addAnother : TEXTS.add}
        </Button>
      )}
    </StepLayout>
  );
}
