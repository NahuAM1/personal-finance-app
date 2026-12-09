import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError, StreamProviderError, ToolChoiceViolationError } from "ai";
import type { FinishReason, LanguageModel } from "ai";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { checkBaseUrl, createPinnedFetch } from "./base-url-guard";
import type { LlmConnection, LlmFailure, LlmFailureCode } from "./llm-port";
import type { AiProvider } from "./model-registry";
import { failureOfResponse, failureOfStreamError } from "./provider-errors";

export interface GuardedNetwork {
  checkBaseUrl: (value: string) => ReturnType<typeof checkBaseUrl>;
  createPinnedFetch: typeof createPinnedFetch;
}

interface ModelOptions {
  /** Asks a compatible provider for the usage of a stream. The others always give it. */
  streamUsage: boolean;
  /** Gets the HTTP status of the provider, which the errors of the SDK may infer. */
  onStatus?: (status: number) => void;
}

// Written out: without them the SDK reads `OPENAI_BASE_URL` and the like, which
// would send the user's key somewhere else.
const BASE_URLS = {
  anthropic: "https://api.anthropic.com/v1",
  openai: "https://api.openai.com/v1",
  google: "https://generativelanguage.googleapis.com/v1beta",
  deepseek: "https://api.deepseek.com",
} as const;

/** After a redirect `fetch` would repeat the headers that carry the key. */
const fetchWithoutRedirects: typeof fetch = (input, init) =>
  fetch(input, { ...init, redirect: "error" });

function telling(onStatus: ModelOptions["onStatus"], send: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await send(input, init);
    onStatus?.(response.status);
    return response;
  };
}

export async function createModel(
  { provider, model, apiKey, baseUrl }: LlmConnection,
  network: GuardedNetwork,
  { streamUsage, onStatus }: ModelOptions,
): Promise<Result<LanguageModel, LlmFailure>> {
  if (provider === "openai_compatible") {
    const checked = await network.checkBaseUrl(baseUrl ?? "");
    if (!checked.ok) return err({ code: "invalid_base_url" });

    const compatible = createOpenAICompatible({
      name: "openai-compatible",
      apiKey,
      baseURL: checked.value.baseUrl,
      fetch: telling(onStatus, network.createPinnedFetch(checked.value)),
      includeUsage: streamUsage,
    });
    return ok(compatible(model));
  }

  const send = telling(onStatus, fetchWithoutRedirects);
  const settings = { apiKey, baseURL: BASE_URLS[provider], fetch: send };
  switch (provider) {
    case "anthropic":
      return ok(createAnthropic(settings)(model));
    case "openai":
      return ok(createOpenAI(settings)(model));
    case "google":
      return ok(createGoogleGenerativeAI(settings)(model));
    case "deepseek":
      return ok(createDeepSeek(settings)(model));
  }
}

/** Only a complete answer tells that the model does not call tools. */
export function withoutToolCall(finishReason: FinishReason): LlmFailureCode {
  const complete = finishReason === "stop" || finishReason === "tool-calls";
  return complete ? "no_tool_support" : "unavailable";
}

export function failureOfError(error: Error, provider: AiProvider): LlmFailureCode {
  if (ToolChoiceViolationError.isInstance(error)) {
    return error.content.length > 0 ? withoutToolCall(error.finishReason) : "unavailable";
  }
  if (APICallError.isInstance(error)) {
    const { statusCode: status = 0, responseBody: body = "" } = error;
    return failureOfResponse({ provider, status, body });
  }
  if (StreamProviderError.isInstance(error)) {
    const { statusCode: status = null, type = "", code = "", message } = error;
    return failureOfStreamError({ provider, status, type, code: String(code), message });
  }
  return "unavailable";
}

/** Logs what identifies the failure. The error holds the request and the provider's text. */
export function logFailure(error: Error, provider: AiProvider): void {
  const answered = APICallError.isInstance(error) || StreamProviderError.isInstance(error);
  const status = answered ? (error.statusCode ?? null) : null;
  console.error("AI: the provider gave no useful answer", { provider, status, name: error.name });
}
