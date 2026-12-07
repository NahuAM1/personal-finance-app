import "server-only";
import { z } from "zod";
import type { LlmFailureCode } from "./llm-port";
import type { AiProvider } from "./model-registry";

interface ProviderResponse {
  provider: AiProvider;
  status: number;
  body: string;
}

// With "Other OpenAI-compatible" the text is whatever a stranger wrote: it is cut
// before any pattern reads it, and only a code of ours comes out of here.
const MAX_TEXT = 500;

const text = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).slice(0, MAX_TEXT))
  .catch("");

const detailSchema = z
  .object({
    reason: text,
    violations: z.array(z.object({ quotaId: text }).catch({ quotaId: "" })).catch([]),
  })
  .catch({ reason: "", violations: [] });

const errorSchema = z.object({
  code: text,
  type: text,
  status: text,
  param: text,
  message: text,
  details: z.array(detailSchema).catch([]),
});

// `{ error: { message } }`, `{ error: "message" }` or `{ message }`.
const bodySchema = z.union([
  z.object({ error: errorSchema }).transform(({ error }) => error),
  z
    .object({ error: z.string() })
    .transform(({ error }) => errorSchema.parse({ message: error })),
  errorSchema,
]);

type ProviderError = z.infer<typeof errorSchema>;

function parseError(body: string): ProviderError {
  try {
    const parsed = bodySchema.safeParse(JSON.parse(body));
    if (parsed.success) return parsed.data;
  } catch {
    // Not JSON: the status is all there is.
  }
  return errorSchema.parse({});
}

function codesOf({ code, type, status, param, details }: ProviderError): string {
  return [code, type, status, param, ...details.map(({ reason }) => reason)].join(" ");
}

function saysNoCredit(error: ProviderError): boolean {
  const quotaIds = error.details
    .flatMap(({ violations }) => violations.map(({ quotaId }) => quotaId))
    .filter((id) => id !== "");
  // Google calls "quota" the requests per minute too.
  if (quotaIds.length > 0) return !quotaIds.every((id) => /per(minute|second)/i.test(id));

  return (
    /insufficient_(quota|balance|credit|funds)|billing/i.test(codesOf(error)) ||
    /credit balance is too low|exceeded your current quota|reached your .{0,40}usage limit|insufficient (balance|credit|quota|funds)|credits? (are|is|have been) (depleted|exhausted)/i.test(
      error.message,
    )
  );
}

function saysNoTools(error: ProviderError): boolean {
  return (
    /tool|function_call/i.test(codesOf(error)) ||
    /\btools?\b|function call|call a function/i.test(error.message)
  );
}

function saysNoModel(error: ProviderError): boolean {
  return (
    /model/i.test(codesOf(error)) ||
    /\bmodel\b.*(not (exist|found|available|supported)|does not (exist|have access)|decommissioned|deprecated)/i.test(
      error.message,
    ) ||
    /(invalid|unknown|not a valid) model|access to model|no endpoints found/i.test(error.message)
  );
}

function saysWrongKey(error: ProviderError): boolean {
  return /api_?key/i.test(codesOf(error)) || /api.?key/i.test(error.message);
}

/** For the statuses that mean several things. Null when the text does not tell. */
function failureOfText(error: ProviderError): LlmFailureCode | null {
  if (saysNoCredit(error)) return "no_credit";
  if (saysNoTools(error)) return "no_tool_support";
  if (saysNoModel(error)) return "model_unavailable";
  if (saysWrongKey(error)) return "rejected_key";
  return null;
}

/**
 * Goes by the HTTP status, and reads codes and messages only where one status
 * means several things: an Anthropic account without credit answers 400, and so
 * does a wrong Google key.
 */
export function failureOfResponse({ provider, status, body }: ProviderResponse): LlmFailureCode {
  // Here the person chose the address, so it may not be that of an API.
  const wrongAddress = provider === "openai_compatible" ? "invalid_base_url" : null;
  const error = parseError(body);

  switch (status) {
    case 301:
    case 302:
    case 303:
    case 307:
    case 308:
    case 405:
      return wrongAddress ?? "unavailable";
    case 400:
    case 422:
      return failureOfText(error) ?? "unavailable";
    case 401:
      return "rejected_key";
    case 402:
      return "no_credit";
    case 403:
      if (/unsupported_country/i.test(error.code)) return "unavailable";
      return failureOfText(error) ?? "rejected_key";
    case 404:
      return failureOfText(error) ?? wrongAddress ?? "model_unavailable";
    case 429:
      return saysNoCredit(error) ? "no_credit" : "unavailable";
    default:
      return "unavailable";
  }
}

interface StreamError {
  provider: AiProvider;
  /** Null: the provider did not say it. */
  status: number | null;
  type: string;
  code: string;
  message: string;
}

/** The status that the codes of an error stand for. */
function statusOfCodes(codes: string): number {
  if (/authentication|unauthenticated|unauthorized/i.test(codes)) return 401;
  if (/billing|insufficient|payment/i.test(codes)) return 402;
  if (/permission/i.test(codes)) return 403;
  if (/rate_?limit|overload|server_error|unavailable|timeout/i.test(codes)) return 503;
  // Several things, so the text decides.
  return 400;
}

/** For an error that arrives inside an answer that started well. */
export function failureOfStreamError(error: StreamError): LlmFailureCode {
  const { provider, type, code, message } = error;
  const status = error.status ?? statusOfCodes(`${type} ${code}`.slice(0, MAX_TEXT));
  const body = JSON.stringify({ error: { type, code, message } });
  return failureOfResponse({ provider, status, body });
}
