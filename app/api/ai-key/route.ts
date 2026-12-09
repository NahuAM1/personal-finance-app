import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import { ownAiHandlers } from "@/lib/ai/settings/own-ai-route";
import { PROVIDER_CHECKS } from "@/lib/ai/settings/own-ai";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { createSupabaseServerClient } from "@/lib/supabase-server";

// The person's own AI (bring your own key). What each method does, and its tests, are in
// lib/ai/settings/own-ai-route.ts: here are only the clients of each request.

/** A key is checked with its provider, which may take up to 20 seconds. */
export const maxDuration = 60;

const handlers = ownAiHandlers(
  () => ({ person: createSupabaseServerClient(), server: createSupabaseAdminClient }),
  PROVIDER_CHECKS,
);

export function GET(): Promise<NextResponse> {
  return handlers.GET();
}

export function PUT(request: NextRequest): Promise<NextResponse> {
  return handlers.PUT(request);
}

export function PATCH(request: NextRequest): Promise<NextResponse> {
  return handlers.PATCH(request);
}

export function DELETE(request: NextRequest): Promise<NextResponse> {
  return handlers.DELETE(request);
}
