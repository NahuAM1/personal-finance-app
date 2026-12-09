import "server-only";
import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database";

// Ported from AUREN's src/modules/auth/attempt-limits.ts: how many times a person tried
// something lately, counted by `public.take_attempt` (supabase/migrations/*_attempt_limits.sql).
// Every request leaves from the same servers, so what a provider limits by address would be
// shared by everyone. The key checks, the messages to the agent and its searches of the web
// are limited.

interface Limit {
  attempts: number;
  seconds: number;
}

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;

/** Per person. */
const LIMITS = {
  /** Each one is a call to a provider, paid by the person whose key it is, or by nobody. */
  key_check: { attempts: 10, seconds: 10 * MINUTE },
  /** As AUREN's: it may be their own money, but the servers are everybody's. */
  chat_turn: { attempts: 30, seconds: 5 * MINUTE },
  /** Each one may be a search paid with the app's key (TAVILY_API_KEY), whoever pays the AI. */
  web_search: { attempts: 20, seconds: DAY },
} as const satisfies { readonly [action: string]: Limit };

export type LimitedAction = keyof typeof LIMITS;

/** How long the limiter may take: past it, the attempt goes on. */
export const LIMITER_BUDGET_MS = 2_500;

/** The database never sees who it is: a keyed hash of the action and the person. */
function attemptKey(action: LimitedAction, subject: string, secret: string): string {
  return createHmac("sha256", `attempts:${secret}`)
    .update(`${action}:${subject.trim().toLowerCase()}`)
    .digest("hex");
}

interface LimiterAnswer {
  data: boolean | null;
  error: { code: string } | null;
}

async function askLimiter(
  server: SupabaseClient<Database>,
  action: LimitedAction,
  key: string,
  signal: AbortSignal,
): Promise<LimiterAnswer> {
  const { attempts, seconds } = LIMITS[action];
  return server
    .rpc("take_attempt", { attempt_key: key, max_attempts: attempts, window_seconds: seconds })
    .abortSignal(signal);
}

/**
 * Counts an attempt, as the server, and says whether it is within the limit. When the limiter
 * does not answer, for whatever reason, the attempt goes on: what it protects keeps limits of
 * its own.
 */
export async function withinLimit(
  server: SupabaseClient<Database>,
  action: LimitedAction,
  subject: string | null,
): Promise<boolean> {
  if (subject === null) return true;

  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (secret === "") {
    console.error("Limits: there is no secret to count with", { action });
    return true;
  }

  const timer = new AbortController();
  const tooLate = new Promise<LimiterAnswer>((resolve) => {
    const id = setTimeout(
      () => resolve({ data: null, error: { code: "timeout" } }),
      LIMITER_BUDGET_MS,
    );
    timer.signal.addEventListener("abort", () => clearTimeout(id));
  });

  let code = "";
  try {
    const answer = await Promise.race([
      askLimiter(server, action, attemptKey(action, subject, secret), timer.signal),
      tooLate,
    ]);
    const allowed = z.boolean().safeParse(answer.data);
    if (allowed.success) return allowed.data;
    code = answer.error?.code ?? "";
  } catch (error) {
    code = error instanceof Error ? error.name : "";
  } finally {
    timer.abort();
  }
  // Nothing else of the error: its message may hold what was sent.
  console.error("Limits: the limiter did not answer", { action, code });
  return true;
}
