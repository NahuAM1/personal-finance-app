import "server-only";
import type { NextResponse } from "next/server";
import { onboardingHandlers, onboardingStepsOf } from "@/lib/onboarding/onboarding-route";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { createSupabaseServerClient } from "@/lib/supabase-server";

// Whether the person completed the onboarding, and whether their plan comes with the app's AI.
// What it answers, and its tests, are in lib/onboarding/onboarding-route.ts: here are only the
// clients of each request.

/** Each person gets their own answer: never one built ahead or cached. */
export const dynamic = "force-dynamic";

const handlers = onboardingHandlers(() =>
  onboardingStepsOf({ person: createSupabaseServerClient(), server: createSupabaseAdminClient }),
);

export function GET(): Promise<NextResponse> {
  return handlers.GET();
}
