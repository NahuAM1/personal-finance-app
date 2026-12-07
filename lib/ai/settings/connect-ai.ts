import { z } from "zod";
import type { FeatureFailure } from "@/lib/ai/features/feature-ai";

// How a refusal of the AI leads to where the person connects their own: the row "Tu IA" of
// Configuración, in the Más screen of the home page. The browser imports it.

/** The text of the action, next to the messages that say "en Configuración". */
export const CONNECT_AI_LABEL = "Conectar tu IA";

/** Opens Más with the settings of the AI, from any page. */
export const AI_SETTINGS_HREF = "/?settings=ai";

/** Opens them on the home page, which is already there. */
export const OPEN_AI_SETTINGS_EVENT = "app:open-ai-settings";

/**
 * The refusals that send the person to Configuración (lib/ai/features/replies.ts): their own AI,
 * connected or fixed, with another model or server, gets past them.
 */
const CONNECT_AI_CODES = new Set<string>([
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
] satisfies FeatureFailure["code"][]);

/** Whether the refusal with this code comes with the action. */
export function offersToConnectAi(code: string | null): boolean {
  return code !== null && CONNECT_AI_CODES.has(code);
}

/** Whether an address asks for the settings of the AI. */
export function asksForAiSettings(search: string): boolean {
  return new URLSearchParams(search).get("settings") === "ai";
}

/** What a route of a feature said when it could not do it. Null: it said nothing usable. */
export interface RouteProblem {
  message: string | null;
  code: string | null;
}

/** A text with something in it, or nothing: whatever else is there is not a problem's. */
const someText = z
  .string()
  .refine((text) => text.trim() !== "")
  .nullable()
  .catch(null);

const problemSchema = z.object({ error: someText.default(null), code: someText.default(null) });

/** Reads `{ error, code }`, which the routes of the features answer (lib/ai/features/replies.ts). */
export async function routeProblemOf(response: Response): Promise<RouteProblem> {
  try {
    const body = problemSchema.safeParse(await response.json());
    if (!body.success) return { message: null, code: null };
    return { message: body.data.error, code: body.data.code };
  } catch {
    // Not JSON: a timeout of the platform, for one.
    return { message: null, code: null };
  }
}
