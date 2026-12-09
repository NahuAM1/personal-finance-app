import type { z } from "zod";
import { OWN_AI_REPLIES } from "@/lib/ai/settings/ai-form";
import type {
  AiError,
  DeleteError,
  ModelError,
  OwnAi,
  RequestFailure,
  SavedModel,
} from "@/lib/ai/settings/ai-form";
import { err } from "@/lib/result";
import type { Result } from "@/lib/result";

// What the settings of the AI ask /api/ai-key (app/api/ai-key/route.ts). Each answer is a
// result; whatever else comes back is a failure of the request.

const ROUTE = "/api/ai-key";

type Fetch = typeof fetch;

async function send<T, E>(
  method: "GET" | "PUT" | "PATCH" | "DELETE",
  body: FormData | null,
  schema: z.ZodType<Result<T, E | RequestFailure>>,
  network: Fetch,
): Promise<Result<T, E | RequestFailure>> {
  let response: Response;
  try {
    response = await network(ROUTE, { method, cache: "no-store", body });
  } catch {
    return err({ code: "connection" });
  }
  try {
    const reply = schema.safeParse(await response.json());
    return reply.success ? reply.data : err({ code: "unexpected" });
  } catch {
    return err({ code: "unexpected" });
  }
}

export function readOwnAi(network: Fetch = fetch): Promise<Result<OwnAi | null, RequestFailure>> {
  return send<OwnAi | null, RequestFailure>("GET", null, OWN_AI_REPLIES.GET, network);
}

export function saveKey(formData: FormData, network: Fetch = fetch): Promise<Result<SavedModel, AiError>> {
  return send<SavedModel, AiError>("PUT", formData, OWN_AI_REPLIES.PUT, network);
}

export function changeModel(
  formData: FormData,
  network: Fetch = fetch,
): Promise<Result<SavedModel, ModelError>> {
  return send<SavedModel, ModelError>("PATCH", formData, OWN_AI_REPLIES.PATCH, network);
}

export function deleteKey(
  formData: FormData,
  network: Fetch = fetch,
): Promise<Result<"deleted", DeleteError>> {
  return send<"deleted", DeleteError>("DELETE", formData, OWN_AI_REPLIES.DELETE, network);
}
