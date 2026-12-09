import "server-only";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { maskJson } from "@/lib/ai/secret-mask";
import { readText } from "@/lib/ai/settings/ai-form";
import {
  changeOwnModel,
  deleteOwnKey,
  ownAiDepsOf,
  readOwnAi,
  replyStatus,
  saveOwnKey,
} from "@/lib/ai/settings/own-ai";
import type { OwnAiDeps, OwnAiFailure, ProviderChecks } from "@/lib/ai/settings/own-ai";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Database } from "@/types/database";

// What /api/ai-key (app/api/ai-key/route.ts) does with the person's own AI: GET what is
// connected, PUT another key, PATCH another model, DELETE the key. Whose it is comes only from
// the session; each answer is the result as JSON (lib/ai/settings/ai-form.ts reads it), and
// never holds the key. Here, so that its tests give it the clients and the checks of a
// provider instead of replacing modules.

/** Its forms are a key, a model and an address: a few hundred bytes. */
const MAX_BODY_BYTES = 16 * 1024;

/** The clients of one request: the person's, with their session, and the server's. */
export interface RequestClients {
  person: SupabaseClient<Database>;
  /** Made only for someone who signed in. */
  server: () => SupabaseClient<Database>;
}

interface Visit {
  userId: string;
  deps: OwnAiDeps;
}

async function visitOf(
  { person, server }: RequestClients,
  checks: ProviderChecks,
): Promise<Visit | null> {
  const {
    data: { user },
  } = await person.auth.getUser();
  if (!user) return null;
  return { userId: user.id, deps: ownAiDepsOf({ person, server: server() }, checks) };
}

function unauthorized(): NextResponse {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

function tooLarge(): NextResponse {
  return NextResponse.json({ error: "Payload Too Large" }, { status: 413 });
}

/** The bytes of a body, as long as they fit. Null past them: the rest is never read. */
async function bytesWithin(body: ReadableStream<Uint8Array> | null, most: number): Promise<Uint8Array | null> {
  if (body === null) return new Uint8Array();
  const reader = body.getReader();
  const pieces: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) {
      await reader.cancel();
      return null;
    }
    pieces.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const piece of pieces) {
    bytes.set(piece, at);
    at += piece.byteLength;
  }
  return bytes;
}

/**
 * The form of a request, read only while it fits in MAX_BODY_BYTES, whatever its length says
 * or does not say. A body that is not a form is an empty one: what it lacks is said field by
 * field.
 */
async function formOf(request: NextRequest): Promise<Result<FormData, "too_large">> {
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return err("too_large");
  const bytes = await bytesWithin(request.body, MAX_BODY_BYTES);
  if (bytes === null) return err("too_large");
  const read = new Response(bytes, {
    headers: { "Content-Type": request.headers.get("content-type") ?? "" },
  });
  return ok(await read.formData().catch(() => new FormData()));
}

function replied<T>(result: Result<T, OwnAiFailure>, secret: string): NextResponse {
  // Nothing of what is answered holds the key, and this makes sure of it.
  const body = secret === "" ? JSON.stringify(result) : maskJson(JSON.stringify(result), secret);
  return new NextResponse(body, {
    status: replyStatus(result),
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export interface OwnAiHandlers {
  GET: () => Promise<NextResponse>;
  PUT: (request: NextRequest) => Promise<NextResponse>;
  PATCH: (request: NextRequest) => Promise<NextResponse>;
  DELETE: (request: NextRequest) => Promise<NextResponse>;
}

/** The handlers of /api/ai-key, with the clients of each request and the checks of a provider. */
export function ownAiHandlers(open: () => RequestClients, checks: ProviderChecks): OwnAiHandlers {
  const visit = (): Promise<Visit | null> => visitOf(open(), checks);

  return {
    async GET(): Promise<NextResponse> {
      const current = await visit();
      if (!current) return unauthorized();
      const read = await readOwnAi(current.deps);
      return NextResponse.json(read, {
        status: read.ok ? 200 : 500,
        headers: { "Cache-Control": "no-store" },
      });
    },

    async PUT(request: NextRequest): Promise<NextResponse> {
      const current = await visit();
      if (!current) return unauthorized();
      const form = await formOf(request);
      if (!form.ok) return tooLarge();
      const saved = await saveOwnKey(current.deps, current.userId, form.value);
      return replied(saved, readText(form.value, "apiKey").trim());
    },

    async PATCH(request: NextRequest): Promise<NextResponse> {
      const current = await visit();
      if (!current) return unauthorized();
      const form = await formOf(request);
      if (!form.ok) return tooLarge();
      return replied(await changeOwnModel(current.deps, current.userId, form.value), "");
    },

    async DELETE(request: NextRequest): Promise<NextResponse> {
      const current = await visit();
      if (!current) return unauthorized();
      const form = await formOf(request);
      if (!form.ok) return tooLarge();
      return replied(await deleteOwnKey(current.deps, current.userId, form.value), "");
    },
  };
}
