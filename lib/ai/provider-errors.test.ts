import { describe, expect, it } from "vitest";
import type { LlmFailureCode } from "./llm-port";
import type { AiProvider } from "./model-registry";
import { failureOfResponse, failureOfStreamError } from "./provider-errors";

interface Case {
  provider: AiProvider;
  status: number;
  body: string;
  expected: LlmFailureCode;
}

function openAiError(message: string, code: string | null, type = "invalid_request_error"): string {
  return JSON.stringify({ error: { message, type, param: null, code } });
}

function anthropicError(type: string, message: string): string {
  return JSON.stringify({ type: "error", error: { type, message }, request_id: "req_1" });
}

function googleError(code: number, status: string, message: string, reason?: string): string {
  const details = reason
    ? [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason, domain: "googleapis.com" }]
    : [];
  return JSON.stringify({ error: { code, message, status, details } });
}

function googleQuota(...quotaIds: string[]): string {
  return JSON.stringify({
    error: {
      code: 429,
      status: "RESOURCE_EXHAUSTED",
      message:
        "You exceeded your current quota, please check your plan and billing details. Please retry in 31s.",
      details: [
        { "@type": "type.googleapis.com/google.rpc.Help", links: [{ url: "https://ai.google.dev" }] },
        {
          "@type": "type.googleapis.com/google.rpc.QuotaFailure",
          violations: quotaIds.map((quotaId) => ({ quotaId, quotaValue: "15" })),
        },
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "31s" },
      ],
    },
  });
}

describe("failureOfResponse", () => {
  it.each<Case>([
    {
      provider: "anthropic",
      status: 401,
      body: anthropicError("authentication_error", "invalid x-api-key"),
      expected: "rejected_key",
    },
    {
      provider: "anthropic",
      status: 403,
      body: anthropicError("permission_error", "Your API key cannot use the specified resource."),
      expected: "rejected_key",
    },
    {
      provider: "anthropic",
      status: 400,
      body: anthropicError(
        "invalid_request_error",
        "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing.",
      ),
      expected: "no_credit",
    },
    {
      provider: "anthropic",
      status: 400,
      body: anthropicError(
        "invalid_request_error",
        "You have reached your specified API usage limits. You will regain access on 2026-12-01.",
      ),
      expected: "no_credit",
    },
    {
      provider: "anthropic",
      status: 402,
      body: anthropicError("billing_error", "Check your payment details."),
      expected: "no_credit",
    },
    {
      provider: "anthropic",
      status: 404,
      body: anthropicError("not_found_error", "model: claude-sonnet-5-5"),
      expected: "model_unavailable",
    },
    {
      provider: "anthropic",
      status: 429,
      body: anthropicError(
        "rate_limit_error",
        "This request would exceed your organization's rate limit of 50 requests per minute.",
      ),
      expected: "unavailable",
    },
    {
      provider: "anthropic",
      status: 529,
      body: anthropicError("overloaded_error", "Overloaded"),
      expected: "unavailable",
    },
    {
      provider: "openai",
      status: 401,
      body: openAiError("Incorrect API key provided: sk-12**cdef.", "invalid_api_key"),
      expected: "rejected_key",
    },
    {
      provider: "openai",
      status: 403,
      body: openAiError("Project `proj_1` does not have access to model `gpt-6-luna`", "model_not_found"),
      expected: "model_unavailable",
    },
    {
      provider: "openai",
      status: 403,
      body: openAiError("Country, region, or territory not supported", "unsupported_country_region_territory"),
      expected: "unavailable",
    },
    {
      provider: "openai",
      status: 404,
      body: openAiError("The model `gpt-6-luna` does not exist or you do not have access to it.", "model_not_found"),
      expected: "model_unavailable",
    },
    {
      provider: "openai",
      status: 429,
      body: openAiError(
        "You exceeded your current quota, please check your plan and billing details.",
        "insufficient_quota",
        "insufficient_quota",
      ),
      expected: "no_credit",
    },
    {
      // The advice about billing does not make it a matter of credit.
      provider: "openai",
      status: 429,
      body: openAiError(
        "Rate limit reached for gpt-6-luna on requests per min (RPM): Limit 3. You can increase your rate limit by adding a payment method at https://platform.openai.com/account/billing.",
        "rate_limit_exceeded",
        "requests",
      ),
      expected: "unavailable",
    },
    {
      provider: "openai",
      status: 400,
      body: openAiError("Billing hard limit has been reached", "billing_hard_limit_reached"),
      expected: "no_credit",
    },
    {
      provider: "openai",
      status: 400,
      body: openAiError("Unsupported value: 'reasoning.effort' does not support 'none'.", "unsupported_value"),
      expected: "unavailable",
    },
    {
      provider: "google",
      status: 400,
      body: googleError(
        400,
        "INVALID_ARGUMENT",
        "API key not valid. Please pass a valid API key.",
        "API_KEY_INVALID",
      ),
      expected: "rejected_key",
    },
    {
      provider: "google",
      status: 400,
      body: googleError(400, "FAILED_PRECONDITION", "User location is not supported for the API use."),
      expected: "unavailable",
    },
    {
      provider: "google",
      status: 403,
      body: googleError(403, "PERMISSION_DENIED", "Your API key was reported as leaked."),
      expected: "rejected_key",
    },
    {
      provider: "google",
      status: 404,
      body: googleError(404, "NOT_FOUND", "models/gemini-4-hydrogen is not found for API version v1beta"),
      expected: "model_unavailable",
    },
    {
      // Google says "quota" for both: only the identifiers tell a minute from a day.
      provider: "google",
      status: 429,
      body: googleQuota("GenerateRequestsPerMinutePerProjectPerModel-FreeTier"),
      expected: "unavailable",
    },
    {
      provider: "google",
      status: 429,
      body: googleQuota(
        "GenerateRequestsPerMinutePerProjectPerModel-FreeTier",
        "GenerateRequestsPerDayPerProjectPerModel-FreeTier",
      ),
      expected: "no_credit",
    },
    {
      provider: "google",
      status: 429,
      body: googleError(429, "RESOURCE_EXHAUSTED", "Your prepayment credits are depleted."),
      expected: "no_credit",
    },
    {
      provider: "google",
      status: 429,
      body: googleError(429, "RESOURCE_EXHAUSTED", "Resource has been exhausted."),
      expected: "unavailable",
    },
    {
      provider: "deepseek",
      status: 400,
      body: openAiError("Model Not Exist", "invalid_request_error"),
      expected: "model_unavailable",
    },
    {
      provider: "deepseek",
      status: 401,
      body: openAiError("Authentication Fails, Your api key: ****cdef is invalid", "invalid_request_error"),
      expected: "rejected_key",
    },
    {
      provider: "deepseek",
      status: 402,
      body: openAiError("Insufficient Balance", "invalid_request_error", "unknown_error"),
      expected: "no_credit",
    },
    {
      provider: "deepseek",
      status: 422,
      body: openAiError("Invalid parameters", "invalid_request_error"),
      expected: "unavailable",
    },
    {
      provider: "openai_compatible",
      status: 400,
      body: JSON.stringify({ error: { message: "acme/llm is not a valid model ID", code: 400 } }),
      expected: "model_unavailable",
    },
    {
      provider: "openai_compatible",
      status: 400,
      body: JSON.stringify({ object: "error", message: "Invalid model: acme", type: "invalid_model" }),
      expected: "model_unavailable",
    },
    {
      provider: "openai_compatible",
      status: 400,
      body: JSON.stringify({ error: "model \"acme\" not found, try pulling it first" }),
      expected: "model_unavailable",
    },
    {
      provider: "openai_compatible",
      status: 400,
      body: JSON.stringify({ code: "invalid-argument", error: "Incorrect API key provided: xa***cd." }),
      expected: "rejected_key",
    },
    {
      provider: "openai_compatible",
      status: 400,
      body: openAiError("registry.example/acme does not support tools", null),
      expected: "no_tool_support",
    },
    {
      provider: "openai_compatible",
      status: 400,
      body: openAiError("Failed to call a function.", "tool_use_failed"),
      expected: "no_tool_support",
    },
    {
      provider: "openai_compatible",
      status: 404,
      body: JSON.stringify({ error: { message: "No endpoints found that support tool use.", code: 404 } }),
      expected: "no_tool_support",
    },
    {
      provider: "openai_compatible",
      status: 404,
      body: JSON.stringify({ error: { message: "No endpoints found for acme/llm.", code: 404 } }),
      expected: "model_unavailable",
    },
    {
      provider: "openai_compatible",
      status: 404,
      body: openAiError("The model `acme` does not exist or you do not have access to it.", "model_not_found"),
      expected: "model_unavailable",
    },
    {
      // The path of the base URL is wrong: nothing was said about the model.
      provider: "openai_compatible",
      status: 404,
      body: openAiError("Unknown request URL: POST /chat/completions.", "unknown_url"),
      expected: "invalid_base_url",
    },
    {
      provider: "openai_compatible",
      status: 404,
      body: "<html><body>Not found</body></html>",
      expected: "invalid_base_url",
    },
    { provider: "openai_compatible", status: 405, body: "", expected: "invalid_base_url" },
    { provider: "openai_compatible", status: 302, body: "", expected: "invalid_base_url" },
    { provider: "openai_compatible", status: 308, body: "", expected: "invalid_base_url" },
    {
      provider: "openai_compatible",
      status: 429,
      body: JSON.stringify({ error: { message: "Insufficient credits", code: 429 } }),
      expected: "no_credit",
    },
  ])("reads a $status of $provider as $expected (%#)", ({ provider, status, body, expected }) => {
    expect(failureOfResponse({ provider, status, body })).toBe(expected);
  });

  const providers: AiProvider[] = ["anthropic", "openai", "google", "deepseek", "openai_compatible"];
  const unreadable = [
    "",
    "null",
    "[]",
    "7",
    '"text"',
    "{",
    "<html>",
    "{}",
    '{"error":null}',
    '{"error":{"message":{"nested":true},"code":[],"details":"none"}}',
    '{"error":{"details":[null,7,{"violations":[null]}]}}',
  ];

  it.each(
    providers.flatMap((provider) => unreadable.map((body) => ({ provider, body }))),
  )("goes by the status when $provider answers $body", ({ provider, body }) => {
    const compatible = provider === "openai_compatible";
    const expected: [number, LlmFailureCode][] = [
      [200, "unavailable"],
      [302, compatible ? "invalid_base_url" : "unavailable"],
      [400, "unavailable"],
      [401, "rejected_key"],
      [402, "no_credit"],
      [403, "rejected_key"],
      [404, compatible ? "invalid_base_url" : "model_unavailable"],
      [408, "unavailable"],
      [422, "unavailable"],
      [429, "unavailable"],
      [500, "unavailable"],
      [502, "unavailable"],
      [503, "unavailable"],
      [529, "unavailable"],
    ];

    for (const [status, code] of expected) {
      expect(failureOfResponse({ provider, status, body })).toBe(code);
    }
  });

  it("answers fast whatever the length of the text", () => {
    const body = JSON.stringify({ error: { message: "model ".repeat(150_000), code: "x".repeat(50_000) } });
    const start = performance.now();
    failureOfResponse({ provider: "openai_compatible", status: 400, body });

    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe("failureOfStreamError", () => {
  it.each<[AiProvider, number | null, string, string, string, LlmFailureCode]>([
    // Anthropic and OpenAI say the status; compatible servers only write a type or a code.
    ["anthropic", 529, "overloaded_error", "", "Overloaded", "unavailable"],
    ["anthropic", 401, "authentication_error", "", "invalid x-api-key", "rejected_key"],
    ["openai", 429, "", "insufficient_quota", "You exceeded your current quota", "no_credit"],
    ["openai", 429, "", "rate_limit_exceeded", "Slow down", "unavailable"],
    ["google", 503, "UNAVAILABLE", "503", "The model is overloaded", "unavailable"],
    ["deepseek", null, "authentication_error", "invalid_api_key", "Bad key", "rejected_key"],
    ["openai_compatible", null, "unauthorized", "", "No", "rejected_key"],
    ["openai_compatible", null, "permission_denied", "", "No", "rejected_key"],
    ["openai_compatible", null, "invalid_request_error", "invalid_api_key", "No", "rejected_key"],
    ["openai_compatible", null, "billing_error", "", "No", "no_credit"],
    ["openai_compatible", null, "", "insufficient_balance", "No", "no_credit"],
    ["openai_compatible", null, "", "model_not_found", "No", "model_unavailable"],
    ["openai_compatible", null, "", "", "Tools are not supported by this model", "no_tool_support"],
    ["openai_compatible", null, "rate_limit_error", "", "Slow down", "unavailable"],
    ["openai_compatible", null, "server_error", "", "Boom", "unavailable"],
    ["openai_compatible", null, "", "", "", "unavailable"],
    ["openai_compatible", null, "x".repeat(100_000), "y".repeat(100_000), "z".repeat(100_000), "unavailable"],
  ])("reads an error inside an answer of %s: %s %s %s", (provider, status, type, code, message, expected) => {
    expect(failureOfStreamError({ provider, status, type, code, message })).toBe(expected);
  });
});
