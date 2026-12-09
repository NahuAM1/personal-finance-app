import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";

// What the onboarding asks the server (app/api/onboarding), with the envelope of
// lib/ai/settings/own-ai-route.ts. Each answer is a result; whatever else comes back is a
// failure of the request.

const STATUS_ROUTE = "/api/onboarding";
const COMPLETE_ROUTE = "/api/onboarding/complete";

type Fetch = typeof fetch;

export interface OnboardingStatus {
  completed: boolean;
  /** The plan comes with the app's AI: a key of the person's own is optional. */
  aiIncluded: boolean;
}

/** Why the onboarding could not be read: not signed in, the server failed, or never answered. */
export interface OnboardingFailure {
  code: "unauthorized" | "unavailable" | "connection" | "unexpected";
}

/** An AI that works is still missing, said by the server for the person. */
export interface AiRequired {
  code: "ai_required";
  message: string;
}

/** Why it could not be completed. */
export type CompleteFailure = OnboardingFailure | AiRequired;

const statusReply = z.object({
  ok: z.literal(true),
  value: z.object({ completed: z.boolean(), aiIncluded: z.boolean() }),
});

const completedReply = z.object({ ok: z.literal(true), value: z.object({ completed: z.literal(true) }) });

const aiRequiredReply = z.object({
  ok: z.literal(false),
  error: z.object({ code: z.literal("ai_required"), message: z.string().min(1) }),
});

/** What a status that is not the expected one says. */
function failureOf(status: number): OnboardingFailure {
  if (status === 401) return { code: "unauthorized" };
  if (status >= 500) return { code: "unavailable" };
  return { code: "unexpected" };
}

/** The body of the answer, when it is JSON of this shape. */
async function parsed<T>(response: Response, schema: z.ZodType<T>): Promise<T | null> {
  try {
    const reply = schema.safeParse(await response.json());
    return reply.success ? reply.data : null;
  } catch {
    return null;
  }
}

export async function readOnboarding(
  network: Fetch = fetch,
  signal: AbortSignal | null = null,
): Promise<Result<OnboardingStatus, OnboardingFailure>> {
  let response: Response;
  try {
    response = await network(STATUS_ROUTE, { method: "GET", cache: "no-store", signal });
  } catch {
    return err({ code: "connection" });
  }
  if (response.status !== 200) return err(failureOf(response.status));
  const reply = await parsed(response, statusReply);
  return reply ? ok(reply.value) : err({ code: "unexpected" });
}

export async function completeOnboarding(network: Fetch = fetch): Promise<Result<"completed", CompleteFailure>> {
  let response: Response;
  try {
    response = await network(COMPLETE_ROUTE, { method: "POST", cache: "no-store" });
  } catch {
    return err({ code: "connection" });
  }
  if (response.status === 200) {
    return (await parsed(response, completedReply)) ? ok("completed") : err({ code: "unexpected" });
  }
  if (response.status === 409) {
    const refused = await parsed(response, aiRequiredReply);
    return refused ? err({ code: "ai_required", message: refused.error.message }) : err({ code: "unexpected" });
  }
  return err(failureOf(response.status));
}
