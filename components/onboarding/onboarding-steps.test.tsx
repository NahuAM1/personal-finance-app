import type { ComponentProps, JSX } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AiSettingsPanel, OwnAiActions, OwnAiLoad } from "@/components/ai-settings/ai-settings-panel";
import type { OwnAi } from "@/lib/ai/settings/ai-form";
import { ok } from "@/lib/result";
import type { Card } from "@/types/database";
import { AiStepView } from "./ai-step-view";
import { CardsStepView } from "./cards-step-view";
import { OnboardingShell } from "./onboarding-shell";
import { ReadyStepView } from "./ready-step-view";
import { STEPS } from "./steps";

// The screens of the onboarding, as the server renders them.

const KEY: OwnAi = {
  provider: "anthropic",
  model: "claude-haiku-5-5",
  baseUrl: null,
  last4: "abcd",
  status: "valid",
};

const CARD: Card = {
  id: "card-1",
  user_id: "user-1",
  name: "Visa del Galicia",
  network: "visa",
  last_four: "1234",
  created_at: "2026-12-09T12:00:00Z",
  updated_at: "2026-12-09T12:00:00Z",
};

function actions(): OwnAiActions {
  return {
    saveKey: vi.fn(async () => ok({ provider: "anthropic" as const, model: "claude-haiku-5-5" })),
    changeModel: vi.fn(async () => ok({ provider: "anthropic" as const, model: "claude-opus-5-5" })),
    deleteKey: vi.fn(async () => ok("deleted" as const)),
    reload: vi.fn(),
  };
}

function panel(load: OwnAiLoad): ComponentProps<typeof AiSettingsPanel> {
  return {
    load,
    view: "summary",
    onViewChange: vi.fn(),
    actions: actions(),
    onSaved: vi.fn(),
    onDeleted: vi.fn(),
  };
}

function render(element: JSX.Element): string {
  return renderToStaticMarkup(element);
}

function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

function buttons(html: string): string[] {
  return (html.match(/<button[^>]*>.*?<\/button>/g) ?? []).map(textOf);
}

function button(html: string, label: string): string {
  return (html.match(/<button[^>]*>.*?<\/button>/g) ?? []).find((tag) => textOf(tag) === label) ?? "";
}

function aiStep(aiIncluded: boolean, load: OwnAiLoad, message: string | null = null): string {
  return render(
    <AiStepView aiIncluded={aiIncluded} panel={panel(load)} message={message} onContinue={vi.fn()} />,
  );
}

const SKIPS = ["Saltar", "Omitir", "Ahora no", "Más tarde"];

describe("the AI step on the free plan", () => {
  it("asks for a key with the guide and its monthly cost, and has no way to skip it", () => {
    const html = aiStep(false, { state: "ready", ownAi: null });
    const text = textOf(html);

    expect(html).toMatch(/<h2[^>]*>Conectá tu IA<\/h2>/);
    expect(text).toContain("Tu plan no incluye la IA de la app");
    expect(html).toMatch(/<form[^>]*aria-label="Conectar una IA"/);
    expect(html).toMatch(/<h3[^>]*>Elegí una IA<\/h3>/);
    expect(text).toContain("por mes (estimado)");
    for (const skip of SKIPS) expect(buttons(html)).not.toContain(skip);
    expect(button(html, "Continuar")).toMatch(/ disabled=""/);
    expect(text).not.toContain("Tu IA ya está incluida");
  });

  it("keeps Continuar disabled while the key was rejected", () => {
    const html = aiStep(false, { state: "ready", ownAi: { ...KEY, status: "invalid" } });

    expect(textOf(html)).toContain("Rechazada");
    expect(button(html, "Continuar")).toMatch(/ disabled=""/);
  });

  it("lets the person go on once their key is valid", () => {
    const html = aiStep(false, { state: "ready", ownAi: KEY });

    expect(textOf(html)).toContain("Válida");
    expect(button(html, "Continuar")).not.toMatch(/ disabled=""/);
  });

  it("says why the AI is still needed when finishing was refused", () => {
    const html = aiStep(false, { state: "ready", ownAi: null }, "Para terminar, conectá una IA.");

    expect(html).toMatch(/role="alert"[^>]*>Para terminar, conectá una IA\.</);
  });
});

describe("the AI step on a plan that includes the app's AI", () => {
  it("says that the plan includes it, and offers the person's own AI as an option", () => {
    const html = aiStep(true, { state: "ready", ownAi: null });
    const text = textOf(html);

    expect(html).toMatch(/<h2[^>]*>Tu IA ya está incluida<\/h2>/);
    expect(text).toContain("IA de Personal Wallet");
    expect(text).toContain("Incluida");
    expect(buttons(html)).toContain("Usar mi propia IA");
    expect(html).not.toContain("<form");
    expect(button(html, "Continuar")).not.toMatch(/ disabled=""/);
  });

  it("shows the person's own key when they have a valid one", () => {
    const html = aiStep(true, { state: "ready", ownAi: KEY });
    const text = textOf(html);

    expect(text).toContain("•••• abcd");
    expect(text).not.toContain("Tu IA ya está incluida");
    expect(button(html, "Continuar")).not.toMatch(/ disabled=""/);
  });
});

describe("the cards step", () => {
  const form = <form aria-label="Nueva tarjeta" />;

  it("can be skipped", () => {
    const html = render(
      <CardsStepView cards={[]} loading={false} adding={false} form={form} onAdd={vi.fn()} onContinue={vi.fn()} />,
    );

    expect(buttons(html)).toEqual(["Agregar una tarjeta", "Saltar"]);
    expect(textOf(html)).toContain("Todavía no cargaste tarjetas.");
    expect(html).not.toContain('aria-label="Nueva tarjeta"');
  });

  it("lists the cards that were added and goes on with Continuar", () => {
    const html = render(
      <CardsStepView cards={[CARD]} loading={false} adding={false} form={form} onAdd={vi.fn()} onContinue={vi.fn()} />,
    );

    expect(textOf(html)).toContain("Visa del Galicia · Visa •••• 1234");
    expect(buttons(html)).toEqual(["Agregar otra tarjeta", "Continuar"]);
  });

  it("shows the form of a new card in place of the button that opened it", () => {
    const html = render(
      <CardsStepView cards={[]} loading={false} adding form={form} onAdd={vi.fn()} onContinue={vi.fn()} />,
    );

    expect(html).toContain('aria-label="Nueva tarjeta"');
    expect(buttons(html)).toEqual(["Saltar"]);
  });
});

describe("the frame of every step", () => {
  it("lets the person sign out on every step, also while it is loading", () => {
    for (const step of [...STEPS, null]) {
      const html = render(
        <OnboardingShell step={step} onSignOut={vi.fn()}>
          <p>Paso</p>
        </OnboardingShell>,
      );
      expect(buttons(html)).toContain("Cerrar sesión");
    }
  });

  it("says how far the person is, and leads back to the previous step", () => {
    const html = render(
      <OnboardingShell step={2} onSignOut={vi.fn()}>
        <p>Paso</p>
      </OnboardingShell>,
    );

    expect(textOf(html)).toContain("Paso 2 de 4");
    expect(html).toMatch(/<a[^>]*href="\/onboarding\?step=1"/);
  });

  it("has nothing to go back to on the first step", () => {
    const html = render(
      <OnboardingShell step={1} onSignOut={vi.fn()}>
        <p>Paso</p>
      </OnboardingShell>,
    );

    expect(html).not.toContain("<a");
  });
});

describe("the ready step", () => {
  const summary = { baseCurrency: "ARS", rateType: "Blue", cards: 2, ai: "IA de Personal Wallet" };

  it("shows what was set up and finishes", () => {
    const html = render(<ReadyStepView summary={summary} state="idle" onComplete={vi.fn()} />);
    const text = textOf(html);

    for (const shown of ["¡Todo listo!", "ARS", "Blue", "2 tarjetas", "IA de Personal Wallet"]) {
      expect(text).toContain(shown);
    }
    expect(buttons(html)).toEqual(["Empezar a usar la app"]);
  });

  it("offers to try again when finishing failed", () => {
    const html = render(<ReadyStepView summary={summary} state="failed" onComplete={vi.fn()} />);

    expect(html).toMatch(/role="alert"/);
    expect(textOf(html)).toContain("No pudimos terminar la configuración.");
    expect(buttons(html)).toEqual(["Reintentar"]);
  });

  it("waits while it is being saved", () => {
    const html = render(<ReadyStepView summary={summary} state="pending" onComplete={vi.fn()} />);

    expect(button(html, "Guardando…")).toMatch(/ disabled=""/);
  });
});
