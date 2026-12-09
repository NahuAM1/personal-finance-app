import "server-only";
import type { NextRequest } from "next/server";
import { agentRouteDeps } from "@/lib/agent/chat/agent-deps";
import { agentHandlers } from "@/lib/agent/chat/agent-route";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { createSupabaseServerClient } from "@/lib/supabase-server";

// The agent: POST says something and streams the answer, GET gives the stored conversation.
// What each method does, and its tests, are in lib/agent/chat/agent-route.ts: here are only
// the clients of each request and the real turn.

/** A turn gives up before: TURN_BUDGET_MS of lib/agent/turn/chat-turn.ts. */
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const handlers = agentHandlers(
  () => ({ person: createSupabaseServerClient(), server: createSupabaseAdminClient }),
  agentRouteDeps(),
);

export function GET(): Promise<Response> {
  return handlers.GET();
}

export function POST(request: NextRequest): Promise<Response> {
  return handlers.POST(request);
}
