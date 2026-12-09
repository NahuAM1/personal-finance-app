import "server-only";
import type { UserAppMetadata } from "@supabase/supabase-js";
import { z } from "zod";
import { USER_ROLES } from "@/types/database";
import type { UserRole } from "@/types/database";
import type { LlmConnection } from "./llm-port";
import { AI_PROVIDERS, findModel, takesPhotos } from "./model-registry";

// Ported from AUREN's src/modules/ai/auren-ai.ts, with the parser of its variables
// (src/shared/db/env.ts) and of the role (src/modules/auth/roles.ts).
//
// The app's AI stays Gemini, as the rest of the app (assumption A2): its key is the
// GEMINI_API_KEY that the app already has, and only APP_AI_* are its own variables.

/** The provider whose key is GEMINI_API_KEY. */
const GEMINI_PROVIDER = "google";
/**
 * Gemini, of the registry, whose price is known. The app also calls gemini-3.5-flash
 * (public/enums.ts), which is not in the registry: what it costs could not be counted.
 */
export const DEFAULT_APP_AI_MODEL = "gemini-3.5-flash-lite";
const MICROS_PER_CENT = 10_000;

/** The AI that the app pays, and what it may spend. */
export interface AppAi {
  connection: LlmConnection;
  /** Uses per person and day: messages of the chat and the other features together (A4). */
  dailyMessages: number;
  /** Everybody together, in millionths of a dollar. */
  monthlyLimitMicros: number;
}

interface AppAiEnvSource {
  APP_AI_PROVIDER: string;
  APP_AI_MODEL: string;
  GEMINI_API_KEY: string;
  APP_AI_DAILY_MESSAGES: string;
  APP_AI_MONTHLY_USD: string;
}

interface AppAiEnv {
  provider: string;
  model: string;
  apiKey: string;
  dailyMessages: number;
  monthlyLimitMicros: number;
}

// Whether the app knows that model, and what it costs, is checked where it is used.
const appAiEnvSchema = z.object({
  APP_AI_PROVIDER: z.string().regex(/^[a-z_]{1,40}$/, { error: "must be the id of a provider" }),
  APP_AI_MODEL: z.string().regex(/^[\x21-\x7e]{1,200}$/, { error: "must be the id of a model" }),
  GEMINI_API_KEY: z.string().regex(/^[\x21-\x7e]{8,512}$/, {
    error: "must be the key of Gemini, without spaces",
  }),
  APP_AI_DAILY_MESSAGES: z
    .string()
    .regex(/^\d{1,4}$/, { error: "must be a number of messages" })
    .transform(Number)
    .pipe(z.int().min(1).max(1_000)),
  APP_AI_MONTHLY_USD: z
    .string()
    .regex(/^\d{1,5}(\.\d{1,2})?$/, { error: "must be dollars, such as 20 or 20.50" })
    .transform((dollars) => Math.round(Number(dollars) * 100) * MICROS_PER_CENT)
    .pipe(z.int().min(MICROS_PER_CENT).max(10_000 * 100 * MICROS_PER_CENT)),
});

/** Builds the error from variable names and rules only, never from values. */
function describeIssues(error: z.ZodError): string {
  const details = error.issues.map((issue) => `- ${issue.path.join(".")}: ${issue.message}`);
  return ["Invalid environment variables of the app's AI:", ...details].join("\n");
}

/**
 * Null when none of its own is set: the app has no AI of its own, whatever GEMINI_API_KEY
 * is for the rest of the app. Some without the rest are a mistake.
 */
function parseAppAiEnv(source: AppAiEnvSource): AppAiEnv | null {
  const { APP_AI_PROVIDER, APP_AI_MODEL, APP_AI_DAILY_MESSAGES, APP_AI_MONTHLY_USD } = source;
  const own = [APP_AI_PROVIDER, APP_AI_MODEL, APP_AI_DAILY_MESSAGES, APP_AI_MONTHLY_USD];
  if (own.every((value) => value === "")) return null;

  const result = appAiEnvSchema.safeParse({
    ...source,
    APP_AI_PROVIDER: APP_AI_PROVIDER || GEMINI_PROVIDER,
    APP_AI_MODEL: APP_AI_MODEL || DEFAULT_APP_AI_MODEL,
  });
  if (!result.success) throw new Error(describeIssues(result.error));

  const { data } = result;
  return {
    provider: data.APP_AI_PROVIDER,
    model: data.APP_AI_MODEL,
    apiKey: data.GEMINI_API_KEY,
    dailyMessages: data.APP_AI_DAILY_MESSAGES,
    monthlyLimitMicros: data.APP_AI_MONTHLY_USD,
  };
}

/** Only a model whose price is known: what the app spends could not be counted otherwise. */
function toAppAi({ provider, model, apiKey, dailyMessages, monthlyLimitMicros }: AppAiEnv): AppAi {
  const known = AI_PROVIDERS.find((id) => id === provider);
  if (!known || !findModel(known, model)) {
    throw new Error("APP_AI_PROVIDER and APP_AI_MODEL: must be a model of the registry");
  }
  if (known !== GEMINI_PROVIDER) {
    throw new Error("APP_AI_PROVIDER: must be google, whose key is GEMINI_API_KEY");
  }
  return {
    connection: { provider: known, model, apiKey, baseUrl: null },
    dailyMessages,
    monthlyLimitMicros,
  };
}

/**
 * Null without it, and everybody needs a key of their own. Also with variables that
 * make no sense: they do not stop whoever has one.
 */
export function readAppAi(): AppAi | null {
  try {
    const env = parseAppAiEnv({
      APP_AI_PROVIDER: process.env.APP_AI_PROVIDER ?? "",
      APP_AI_MODEL: process.env.APP_AI_MODEL ?? "",
      GEMINI_API_KEY: process.env.GEMINI_API_KEY ?? "",
      APP_AI_DAILY_MESSAGES: process.env.APP_AI_DAILY_MESSAGES ?? "",
      APP_AI_MONTHLY_USD: process.env.APP_AI_MONTHLY_USD ?? "",
    });
    return env ? toAppAi(env) : null;
  } catch (error) {
    // The message names variables and their rules, never their values.
    const reason = error instanceof Error ? error.message : "";
    console.error("AI of the app: not available", { reason });
    return null;
  }
}

const appMetadataSchema = z.object({
  role: z.enum([USER_ROLES.FREE, USER_ROLES.PREMIUM, USER_ROLES.ADMIN]),
});

/**
 * Reads the role from `app_metadata`, which only the server can write: the role by which the
 * AI routes choose whether the app's AI may answer (lib/agent/chat/agent-route.ts among them).
 * A missing or unknown one is free. Never pass `user_metadata` here: users can edit it.
 */
export function roleFromAppMetadata(appMetadata: UserAppMetadata | null): UserRole {
  const parsed = appMetadataSchema.safeParse(appMetadata);
  return parsed.success ? parsed.data.role : USER_ROLES.FREE;
}

/**
 * Whether a plan comes with the app's AI: premium, and admin, which passes every check.
 * The database asks it again, of the role of now, each time it is claimed.
 */
export function planIncludesAppAi(role: UserRole): boolean {
  return role === USER_ROLES.PREMIUM || role === USER_ROLES.ADMIN;
}

/** What a plan comes with, to show it. The browser gets this, and nothing else of it. */
export interface IncludedAi {
  /** Uses of the AI per day, of the chat and the other features. Null: without a limit. */
  dailyMessages: number | null;
}

/**
 * The app's AI, for a plan that comes with it here. Null: it does not. Whether somebody
 * may use it is for the database to say, each time.
 */
export function includedAi(role: UserRole): IncludedAi | null {
  if (!planIncludesAppAi(role)) return null;
  const app = readAppAi();
  return app && { dailyMessages: role === USER_ROLES.ADMIN ? null : app.dailyMessages };
}

/** Whether the app's AI takes photos, for a plan that comes with it. Null: it does not. */
export function appAiTakesPhotos(role: UserRole): boolean | null {
  if (!planIncludesAppAi(role)) return null;
  const app = readAppAi();
  return app && takesPhotos(app.connection.provider, app.connection.model);
}

/** Whether a plan comes with the app's AI here. */
export function includesAppAi(role: UserRole): boolean {
  return includedAi(role) !== null;
}
