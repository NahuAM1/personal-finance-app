import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import { checkBaseUrl } from "@/lib/ai/base-url-guard";
import type { BaseUrlRejection, CheckedBaseUrl } from "@/lib/ai/base-url-guard";
import { decryptApiKey, encryptApiKey } from "@/lib/ai/encryption";
import { recordUsage } from "@/lib/ai/features/usage-record";
import type { LlmConnection, LlmFailure } from "@/lib/ai/llm-port";
import { AI_PROVIDERS } from "@/lib/ai/model-registry";
import type { AiProvider } from "@/lib/ai/model-registry";
import type { KeyClients } from "@/lib/ai/stored-key";
import { estimateCostMicros } from "@/lib/ai/usage-cost";
import { validateKey } from "@/lib/ai/validate-key";
import type { RecordKeyCheck } from "@/lib/ai/validate-key";
import { withinLimit } from "@/lib/attempt-limits";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Database } from "@/types/database";
import {
  baseUrlError,
  keyCheckError,
  modelError,
  parseAiForm,
  readModel,
  readText,
  storedKeyError,
} from "./ai-form";
import type {
  AiError,
  AiForm,
  DeleteError,
  ModelError,
  OwnAi,
  RequestFailure,
  SavedModel,
} from "./ai-form";

// Ported from the key part of AUREN's src/modules/settings/actions.ts (changeKey, changeModel,
// returnToAurenAi), its store.ts and src/modules/onboarding/key-check.ts. Whose key it is comes
// only from the session: the routes pass its user. The key is never answered nor logged.

/** How long a request to the database may take. */
const STORAGE_BUDGET_MS = 8_000;
/** What the person sees of their key. */
const LAST_CHARACTERS = 4;

/** What saving, checking and deleting a key need. The checks are those of lib/ai. */
export interface OwnAiDeps extends KeyClients {
  checkBaseUrl: (value: string) => Promise<Result<CheckedBaseUrl, BaseUrlRejection>>;
  validateKey: (
    connection: LlmConnection,
    record: RecordKeyCheck,
  ) => Promise<Result<"valid", LlmFailure>>;
}

/** What leaves for a provider, or for the address of a server: stand-ins in the tests. */
export type ProviderChecks = Pick<OwnAiDeps, "checkBaseUrl" | "validateKey">;

/** The checks of lib/ai, with the real network. */
export const PROVIDER_CHECKS: ProviderChecks = {
  checkBaseUrl: (value) => checkBaseUrl(value),
  validateKey: (connection, record) => validateKey(connection, record),
};

export function ownAiDepsOf(clients: KeyClients, checks: ProviderChecks = PROVIDER_CHECKS): OwnAiDeps {
  return { ...clients, ...checks };
}

/** What the server needs to use the stored key. It must not leave this server. */
interface StoredKey {
  provider: AiProvider;
  baseUrl: string | null;
  ciphertext: string;
  status: "valid" | "invalid";
  validatedAt: string;
}

const KEY_STATUSES = ["valid", "invalid"] as const;

const ownAiRowSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  model: z.string(),
  base_url: z.string().nullable(),
  key_last4: z.string(),
  status: z.enum(KEY_STATUSES),
});

const storedKeyRowSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  base_url: z.string().nullable(),
  key_ciphertext: z.string(),
  status: z.enum(KEY_STATUSES),
  validated_at: z.string(),
});

function storageBudget(): AbortSignal {
  return AbortSignal.timeout(STORAGE_BUDGET_MS);
}

/** Logs what identifies the failure: the details of an error can hold the whole row. */
function failure(
  operation: string,
  error: Pick<PostgrestError, "code"> | null,
): Result<never, RequestFailure> {
  console.error("AI settings: the database did not do it", { operation, code: error?.code ?? null });
  return err({ code: "unexpected" });
}

/** Every check of a key of this person goes to their usage. */
function keyCheckRecorder(
  { server }: Pick<KeyClients, "server">,
  userId: string,
  { provider, model }: Pick<LlmConnection, "provider" | "model">,
): RecordKeyCheck {
  return async ({ usage, outcome }) => {
    // What it could not store, it logs.
    await recordUsage(server, userId, {
      provider,
      model,
      purpose: "key_check",
      ...usage,
      estimatedCostMicros: estimateCostMicros({ provider, model }, usage),
      outcome,
      paidBy: "person",
    });
  };
}

/**
 * Tries a key with its provider, within the limit of the person (lib/attempt-limits.ts). What it
 * returns can be stored: its address was checked.
 */
async function checkKey(
  deps: OwnAiDeps,
  userId: string,
  form: AiForm,
): Promise<Result<AiForm, AiError>> {
  // Before anything leaves: the address of a server is looked up too.
  if (!(await withinLimit(deps.server, "key_check", userId))) return err({ code: "rate_limited" });

  let { baseUrl } = form;
  if (baseUrl !== null) {
    const checked = await deps.checkBaseUrl(baseUrl);
    if (!checked.ok) return err(baseUrlError(checked.error.code));
    ({ baseUrl } = checked.value);
  }

  const checkedForm: AiForm = { ...form, baseUrl };
  const validated = await deps.validateKey(checkedForm, keyCheckRecorder(deps, userId, checkedForm));
  return validated.ok ? ok(checkedForm) : err(keyCheckError(validated.error.code));
}

/** What the person sees of their own AI, as they may read it. Null without one. */
export async function readOwnAi({
  person,
}: Pick<KeyClients, "person">): Promise<Result<OwnAi | null, RequestFailure>> {
  // People cannot read `user_id` nor the ciphertext. The policies give them their only row.
  const { data, error } = await person
    .from("user_ai_credentials")
    .select("provider, model, base_url, key_last4, status")
    .abortSignal(storageBudget());
  if (error) return failure("read the AI of the person", error);

  const [row] = data;
  if (!row) return ok(null);
  const known = ownAiRowSchema.safeParse(row);
  if (!known.success) return failure("understand the AI of the person", null);
  const { provider, model, base_url: baseUrl, key_last4: last4, status } = known.data;
  return ok({ provider, model, baseUrl, last4, status });
}

/** Another key, with its provider and model. The stored one stays until the new one works. */
export async function saveOwnKey(
  deps: OwnAiDeps,
  userId: string,
  formData: FormData,
): Promise<Result<SavedModel, AiError>> {
  const form = parseAiForm(formData);
  if (!form.ok) return err({ code: "invalid_input", fields: form.error });

  const checked = await checkKey(deps, userId, form.value);
  if (!checked.ok) return checked;

  const { provider, model, baseUrl, apiKey } = checked.value;
  const { error } = await deps.server
    .from("user_ai_credentials")
    .upsert({
      user_id: userId,
      provider,
      model,
      base_url: baseUrl,
      key_ciphertext: encryptApiKey(apiKey, { userId, provider }),
      key_last4: apiKey.slice(-LAST_CHARACTERS),
      status: "valid",
      validated_at: new Date().toISOString(),
    })
    .abortSignal(storageBudget());
  if (error) return failure("save the AI key", error);
  return ok({ provider, model });
}

/** Read by the server, because people cannot read their encrypted key. Null without one. */
async function readStoredKey(
  { server }: Pick<KeyClients, "server">,
  userId: string,
): Promise<Result<StoredKey | null, RequestFailure>> {
  const { data, error } = await server
    .from("user_ai_credentials")
    .select("provider, base_url, key_ciphertext, status, validated_at")
    .eq("user_id", userId)
    .abortSignal(storageBudget());
  if (error) return failure("read the AI key", error);

  const [row] = data;
  if (!row) return ok(null);
  const known = storedKeyRowSchema.safeParse(row);
  if (!known.success) return failure("understand the AI key", null);
  const { provider, base_url: baseUrl, key_ciphertext: ciphertext, status } = known.data;
  return ok({ provider, baseUrl, ciphertext, status, validatedAt: known.data.validated_at });
}

/**
 * Stores a model that its provider has just taken with this key, unless another key was
 * stored meanwhile. The key does not change. One that was marked as invalid has just worked.
 */
async function saveModel(
  { server }: Pick<KeyClients, "server">,
  userId: string,
  { provider, status, validatedAt }: StoredKey,
  model: string,
): Promise<Result<"saved", RequestFailure | { code: "changed_elsewhere" }>> {
  const changes: Database["public"]["Tables"]["user_ai_credentials"]["Update"] =
    status === "valid"
      ? { model }
      : { model, status: "valid", validated_at: new Date().toISOString() };
  const { data, error } = await server
    .from("user_ai_credentials")
    .update(changes)
    .eq("user_id", userId)
    .eq("provider", provider)
    .eq("validated_at", validatedAt)
    // The answer must not bring the encrypted key back.
    .select("user_id")
    .abortSignal(storageBudget());
  if (error) return failure("save the AI model", error);
  return data.length > 0 ? ok("saved") : err({ code: "changed_elsewhere" });
}

/** Another model of the same provider, with the key that is stored. */
export async function changeOwnModel(
  deps: OwnAiDeps,
  userId: string,
  formData: FormData,
): Promise<Result<SavedModel, ModelError>> {
  const stored = await readStoredKey(deps, userId);
  if (!stored.ok) return stored;
  const key = stored.value;
  if (key?.provider !== readText(formData, "provider")) return err({ code: "changed_elsewhere" });

  const { provider, baseUrl } = key;
  const model = readModel(provider, formData);
  const wrongModel = modelError(provider, model);
  if (wrongModel !== null) return err({ code: "invalid_input", fields: { model: wrongModel } });

  const apiKey = decryptApiKey(key.ciphertext, { userId, provider });
  if (!apiKey.ok) {
    console.error("AI settings: a stored key could not be decrypted", { provider });
    return err({ code: "key_unreadable" });
  }

  const checked = await checkKey(deps, userId, { provider, model, baseUrl, apiKey: apiKey.value });
  if (!checked.ok) return err(storedKeyError(checked.error));

  const saved = await saveModel(deps, userId, key, model);
  if (!saved.ok) return saved;
  return ok({ provider, model });
}

/** Deletes the key that the person saw, unless another one took its place meanwhile. */
export async function deleteOwnKey(
  { server }: Pick<KeyClients, "server">,
  userId: string,
  formData: FormData,
): Promise<Result<"deleted", DeleteError>> {
  const provider = readText(formData, "provider");
  const last4 = readText(formData, "last4");
  if (!provider || last4.length !== LAST_CHARACTERS) return err({ code: "changed_elsewhere" });

  const { data, error } = await server
    .from("user_ai_credentials")
    .delete()
    .eq("user_id", userId)
    .eq("provider", provider)
    .eq("key_last4", last4)
    .select("user_id")
    .abortSignal(storageBudget());
  if (error) return failure("delete the AI key", error);
  return data.length > 0 ? ok("deleted") : err({ code: "changed_elsewhere" });
}

export type OwnAiFailure = AiError | ModelError | DeleteError;

const FAILURE_STATUSES: { readonly [code in OwnAiFailure["code"]]: number } = {
  invalid_input: 422,
  key_unreadable: 422,
  key_refused: 422,
  address_unusable: 422,
  changed_elsewhere: 409,
  key_without_credit: 402,
  rate_limited: 429,
  provider_unavailable: 503,
  unexpected: 500,
  // Only the browser fails like this; the server never answers it.
  connection: 503,
};

/** The HTTP status of what a request to /api/ai-key did. */
export function replyStatus<T>(result: Result<T, OwnAiFailure>): number {
  return result.ok ? 200 : FAILURE_STATUSES[result.error.code];
}
