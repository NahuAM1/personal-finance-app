import type { JSX } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { OwnAi } from "@/lib/ai/settings/ai-form";
import { ok } from "@/lib/result";
import { AiSettingsPanel } from "./ai-settings-panel";
import type { OwnAiActions, OwnAiLoad, PanelView } from "./ai-settings-panel";

// The window "Tu IA" of Configuración, as the server renders each of its states.

const CONNECTED: OwnAi = {
  provider: "anthropic",
  model: "claude-haiku-5-5",
  baseUrl: null,
  last4: "abcd",
  status: "valid",
};

const COMPATIBLE: OwnAi = {
  provider: "openai_compatible",
  model: "acme/llm-2",
  baseUrl: "https://api.example.com/v1",
  last4: "wxyz",
  status: "valid",
};

function actions(): OwnAiActions {
  return {
    saveKey: vi.fn(async () => ok({ provider: "anthropic" as const, model: "claude-haiku-5-5" })),
    changeModel: vi.fn(async () => ok({ provider: "anthropic" as const, model: "claude-opus-5-5" })),
    deleteKey: vi.fn(async () => ok("deleted" as const)),
    reload: vi.fn(),
  };
}

function render(load: OwnAiLoad, view: PanelView = "summary"): string {
  const panel: JSX.Element = (
    <AiSettingsPanel
      load={load}
      view={view}
      onViewChange={vi.fn()}
      actions={actions()}
      onSaved={vi.fn()}
      onDeleted={vi.fn()}
    />
  );
  return renderToStaticMarkup(panel);
}

function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

function inputs(html: string, name: string): string[] {
  return (html.match(/<input[^>]*>/g) ?? []).filter((tag) => tag.includes(`name="${name}"`));
}

function valueOf(tag = ""): string {
  return tag.match(/ value="([^"]*)"/)?.[1] ?? "";
}

function buttons(html: string): string[] {
  return (html.match(/<button[^>]*>.*?<\/button>/g) ?? []).map(textOf);
}

describe("the window of Tu IA", () => {
  it("says that it is loading, and nothing else", () => {
    const html = render({ state: "loading" });

    expect(html).toMatch(/role="status"[^>]*>Cargando tu IA…</);
    expect(html).not.toContain("<form");
  });

  it("offers to try again when what is connected could not be read", () => {
    const html = render({ state: "unavailable" });

    expect(textOf(html)).toContain("No pudimos ver qué IA tenés conectada.");
    expect(buttons(html)).toEqual(["Reintentar"]);
  });

  it("guides who has no AI of their own to get a key, from the first screen", () => {
    const html = render({ state: "ready", ownAi: null });
    const text = textOf(html);

    expect(text).toContain("Sin conectar");
    expect(text).toContain("Todavía no conectaste una IA propia.");
    expect(html).toMatch(/<form[^>]*aria-label="Conectar una IA"/);
    expect(html).toMatch(/<h3[^>]*>Elegí una IA<\/h3>/);
    expect(text).toContain("Aprox. US$0,48 por mes (estimado)");
    // There is nothing to go back to.
    expect(buttons(html)).not.toContain("Cancelar");
  });

  it("shows the provider, the model, its monthly cost and only the end of the key", () => {
    const html = render({ state: "ready", ownAi: CONNECTED });
    const text = textOf(html);

    for (const shown of ["Anthropic", "Claude Haiku 5.5", "•••• abcd", "Termina en abcd", "Válida"]) {
      expect(text).toContain(shown);
    }
    expect(text).toContain("Aprox. US$0,48 por mes (estimado).");
    expect(text).toContain("usamos la tuya, también si tu plan incluye la IA de la app");
    expect(buttons(html)).toEqual(["Cambiar clave", "Cambiar modelo", "Eliminar clave"]);
    expect(inputs(html, "apiKey")).toEqual([]);
    expect(html).not.toContain("Rechazada");
  });

  it("says when the provider rejected the key, and how to fix it", () => {
    const text = textOf(render({ state: "ready", ownAi: { ...CONNECTED, status: "invalid" } }));

    expect(text).toContain("Rechazada");
    expect(text).toContain("Tu proveedor dejó de aceptar esta clave. Cambiala para volver a usar tu IA.");
    expect(text).not.toContain("Válida");
  });

  it("shows the server and the model of another provider as they were typed", () => {
    const text = textOf(render({ state: "ready", ownAi: COMPATIBLE }));

    expect(text).toContain("Otro (compatible con OpenAI)");
    expect(text).toContain("acme/llm-2");
    expect(text).toContain("https://api.example.com/v1");
    expect(text).not.toContain("por mes (estimado)");
  });

  it("asks for another key with what is connected, and keeps the stored one until it works", () => {
    const html = render({ state: "ready", ownAi: CONNECTED }, "key");
    const text = textOf(html);

    expect(html).toMatch(/<form[^>]*aria-label="Cambiar clave"/);
    expect(text).toContain("La clave que guardaste sigue en uso hasta que comprobemos la nueva.");
    expect(inputs(html, "provider").map(valueOf)).toEqual(["anthropic"]);
    expect(inputs(html, "model").map(valueOf)).toEqual(["claude-haiku-5-5"]);
    expect(inputs(html, "apiKey")).toHaveLength(1);
    expect(inputs(html, "apiKey")[0]).not.toContain("value=");
    expect(buttons(html)).toContain("Validar y guardar");
    expect(buttons(html)).toContain("Cancelar");
  });

  it("changes the model with the key that is stored", () => {
    const html = render({ state: "ready", ownAi: CONNECTED }, "model");

    expect(html).toMatch(/<form[^>]*aria-label="Cambiar modelo"/);
    expect(inputs(html, "provider").map(valueOf)).toEqual(["anthropic"]);
    expect(html).toMatch(/<option value="claude-haiku-5-5" selected="">/);
    expect(inputs(html, "apiKey")).toEqual([]);
    expect(buttons(html)).toEqual(["Comprobar y guardar", "Cancelar"]);
  });

  it("asks before deleting the key that the person sees", () => {
    const html = render({ state: "ready", ownAi: CONNECTED }, "delete");
    const text = textOf(html);

    expect(text).toContain("¿Eliminar tu clave?");
    expect(text).toContain("la que termina en abcd");
    expect(text).toContain("eliminala también allá");
    expect(inputs(html, "provider").map(valueOf)).toEqual(["anthropic"]);
    expect(inputs(html, "last4").map(valueOf)).toEqual(["abcd"]);
    expect(buttons(html)).toEqual(["Eliminar mi clave", "Cancelar"]);
  });

  it("shows what is connected again when there is nothing to edit", () => {
    for (const view of ["key", "model", "delete"] as const) {
      expect(buttons(render({ state: "ready", ownAi: null }, view))).not.toContain("Eliminar mi clave");
    }
  });
});
