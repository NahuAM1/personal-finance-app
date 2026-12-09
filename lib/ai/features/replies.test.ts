import { describe, expect, it } from "vitest";
import type { FeatureFailure } from "./feature-ai";
import { offersToConnectAi } from "../settings/connect-ai";
import { dictationProblemReply, photoProblemReply, replyTo } from "./replies";

const CODES: FeatureFailure["code"][] = [
  "no_key",
  "rejected_key",
  "unreadable_key",
  "model_without_photos",
  "not_allowed",
  "daily_limit",
  "month_limit",
  "unavailable",
  "no_credit",
  "model_unavailable",
  "no_tool_support",
  "invalid_base_url",
  "timed_out",
  "invalid_output",
];

/** The refusals that their own AI, connected or fixed, would get past. */
const CONNECT_THEIR_OWN: FeatureFailure["code"][] = [
  "no_key",
  "rejected_key",
  "unreadable_key",
  "model_without_photos",
  "not_allowed",
  "daily_limit",
  "month_limit",
];

describe("what the person is told", () => {
  it.each(CODES)("of %s is a sentence in Spanish with an HTTP error, never the code", (code) => {
    for (const called of [true, false]) {
      const { status, error } = replyTo({ code, called }, "No pudimos leer el ticket.");
      expect(status).toBeGreaterThanOrEqual(400);
      expect(error).toMatch(/^[A-ZÁÉÍÓÚÑ¿].*\.$/);
      expect(error).not.toContain(code);
    }
  });

  it.each(CODES)("of %s carries its code too, for the client to act on", (code) => {
    expect(replyTo({ code, called: false }, "No pudimos leer el ticket.").code).toBe(code);
  });

  it.each(CONNECT_THEIR_OWN)("of %s is that they can connect their own AI in Configuración", (code) => {
    expect(replyTo({ code, called: false }, "").error).toMatch(/conect.* en Configuración/i);
  });

  it.each(CODES)("of %s comes with the action Conectar tu IA only when it sends them to Configuración", (code) => {
    const reply = replyTo({ code, called: false }, "");
    expect(offersToConnectAi(reply.code ?? null)).toBe(reply.error.includes("en Configuración"));
  });

  it("of an answer that is not what was asked is what the feature says", () => {
    expect(replyTo({ code: "invalid_output", called: true }, "No pudimos leer el ticket.")).toEqual({
      status: 502,
      error: "No pudimos leer el ticket.",
      code: "invalid_output",
    });
  });

  it("without an AI of their own nor of their plan, is how to get one", () => {
    expect(replyTo({ code: "no_key", called: false }, "")).toEqual({
      status: 403,
      error: "Para usar esta función, conectá tu propia IA en Configuración o pasate a Premium.",
      code: "no_key",
    });
  });

  it("of a model that reads no photos, is to connect one that does", () => {
    expect(replyTo({ code: "model_without_photos", called: false }, "")).toEqual({
      status: 422,
      error: "El modelo de IA que conectaste no lee fotos. Conectá uno que las lea en Configuración.",
      code: "model_without_photos",
    });
  });

  it("of the daily cap of the app's AI, is when it comes back", () => {
    expect(replyTo({ code: "daily_limit", called: false }, "")).toEqual({
      status: 429,
      error: "Llegaste al límite diario de la IA de la app. Probá de nuevo mañana o conectá tu propia IA en Configuración.",
      code: "daily_limit",
    });
  });

  it("of what is unavailable, is what the app already said", () => {
    expect(replyTo({ code: "unavailable", called: true }, "")).toEqual({
      status: 503,
      error: "El servicio de IA no está disponible en este momento. Probá de nuevo en unos minutos.",
      code: "unavailable",
    });
  });

  it("of a photo of a type that the providers do not read, is which ones they do", () => {
    expect(photoProblemReply({ code: "unsupported_photo" })).toEqual({
      status: 415,
      error: "La foto tiene que ser JPG, PNG o WebP. Probá sacarla de nuevo con la cámara.",
    });
  });

  it.each(["no_photo", "photo_too_large", "unsupported_photo"] as const)("of a photo that is %s", (code) => {
    const { status, error } = photoProblemReply({ code });
    expect([status >= 400, error.length > 0, error.includes(code)]).toEqual([true, true, false]);
  });

  it.each(["empty", "too_long"] as const)("of what was said that is %s", (code) => {
    const { status, error } = dictationProblemReply({ code });
    expect([status >= 400, error.length > 0, error.includes(code)]).toEqual([true, true, false]);
  });
});
