import "server-only";
import type { NextRequest } from "next/server";
import { undoAnswer } from "@/lib/agent/chat/agent-deps";
import { undoHandlers } from "@/lib/agent/chat/undo-route";
import { createSupabaseServerClient } from "@/lib/supabase-server";

// "Deshacer" of one answer of the agent. What it does, and its tests, are in
// lib/agent/chat/undo-route.ts: here is only the client of the person.

export const dynamic = "force-dynamic";

const handlers = undoHandlers(() => ({ person: createSupabaseServerClient() }), undoAnswer);

export function POST(request: NextRequest): Promise<Response> {
  return handlers.POST(request);
}
