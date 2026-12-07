import "server-only";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Failure, Result } from "@/lib/result";
import type { Database } from "@/types/database";
import { decryptApiKey } from "./encryption";
import type { LlmConnection } from "./llm-port";
import { AI_PROVIDERS, takesPhotos } from "./model-registry";

// Ported from AUREN's src/modules/chat/stored-key.ts, with the helpers of its
// tracking/storage.ts that it uses.

/** How long a request to the database may take. */
const STORAGE_BUDGET_MS = 8_000;

const KEY_STATUSES = ["valid", "invalid"] as const;

const credentialSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  model: z.string(),
  base_url: z.string().nullable(),
  key_ciphertext: z.string(),
  status: z.enum(KEY_STATUSES),
  validated_at: z.string(),
});

const statusSchema = z.object({
  status: z.enum(KEY_STATUSES),
  provider: z.enum(AI_PROVIDERS),
  model: z.string(),
});

/** The same person in both: the server client skips the policies, so every query names them. */
export interface KeyClients {
  /** As the person, with their session: what the policies and the grants let them do. */
  person: SupabaseClient<Database>;
  /** As the server (`createSupabaseAdminClient`): the only one that reads the ciphertext. */
  server: SupabaseClient<Database>;
}

export interface StorageFailure {
  code: "unavailable";
}

/** What the app says of a key, which is not the key. */
export interface KeyStatus {
  status: (typeof KEY_STATUSES)[number];
  /** Whether its model does. */
  takesPhotos: boolean;
}

/** The key is the decrypted one: it must not be logged nor sent to the browser. */
export interface StoredKey {
  connection: LlmConnection;
  /** Tells this key from the one that takes its place. */
  validatedAt: string;
}

export interface KeyFailure {
  code: "no_key" | "rejected_key" | "unreadable_key" | "unavailable";
}

function storageBudget(): AbortSignal {
  return AbortSignal.timeout(STORAGE_BUDGET_MS);
}

/** Logs what identifies the failure: the details of an error can hold the whole row. */
function storageFailure(
  operation: string,
  error: Pick<PostgrestError, "code"> | null,
): Failure<StorageFailure> {
  console.error("Storage: the database did not do it", { operation, code: error?.code ?? null });
  return err({ code: "unavailable" });
}

/** How a person's AI is reached. */
export async function readKey(
  { server }: Pick<KeyClients, "server">,
  userId: string,
): Promise<Result<StoredKey, KeyFailure>> {
  const { data, error } = await server
    .from("user_ai_credentials")
    .select("provider, model, base_url, key_ciphertext, status, validated_at")
    .eq("user_id", userId)
    .abortSignal(storageBudget());
  if (error) return storageFailure("read the AI key", error);

  const [row] = data;
  if (!row) return err({ code: "no_key" });
  const credential = credentialSchema.safeParse(row);
  if (!credential.success) return storageFailure("understand the AI key", null);

  const { provider, model, base_url: baseUrl, key_ciphertext: ciphertext } = credential.data;
  const { status, validated_at: validatedAt } = credential.data;
  if (status === "invalid") return err({ code: "rejected_key" });

  const apiKey = decryptApiKey(ciphertext, { userId, provider });
  if (!apiKey.ok) {
    console.error("AI: a stored key could not be decrypted", { provider });
    return err({ code: "unreadable_key" });
  }
  return ok({ connection: { provider, model, baseUrl, apiKey: apiKey.value }, validatedAt });
}

/** Its provider does not take it any more. Another one may be in its place by now. */
export async function markKeyRejected(
  { server }: Pick<KeyClients, "server">,
  userId: string,
  { validatedAt }: StoredKey,
): Promise<void> {
  const { error } = await server
    .from("user_ai_credentials")
    .update({ status: "invalid" })
    .eq("user_id", userId)
    .eq("validated_at", validatedAt)
    .abortSignal(storageBudget());
  if (error) storageFailure("mark the AI key as rejected", error);
}

/** Whether a person has a key, and it worked the last time. Null: they have none. */
export async function readKeyStatus({
  person,
}: Pick<KeyClients, "person">): Promise<Result<KeyStatus | null, StorageFailure>> {
  // People cannot read `user_id` here. The policies give them their only row.
  const { data, error } = await person
    .from("user_ai_credentials")
    .select("status, provider, model")
    .abortSignal(storageBudget());
  if (error) return storageFailure("read the status of the AI key", error);

  const [row] = data;
  const known = row ? statusSchema.safeParse(row).data : null;
  if (!known) return ok(null);
  const { status, provider, model } = known;
  return ok({ status, takesPhotos: takesPhotos(provider, model) });
}
