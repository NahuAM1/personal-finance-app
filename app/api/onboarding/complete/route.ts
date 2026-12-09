import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import { onboardingHandlers, onboardingStepsOf } from "@/lib/onboarding/onboarding-route";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { createSupabaseServerClient } from "@/lib/supabase-server";

// Completes the onboarding of the person who signed in, once its rule holds. What it answers,
// and its tests, are in lib/onboarding/onboarding-route.ts: here are only the clients of each
// request. The server's client writes the date, keyed by getUser(): the person has no grant on
// the column.

const handlers = onboardingHandlers(() =>
  onboardingStepsOf({ person: createSupabaseServerClient(), server: createSupabaseAdminClient }),
);

export function POST(request: NextRequest): Promise<NextResponse> {
  return handlers.complete(request);
}
