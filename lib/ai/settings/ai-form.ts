import { z } from "zod";
import type { BaseUrlRejectionCode } from "@/lib/ai/base-url-guard";
import { isKeyOfAnother } from "@/lib/ai/key-guide/key-recognition";
import type { LlmFailureCode } from "@/lib/ai/llm-port";
import { AI_PROVIDERS, findModel } from "@/lib/ai/model-registry";
import type { AiProvider } from "@/lib/ai/model-registry";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";

// Ported from AUREN's src/modules/onboarding/ai-form.ts, form-state.ts and
// src/modules/settings/form-state.ts, stored-key-error.ts. The browser imports it: it reads
// what the server answers with these schemas, and imports only types of server modules.

/** What is connected, or what the fields start with. Never the key. */
export interface AiChoice {
  provider: AiProvider;
  model: string;
  /** Null for the providers with a fixed address. */
  baseUrl: string | null;
}

export interface AiForm extends AiChoice {
  /** It must not be logged nor sent back. */
  apiKey: string;
}

const providerSchema = z.enum(AI_PROVIDERS);

const aiErrorsSchema = z.strictObject({
  provider: z.enum(["provider_required"]).nullable(),
  model: z
    .enum([
      "model_required",
      "model_name_required",
      "model_name_invalid",
      "model_unavailable",
      "model_without_tools",
    ])
    .nullable(),
  baseUrl: z
    .enum([
      "base_url_required",
      "base_url_invalid",
      "base_url_not_https",
      "base_url_unreachable",
      "base_url_not_api",
    ])
    .nullable(),
  apiKey: z.enum(["key_required", "key_rejected", "key_of_another_provider"]).nullable(),
});

export type AiErrors = z.infer<typeof aiErrorsSchema>;

export const NO_AI_ERRORS: AiErrors = { provider: null, model: null, baseUrl: null, apiKey: null };

/** Whatever was asked: the server could not do it, or could not be reached. */
const requestFailureSchema = z.strictObject({ code: z.enum(["connection", "unexpected"]) });
/** What the check of a key says about the account, and not about a field, or why it was not tried. */
const keyFailureSchema = z.strictObject({
  code: z.enum(["key_without_credit", "provider_unavailable", "rate_limited"]),
});
/** Why the stored key cannot be used with another model, or deleted. */
const storedKeyFailureSchema = z.strictObject({
  code: z.enum(["key_unreadable", "key_refused", "address_unusable", "changed_elsewhere"]),
});

const aiErrorSchema = z.union([
  z.strictObject({ code: z.literal("invalid_input"), fields: aiErrorsSchema }),
  requestFailureSchema,
  keyFailureSchema,
]);

const modelErrorSchema = z.union([
  z.strictObject({
    code: z.literal("invalid_input"),
    fields: z.strictObject({ model: aiErrorsSchema.shape.model }),
  }),
  requestFailureSchema,
  keyFailureSchema,
  storedKeyFailureSchema,
]);

const deleteErrorSchema = z.union([
  requestFailureSchema,
  z.strictObject({ code: z.literal("changed_elsewhere") }),
]);

export type RequestFailure = z.infer<typeof requestFailureSchema>;
export type AiError = z.infer<typeof aiErrorSchema>;
export type ModelError = z.infer<typeof modelErrorSchema>;
export type DeleteError = z.infer<typeof deleteErrorSchema>;

const savedModelSchema = z.strictObject({ provider: providerSchema, model: z.string() });

export type SavedModel = z.infer<typeof savedModelSchema>;

/** What a person sees of their own AI. Never the key: only its last characters. */
const ownAiSchema = z.strictObject({
  provider: providerSchema,
  model: z.string(),
  baseUrl: z.string().nullable(),
  last4: z.string(),
  status: z.enum(["valid", "invalid"]),
});

export type OwnAi = z.infer<typeof ownAiSchema>;

/** What /api/ai-key answers to each method: the result, as JSON. */
export const OWN_AI_REPLIES = {
  GET: z.union([
    z.strictObject({ ok: z.literal(true), value: ownAiSchema.nullable() }),
    z.strictObject({ ok: z.literal(false), error: requestFailureSchema }),
  ]),
  PUT: z.union([
    z.strictObject({ ok: z.literal(true), value: savedModelSchema }),
    z.strictObject({ ok: z.literal(false), error: aiErrorSchema }),
  ]),
  PATCH: z.union([
    z.strictObject({ ok: z.literal(true), value: savedModelSchema }),
    z.strictObject({ ok: z.literal(false), error: modelErrorSchema }),
  ]),
  DELETE: z.union([
    z.strictObject({ ok: z.literal(true), value: z.literal("deleted") }),
    z.strictObject({ ok: z.literal(false), error: deleteErrorSchema }),
  ]),
} as const;

/** What a field of a form holds. Empty for a file, or for no field. */
export function readText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** What `validateKey` takes: one word, without letters that no provider uses. */
const modelNameSchema = z.string().regex(/^[\x21-\x7e]{1,200}$/);

/** The models of the list and the one that is typed have a field each. */
export function readModel(provider: AiProvider, formData: FormData): string {
  return readText(formData, provider === "openai_compatible" ? "modelName" : "model").trim();
}

export function modelError(provider: AiProvider, model: string): AiErrors["model"] {
  if (provider !== "openai_compatible") {
    return findModel(provider, model) ? null : "model_required";
  }
  if (!model) return "model_name_required";
  return modelNameSchema.safeParse(model).success ? null : "model_name_invalid";
}

/** A key that is certainly of another provider is not sent to this one. */
function keyError(provider: AiProvider, apiKey: string): AiErrors["apiKey"] {
  if (!apiKey) return "key_required";
  return isKeyOfAnother(provider, apiKey) ? "key_of_another_provider" : null;
}

/** Only says what is missing: whether it works is for the provider to say. */
export function parseAiForm(formData: FormData): Result<AiForm, AiErrors> {
  const provider = providerSchema.safeParse(readText(formData, "provider"));
  const apiKey = readText(formData, "apiKey").trim();
  if (!provider.success) {
    return err({
      ...NO_AI_ERRORS,
      provider: "provider_required",
      apiKey: apiKey ? null : "key_required",
    });
  }

  const model = readModel(provider.data, formData);
  const baseUrl =
    provider.data === "openai_compatible" ? readText(formData, "baseUrl").trim() : null;
  const errors: AiErrors = {
    provider: null,
    model: modelError(provider.data, model),
    baseUrl: baseUrl === "" ? "base_url_required" : null,
    apiKey: keyError(provider.data, apiKey),
  };

  return Object.values(errors).some((error) => error !== null)
    ? err(errors)
    : ok({ provider: provider.data, model, baseUrl, apiKey });
}

/** What each outcome of `validateKey` says, and where. */
export function keyCheckError(code: LlmFailureCode): AiError {
  switch (code) {
    case "rejected_key":
      return { code: "invalid_input", fields: { ...NO_AI_ERRORS, apiKey: "key_rejected" } };
    case "model_unavailable":
      return { code: "invalid_input", fields: { ...NO_AI_ERRORS, model: "model_unavailable" } };
    case "no_tool_support":
      return { code: "invalid_input", fields: { ...NO_AI_ERRORS, model: "model_without_tools" } };
    case "invalid_base_url":
      return { code: "invalid_input", fields: { ...NO_AI_ERRORS, baseUrl: "base_url_not_api" } };
    case "no_credit":
      return { code: "key_without_credit" };
    case "unavailable":
      return { code: "provider_unavailable" };
  }
}

const BASE_URL_ERRORS: { readonly [code in BaseUrlRejectionCode]: AiErrors["baseUrl"] } = {
  malformed: "base_url_invalid",
  has_credentials: "base_url_invalid",
  port_not_allowed: "base_url_invalid",
  not_https: "base_url_not_https",
  // The same for both: what this server resolves is nobody else's business.
  private_address: "base_url_unreachable",
  unresolved: "base_url_unreachable",
};

export function baseUrlError(code: BaseUrlRejectionCode): AiError {
  return { code: "invalid_input", fields: { ...NO_AI_ERRORS, baseUrl: BASE_URL_ERRORS[code] } };
}

/** What the check of a key says, when the key and its address are the stored ones. */
export function storedKeyError(error: AiError): ModelError {
  if (error.code !== "invalid_input") return error;

  const { apiKey, baseUrl, model } = error.fields;
  if (apiKey !== null) return { code: "key_refused" };
  if (baseUrl !== null) return { code: "address_unusable" };
  return { code: "invalid_input", fields: { model } };
}
