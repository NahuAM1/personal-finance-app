import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AI_SETTINGS_HREF, CONNECT_AI_LABEL, OPEN_AI_SETTINGS_EVENT } from "@/lib/ai/settings/connect-ai";
import { openAiSettings, toastAiNotice, toastAiProblem } from "./ai-toasts";
import type { AiSettingsPlace } from "./ai-toasts";

// No global window: with isolate:false a stubbed one would reach the next test file.
function placeAt(pathname: string): AiSettingsPlace {
  return { location: { pathname, assign: vi.fn() }, dispatchEvent: vi.fn(() => true) };
}

const CONNECT_AI = { label: CONNECT_AI_LABEL, onClick: expect.any(Function) };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the toasts of the features of the AI", () => {
  it.each([
    "no_key",
    "rejected_key",
    "unreadable_key",
    "model_without_photos",
    "not_allowed",
    "daily_limit",
    "month_limit",
    "model_unavailable",
    "no_tool_support",
    "invalid_base_url",
  ])(
    "offer Conectar tu IA for %s",
    (code) => {
      const error = vi.spyOn(toast, "error").mockReturnValue(1);

      toastAiProblem("Error", "Conectá tu IA en Configuración.", code);

      expect(error).toHaveBeenCalledExactlyOnceWith("Error", {
        description: "Conectá tu IA en Configuración.",
        action: CONNECT_AI,
        duration: 10_000,
      });
    },
  );

  it.each([null, "unavailable", "no_credit", "timed_out"])(
    "do not offer it for %s",
    (code) => {
      const error = vi.spyOn(toast, "error").mockReturnValue(1);

      toastAiProblem("Error", "No se pudo escanear el ticket", code);

      expect(error).toHaveBeenCalledExactlyOnceWith("Error", { description: "No se pudo escanear el ticket" });
    },
  );

  it("offer it with every notice", () => {
    const info = vi.spyOn(toast, "info").mockReturnValue(1);

    toastAiNotice("Tu IA no respondió: usamos la de la app.");

    expect(info).toHaveBeenCalledExactlyOnceWith("Aviso", {
      description: "Tu IA no respondió: usamos la de la app.",
      action: CONNECT_AI,
      duration: 10_000,
    });
  });
});

describe("Conectar tu IA", () => {
  it("opens Tu IA at once on the home page", () => {
    const place = placeAt("/");

    openAiSettings(place);

    expect(place.dispatchEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: OPEN_AI_SETTINGS_EVENT }));
    expect(place.location.assign).not.toHaveBeenCalled();
  });

  it("goes to the home page with Tu IA open from any other page", () => {
    const place = placeAt("/smartpocket");

    openAiSettings(place);

    expect(place.location.assign).toHaveBeenCalledExactlyOnceWith(AI_SETTINGS_HREF);
    expect(place.dispatchEvent).not.toHaveBeenCalled();
  });
});
