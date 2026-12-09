"use client";

import { useState } from "react";
import type { JSX } from "react";
import { CardForm } from "@/components/card-form";
import { useCards } from "@/hooks/use-cards";
import type { CardDraft } from "@/lib/cards";
import { CardsStepView } from "./cards-step-view";

/** Step 2, with the cards the person has and the form of Mis tarjetas to add more. */
export function CardsStep({ onContinue }: { onContinue: () => void }): JSX.Element {
  const { cards, loading, createCard } = useCards();
  const [adding, setAdding] = useState<boolean>(false);

  const add = async (draft: CardDraft): Promise<void> => {
    if ((await createCard(draft)) !== null) setAdding(false);
  };

  return (
    <CardsStepView
      cards={cards}
      loading={loading}
      adding={adding}
      form={<CardForm initialData={null} onSubmit={add} onCancel={() => setAdding(false)} />}
      onAdd={() => setAdding(true)}
      onContinue={onContinue}
    />
  );
}
