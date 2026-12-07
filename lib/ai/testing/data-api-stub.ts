import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { vi } from "vitest";
import { z } from "zod";
import type { Database } from "@/types/database";
import type { JsonValue } from "../chat-message";

// For the tests: the Data API of Supabase under a real client, as the DatabaseStub of
// app-ai-use.test.ts. Nothing reaches a network.

const DATA_API_URL = "http://supabase.test";
const SERVER_KEY = "sb_secret_of_the_tests";

export interface DataApiCall {
  method: string;
  /** Path and decoded query. */
  path: string;
  body: JsonValue;
}

export interface DataApiReply {
  status: number;
  body: JsonValue;
}

export class DataApiStub {
  readonly calls: DataApiCall[] = [];
  private readonly replies = new Map<string, DataApiReply>();

  /** What `GET /rest/v1/user_ai_credentials` and the like answer from now on. */
  reply(request: string, status: number, body: JsonValue = null): void {
    this.replies.set(request, { status, body });
  }

  /** Stands in for `fetch` until `vi.unstubAllGlobals`. */
  install(): void {
    vi.stubGlobal("fetch", (input: string | URL, init: RequestInit = {}): Promise<Response> =>
      this.fetch(input, init),
    );
  }

  /** The calls of one request, such as `POST /rest/v1/ai_usage`. */
  to(request: string): DataApiCall[] {
    const [method = "", path = ""] = request.split(" ");
    return this.calls.filter(
      (call) => call.method === method && (call.path === path || call.path.startsWith(`${path}?`)),
    );
  }

  /** What was sent with each call of one request. */
  bodiesOf(request: string): JsonValue[] {
    return this.to(request).map(({ body }) => body);
  }

  private async fetch(input: string | URL, init: RequestInit): Promise<Response> {
    const url = new URL(input);
    const method = init.method ?? "GET";
    this.calls.push({
      method,
      path: decodeURIComponent(`${url.pathname}${url.search}`),
      body: typeof init.body === "string" ? z.json().parse(JSON.parse(init.body)) : null,
    });
    const reply = this.replies.get(`${method} ${url.pathname}`);
    if (!reply) throw new TypeError(`Unexpected request: ${method} ${url.pathname}`);
    const { status, body } = reply;
    return new Response(status === 201 || status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }
}

/** The client of the server, with only the network under it fake. */
export function stubServerClient(): SupabaseClient<Database> {
  const auth = { persistSession: false, autoRefreshToken: false };
  return createClient<Database>(DATA_API_URL, SERVER_KEY, { auth });
}
