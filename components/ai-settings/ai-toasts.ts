"use client";

import { toast } from "sonner";
import {
  AI_SETTINGS_HREF,
  CONNECT_AI_LABEL,
  OPEN_AI_SETTINGS_EVENT,
  offersToConnectAi,
} from "@/lib/ai/settings/connect-ai";

// The toasts of the features of the AI that send the person to "Tu IA": the refusals that their
// own AI would get past (lib/ai/features/replies.ts) and the notices that it failed
// (lib/ai/features/notices.ts), with an action that opens it.

/** Long enough to reach the action. */
const WITH_ACTION_MS = 10_000;

/** What opening "Tu IA" needs of the window. */
export interface AiSettingsPlace {
  location: Pick<Location, "pathname" | "assign">;
  dispatchEvent: (event: Event) => boolean;
}

/** Opens "Tu IA" in Configuración: on the home page at once, from any other page through it. */
export function openAiSettings(place: AiSettingsPlace): void {
  if (place.location.pathname === "/") place.dispatchEvent(new Event(OPEN_AI_SETTINGS_EVENT));
  else place.location.assign(AI_SETTINGS_HREF);
}

const CONNECT_AI = { label: CONNECT_AI_LABEL, onClick: (): void => openAiSettings(window) };

/** What a route of the AI answered when it could not do it, with its code. */
export class AiRouteError extends Error {
  readonly code: string | null;

  constructor(message: string, code: string | null) {
    super(message);
    this.name = "AiRouteError";
    this.code = code;
  }
}

/** A failure, with the action when their own AI would get past it. */
export function toastAiProblem(title: string, description: string, code: string | null): void {
  if (!offersToConnectAi(code)) {
    toast.error(title, { description });
    return;
  }
  toast.error(title, { description, action: CONNECT_AI, duration: WITH_ACTION_MS });
}

/** Why their own AI did not answer, which always says where to fix it. */
export function toastAiNotice(notice: string): void {
  toast.info("Aviso", { description: notice, action: CONNECT_AI, duration: WITH_ACTION_MS });
}
