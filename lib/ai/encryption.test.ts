import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptApiKey, encryptApiKey } from "./encryption";
import type { KeyOwner } from "./encryption";

const OWNER: KeyOwner = { userId: "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1", provider: "anthropic" };
const API_KEY = "sk-ant-api03-ñandú-0123456789";
const UNDECRYPTABLE = { ok: false, error: { code: "undecryptable" } };

function useSecret(secret: string): void {
  vi.stubEnv("AI_KEY_ENCRYPTION_SECRET", secret);
}

/** The bytes after the version: vector, tag and encrypted key. */
function bytesOf(ciphertext: string): Buffer {
  return Buffer.from(ciphertext.slice(3), "base64url");
}

beforeEach(() => useSecret(randomBytes(32).toString("base64")));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("encryptApiKey", () => {
  it("gives back the key to its owner", () => {
    expect(decryptApiKey(encryptApiKey(API_KEY, OWNER), OWNER)).toEqual({
      ok: true,
      value: API_KEY,
    });
  });

  it("starts with the version and holds neither the key nor its owner", () => {
    const ciphertext = encryptApiKey(API_KEY, OWNER);

    expect(ciphertext).toMatch(/^v1\.[\w-]+$/);
    for (const text of [API_KEY, OWNER.userId, OWNER.provider]) {
      expect(ciphertext).not.toContain(text);
      expect(bytesOf(ciphertext).includes(text)).toBe(false);
    }
  });

  it("never uses the same initialization vector twice", () => {
    const vectors = Array.from({ length: 200 }, () =>
      bytesOf(encryptApiKey(API_KEY, OWNER)).subarray(0, 12).toString("hex"),
    );

    expect(new Set(vectors).size).toBe(vectors.length);
  });

  it("is as long as the key plus a vector of 12 bytes and a tag of 16", () => {
    expect(bytesOf(encryptApiKey("k", OWNER))).toHaveLength(12 + 16 + 1);
  });

  it.each(["", "short", Buffer.alloc(31).toString("base64")])(
    "refuses to work with the secret %j, without printing it",
    (secret) => {
      useSecret(secret);
      const encrypt = (): string => encryptApiKey(API_KEY, OWNER);

      expect(encrypt).toThrow(/AI_KEY_ENCRYPTION_SECRET/);
      expect(encrypt).not.toThrow(API_KEY);
      if (secret) expect(encrypt).not.toThrow(secret);
    },
  );
});

describe("decryptApiKey", () => {
  it.each<[string, KeyOwner]>([
    ["another user", { ...OWNER, userId: "11111111-27f6-4b4d-9f43-6e1f1bd9d7a1" }],
    ["another provider", { ...OWNER, provider: "openai" }],
    ["a user and a provider that run together", { ...OWNER, userId: `${OWNER.userId}anthropic` }],
  ])("does not decrypt the key of %s", (_, owner) => {
    expect(decryptApiKey(encryptApiKey(API_KEY, OWNER), owner)).toEqual(UNDECRYPTABLE);
  });

  it("does not decrypt with another secret", () => {
    const ciphertext = encryptApiKey(API_KEY, OWNER);
    useSecret(randomBytes(32).toString("base64"));

    expect(decryptApiKey(ciphertext, OWNER)).toEqual(UNDECRYPTABLE);
  });

  it.each(["v0", "v2", "v10", "V1", "", " v1"])("does not decrypt the version %j", (version) => {
    const ciphertext = encryptApiKey(API_KEY, OWNER).replace(/^v1/, version);
    expect(decryptApiKey(ciphertext, OWNER)).toEqual(UNDECRYPTABLE);
  });

  it("does not decrypt when any single bit changed", () => {
    const bytes = bytesOf(encryptApiKey(API_KEY, OWNER));

    for (let bit = 0; bit < bytes.length * 8; bit++) {
      const altered = Buffer.from(bytes);
      altered[bit >> 3] = (altered[bit >> 3] ?? 0) ^ (1 << (bit & 7));

      expect(decryptApiKey(`v1.${altered.toString("base64url")}`, OWNER)).toEqual(UNDECRYPTABLE);
    }
  });

  it("does not decrypt when truncated, whatever is left", () => {
    const ciphertext = encryptApiKey(API_KEY, OWNER);
    const bytes = bytesOf(ciphertext);

    for (let length = 0; length < ciphertext.length; length++) {
      expect(decryptApiKey(ciphertext.slice(0, length), OWNER)).toEqual(UNDECRYPTABLE);
    }
    for (let length = 0; length < bytes.length; length++) {
      for (const part of [bytes.subarray(0, length), bytes.subarray(bytes.length - length)]) {
        expect(decryptApiKey(`v1.${part.toString("base64url")}`, OWNER)).toEqual(UNDECRYPTABLE);
      }
    }
  });

  // A lenient decoder reads most of these as the same bytes.
  it.each<[string, (text: string) => string]>([
    ["padding", (text): string => `${text}=`],
    ["a space", (text): string => `${text} `],
    ["a line break", (text): string => `${text}\n`],
    ["a foreign character", (text): string => `${text.slice(0, 10)}!${text.slice(10)}`],
    ["extra bytes", (text): string => `${text}AAAA`],
    ["another part", (text): string => `${text}.AAAA`],
  ])("does not decrypt with %s added", (_, alter) => {
    expect(decryptApiKey(alter(encryptApiKey(API_KEY, OWNER)), OWNER)).toEqual(UNDECRYPTABLE);
  });

  it("does not decrypt when the last character holds leftover bits", () => {
    // 29 bytes: the last of the 39 characters carries 4 bits that decode to nothing.
    const ciphertext = encryptApiKey("k", OWNER);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const last = alphabet.indexOf(ciphertext.slice(-1));
    const altered = ciphertext.slice(0, -1) + alphabet.charAt(last + 1);

    expect(bytesOf(altered)).toEqual(bytesOf(ciphertext));
    expect(decryptApiKey(altered, OWNER)).toEqual(UNDECRYPTABLE);
  });

  it.each(["", "v1", "v1.", "v1.AAAA", "null", "\u0000", "v1.ñ"])("does not decrypt %j", (text) => {
    expect(decryptApiKey(text, OWNER)).toEqual(UNDECRYPTABLE);
  });

  it("prints nothing when it fails", () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
      vi.spyOn(console, method),
    );
    decryptApiKey(`${encryptApiKey(API_KEY, OWNER)}A`, OWNER);

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
