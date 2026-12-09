import type { ZodType } from "zod";
import type { Result } from "@/lib/result";
import type { AssistantPart, ChatMessage } from "./chat-message";
import type { AiProvider } from "./model-registry";

/** What one request needs. The key is the decrypted one: it must not be logged. */
export interface LlmConnection {
  provider: AiProvider;
  model: string;
  apiKey: string;
  /** For `openai_compatible` only, null for the rest. */
  baseUrl: string | null;
  /** Who pays for it, when it is not the person. */
  paidBy?: "app";
}

export type LlmFailureCode =
  /** The provider does not accept the key. */
  | "rejected_key"
  /** The account has no credit, or used up its quota. */
  | "no_credit"
  /** The model does not exist, or the key cannot use it. */
  | "model_unavailable"
  /** The model answers without calling tools. */
  | "no_tool_support"
  /** No answer in time, an overload, or an answer that says nothing about the key. */
  | "unavailable"
  /** The base URL is not allowed, or is not the API. */
  | "invalid_base_url";

export interface LlmFailure {
  code: LlmFailureCode;
}

export interface ChatTool {
  name: string;
  description: string;
  inputSchema: ZodType;
}

/** The model must call this tool of the request, and no other. */
export interface ForcedTool {
  type: "tool";
  toolName: string;
}

export interface ChatRequest {
  system: string;
  tools: readonly ChatTool[];
  messages: readonly ChatMessage[];
  /** Without it, the model chooses whether to call a tool, and which. */
  toolChoice?: ForcedTool;
}

export interface LlmUsage {
  /** All of the input, the cached part too. */
  inputTokens: number;
  outputTokens: number;
  /** The part of the input that the provider read from its cache. */
  cachedInputTokens: number;
}

export type ChatFinish =
  /** The answer is complete. With tool calls, they wait for their results. */
  | "complete"
  /** The limit of tokens cut the answer. Its tool calls are left out. */
  | "length"
  /** The provider refused to go on. Its tool calls are left out. */
  | "filtered";

/** One call to the model. */
export interface ChatStep {
  parts: AssistantPart[];
  finish: ChatFinish;
  /** Null: the provider did not report it, or not all of it. */
  usage: LlmUsage | null;
}

export interface ChatStepFailure {
  /** `aborted`: the caller gave up. */
  code: LlmFailureCode | "aborted";
  /** What arrived before it failed. Tool calls are left out: they may be cut. */
  parts: AssistantPart[];
  /** What the provider reported until then: it may be less than what the answer took. */
  usage: LlmUsage | null;
  /** The answer had ended, so that its usage is all that it took. */
  ended?: true;
  /** The provider answered that it did not take the request: no model got it. */
  refused?: true;
}

/**
 * How the app talks to a model. It never throws, nor gives back the key or the text of
 * the provider's errors.
 */
export interface LlmPort {
  /**
   * Makes the model call a tool that does nothing, with one request. What it took goes
   * to `onUsage`, when the provider says it.
   */
  probeToolCall(
    connection: LlmConnection,
    signal: AbortSignal,
    onUsage: (usage: LlmUsage) => void,
  ): Promise<Result<"tool_called", LlmFailure>>;

  /**
   * One call to the model, whose text goes to `onText` as it arrives. The caller
   * runs the tools that it asks for, and calls again with their results.
   */
  streamChat(
    connection: LlmConnection,
    request: ChatRequest,
    signal: AbortSignal,
    onText: (text: string) => void,
  ): Promise<Result<ChatStep, ChatStepFailure>>;
}
