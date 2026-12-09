import "server-only";
import type { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";

// Ported from AUREN's src/modules/chat/json-request.ts: the body of a request to the agent,
// read only while it fits, and only when it is what is expected.

/** The longest message with every character escaped, and room for the rest. */
export const MAX_BODY_BYTES = 32 * 1024;

export interface BodyRefusal {
  code: "unsupported_media_type" | "too_large" | "invalid_request";
}

/** A page of another site cannot send JSON without asking first. */
function isJson({ headers }: Request): boolean {
  return /^application\/json\s*(;|$)/i.test(headers.get("content-type") ?? "");
}

/** Null: it is too large, whatever its length says or does not say. */
async function readBody({ headers, body }: Request, maxBytes: number): Promise<string | null> {
  if (Number(headers.get("content-length") ?? 0) > maxBytes) return null;
  if (!body) return "";

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** What a request sends, when it is what the schema expects and fits in `maxBytes`. */
export async function readJson<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
  maxBytes = MAX_BODY_BYTES,
): Promise<Result<z.output<Schema>, BodyRefusal>> {
  if (!isJson(request)) return err({ code: "unsupported_media_type" });

  try {
    const body = await readBody(request, maxBytes);
    if (body === null) return err({ code: "too_large" });
    const parsed = schema.safeParse(JSON.parse(body));
    return parsed.success ? ok(parsed.data) : err({ code: "invalid_request" });
  } catch {
    return err({ code: "invalid_request" });
  }
}
