import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { planIncludesAppAi, roleFromAppMetadata } from "@/lib/ai/app-ai";
import { readOwnAi } from "@/lib/ai/settings/own-ai";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Database } from "@/types/database";
import { completeOnboarding, readOwnCompletion } from "./onboarding-store";
import type { OnboardingStoreFailure } from "./onboarding-store";

// What /api/onboarding (app/api/onboarding/route.ts) and /api/onboarding/complete
// (app/api/onboarding/complete/route.ts) do: say whether the person completed the onboarding
// (S4), and complete it once the rule holds: a plan without the app's AI needs an own AI whose
// key works; premium and admin do not. Whose it is comes only from getUser(), and the answers
// use the envelope of /api/ai-key (lib/ai/settings/own-ai-route.ts). Here, so that its tests
// give it the steps that reach the database instead of replacing modules.

/** The only body that completing it takes is `{}`, or none: a few bytes. */
const MAX_BODY_BYTES = 1024;

/** The status of the person's own AI: whether its provider accepted the key. */
export type OwnKeyStatus = "valid" | "invalid";

/** What the handlers ask the database, for the person of one request. */
export interface OnboardingSteps {
  /** Who signed in, as the Auth server says (getUser()). Null: nobody. */
  user: () => Promise<User | null>;
  /** When the person completed it, read as them. Null: not yet. */
  completedAt: () => Promise<Result<string | null, OnboardingStoreFailure>>;
  /** The status of the person's own AI, read as them. Null: they have none. */
  ownKeyStatus: () => Promise<Result<OwnKeyStatus | null, OnboardingStoreFailure>>;
  /** Marks it completed at `at` for `userId`, as the server. A date already there stays. */
  complete: (userId: string, at: string) => Promise<Result<"completed", OnboardingStoreFailure>>;
}

/** The clients of one request: the person's, with their session, and the server's. */
export interface OnboardingClients {
  person: SupabaseClient<Database>;
  /** Made only for someone who signed in and may complete it. */
  server: () => SupabaseClient<Database>;
}

/** The steps over the clients of a request. */
export function onboardingStepsOf({ person, server }: OnboardingClients): OnboardingSteps {
  return {
    user: async (): Promise<User | null> => {
      const {
        data: { user },
      } = await person.auth.getUser();
      return user;
    },
    completedAt: () => readOwnCompletion(person),
    ownKeyStatus: async (): Promise<Result<OwnKeyStatus | null, OnboardingStoreFailure>> => {
      const read = await readOwnAi({ person });
      if (!read.ok) return err({ code: "unexpected" });
      return ok(read.value?.status ?? null);
    },
    complete: (userId, at) => completeOnboarding(server(), userId, at),
  };
}

/** What the onboarding answers when it cannot do what was asked. */
export interface OnboardingFailure {
  code: "invalid_input" | "ai_required" | "unexpected";
  /** For the person, in the app's Spanish. */
  message: string;
}

const FAILURES: { readonly [code in OnboardingFailure["code"]]: { status: number; message: string } } = {
  invalid_input: { status: 400, message: "No pudimos entender el pedido. Recargá la página y probá de nuevo." },
  ai_required: {
    status: 409,
    message: "Para terminar, conectá tu propia IA: tu plan no incluye la IA de la app.",
  },
  unexpected: { status: 500, message: "No pudimos guardar tu configuración. Probá de nuevo en unos minutos." },
};

export interface OnboardingStatus {
  completed: boolean;
  /** Whether the plan comes with the app's AI, so connecting an own AI is optional. */
  aiIncluded: boolean;
}

export interface OnboardingHandlers {
  /** GET /api/onboarding. */
  GET: () => Promise<NextResponse>;
  /** POST /api/onboarding/complete. */
  complete: (request: NextRequest) => Promise<NextResponse>;
}

const NO_STORE = { "Cache-Control": "no-store" };

function unauthorized(): NextResponse {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
}

function succeeded<T>(value: T): NextResponse {
  return NextResponse.json(ok(value), { status: 200, headers: NO_STORE });
}

function failed(code: OnboardingFailure["code"]): NextResponse {
  const { status, message } = FAILURES[code];
  const failure: OnboardingFailure = { code, message };
  return NextResponse.json(err(failure), { status, headers: NO_STORE });
}

/** The text of a body, as long as it fits. Null past it: the rest is never read. */
async function textWithin(request: NextRequest, most: number): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > most) return null;
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

const emptyBodySchema = z.strictObject({});

/** Completing it takes no body, or `{}`: nothing the person sends decides whose it is or when. */
async function isEmptyBody(request: NextRequest): Promise<boolean> {
  const text = await textWithin(request, MAX_BODY_BYTES);
  if (text === null) return false;
  if (text.trim() === "") return true;
  try {
    return emptyBodySchema.safeParse(JSON.parse(text)).success;
  } catch {
    return false;
  }
}

/** The handlers of the onboarding, with the steps of each request and the clock. */
export function onboardingHandlers(
  open: () => OnboardingSteps,
  now: () => Date = () => new Date(),
): OnboardingHandlers {
  return {
    async GET(): Promise<NextResponse> {
      const steps = open();
      const user = await steps.user();
      if (!user) return unauthorized();
      const completedAt = await steps.completedAt();
      if (!completedAt.ok) return failed("unexpected");
      const status: OnboardingStatus = {
        completed: completedAt.value !== null,
        aiIncluded: planIncludesAppAi(roleFromAppMetadata(user.app_metadata)),
      };
      return succeeded(status);
    },

    async complete(request: NextRequest): Promise<NextResponse> {
      const steps = open();
      const user = await steps.user();
      if (!user) return unauthorized();
      if (!(await isEmptyBody(request))) return failed("invalid_input");

      const completedAt = await steps.completedAt();
      if (!completedAt.ok) return failed("unexpected");
      // Once completed it stays so, with its first date: the key is not asked for again (L60).
      if (completedAt.value !== null) return succeeded({ completed: true });

      if (!planIncludesAppAi(roleFromAppMetadata(user.app_metadata))) {
        const key = await steps.ownKeyStatus();
        if (!key.ok) return failed("unexpected");
        if (key.value !== "valid") return failed("ai_required");
      }

      const completed = await steps.complete(user.id, now().toISOString());
      if (!completed.ok) return failed("unexpected");
      return succeeded({ completed: true });
    },
  };
}
