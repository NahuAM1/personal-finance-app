import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { AiProvider } from "./model-registry";

/** Whose key it is. The same key of another user or provider does not decrypt. */
export interface KeyOwner {
  userId: string;
  provider: AiProvider;
}

export interface DecryptionFailure {
  code: "undecryptable";
}

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

// The only way to write 32 bytes: 43 characters, the last one with no leftover
// bits, and the padding.
const secretSchema = z.string().regex(/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/);

function encryptionKey(): Buffer {
  const secret = secretSchema.safeParse(process.env.AI_KEY_ENCRYPTION_SECRET ?? "");
  // The message names the variable, never its value.
  if (!secret.success) {
    throw new Error(
      "Invalid environment variable AI_KEY_ENCRYPTION_SECRET: must be 32 bytes in base64",
    );
  }
  return Buffer.from(secret.data, "base64");
}

/** A list in JSON: no two owners share the same bytes. */
function authenticatedData({ userId, provider }: KeyOwner): Buffer {
  return Buffer.from(JSON.stringify([VERSION, userId, provider]));
}

/** Writes `v1.` and the vector, the tag and the encrypted key, in base64url. */
export function encryptApiKey(apiKey: string, owner: KeyOwner): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(authenticatedData(owner));
  const encrypted = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);

  const bytes = Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
  return `${VERSION}.${bytes.toString("base64url")}`;
}

/**
 * Anything that is not exactly what `encryptApiKey` wrote for this owner, with
 * this secret, is a failure. Only a wrong configuration throws.
 */
export function decryptApiKey(
  ciphertext: string,
  owner: KeyOwner,
): Result<string, DecryptionFailure> {
  const key = encryptionKey();
  const encoded = ciphertext.startsWith(`${VERSION}.`) ? ciphertext.slice(VERSION.length + 1) : "";
  const bytes = Buffer.from(encoded, "base64url");

  // Decoding skips what is not base64url: only the canonical text may pass.
  if (bytes.toString("base64url") !== encoded || bytes.length < IV_BYTES + TAG_BYTES) {
    return err({ code: "undecryptable" });
  }

  try {
    const decipher = createDecipheriv(ALGORITHM, key, bytes.subarray(0, IV_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(authenticatedData(owner));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    const decrypted = [decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()];

    return ok(Buffer.concat(decrypted).toString("utf8"));
  } catch {
    return err({ code: "undecryptable" });
  }
}
