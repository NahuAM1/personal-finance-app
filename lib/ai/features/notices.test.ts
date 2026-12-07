import { describe, expect, it } from "vitest";
import type { PhotoAiFailure } from "../person-ai";
import type { FeatureFailure } from "./feature-ai";
import { fallbackNotice, standInNotice } from "./notices";

describe("the notice that the app's AI answered for their own", () => {
  it.each<[PhotoAiFailure["code"], string]>([
    [
      "rejected_key",
      "No pudimos usar tu IA porque tu proveedor rechazó la clave que conectaste, así que respondió la IA de la app. Revisala en Configuración.",
    ],
    [
      "unreadable_key",
      "No pudimos usar tu IA porque no pudimos leer la clave que conectaste, así que respondió la IA de la app. Conectala de nuevo en Configuración.",
    ],
    [
      "model_without_photos",
      "No pudimos usar tu IA porque el modelo que conectaste no lee fotos, así que respondió la IA de la app. Podés elegir uno que las lea en Configuración.",
    ],
  ])("says why, when it is %s", (code, notice) => {
    expect(standInNotice({ code })).toBe(notice);
  });

  it.each<[string, PhotoAiFailure | null]>([
    ["they have none", null],
    ["they have none stored", { code: "no_key" }],
    ["nobody knows whether they have one", { code: "unavailable" }],
  ])("is none when %s", (_, failure) => {
    expect(standInNotice(failure)).toBeNull();
  });
});

describe("the notice that the app wrote what their own AI could not", () => {
  it.each<[FeatureFailure["code"], string]>([
    ["rejected_key", "tu proveedor rechazó la clave que conectaste"],
    ["no_credit", "tu cuenta del proveedor no tiene crédito"],
    ["model_unavailable", "tu clave no puede usar el modelo que elegiste"],
    ["no_tool_support", "el modelo que elegiste no puede hacer esta tarea"],
    ["invalid_base_url", "la dirección del servidor que conectaste no es válida"],
  ])("says why, when it is %s, and where to fix it", (code, why) => {
    const notice = fallbackNotice({ code, called: true });

    expect(notice).toContain(`No pudimos usar tu IA porque ${why}, así que te mostramos las razones de la app.`);
    expect(notice).toMatch(/ en Configuración\.$/);
    expect(notice).not.toContain(code);
  });

  it.each<FeatureFailure["code"]>(["timed_out", "invalid_output", "unavailable"])(
    "is none when it is %s, which is no fault of their key",
    (code) => {
      expect(fallbackNotice({ code, called: true })).toBeNull();
    },
  );
});
