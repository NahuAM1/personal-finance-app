import "server-only";
import { APICallError, jsonSchema, streamText, tool, zodSchema } from "ai";
import type {
  FilePart as FileContent,
  FinishReason,
  LanguageModelUsage,
  ModelMessage,
  ProviderMetadata,
  TextPart as TextContent,
  TextStreamPart,
  ToolSet,
} from "ai";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import { createModel, failureOfError, logFailure } from "./ai-sdk-model";
import type { GuardedNetwork } from "./ai-sdk-model";
import { assistantPartSchema, providerOptionsSchema } from "./chat-message";
import type { AssistantPart, ChatMessage, ReasoningPart, TextPart } from "./chat-message";
import type { AiProvider } from "./model-registry";
import type {
  ChatFinish,
  ChatRequest,
  ChatStep,
  ChatStepFailure,
  ChatTool,
  LlmConnection,
  LlmUsage,
} from "./llm-port";
import { createTextMask, maskJson } from "./secret-mask";

interface StepOptions {
  connection: LlmConnection;
  network: GuardedNetwork;
  request: ChatRequest;
  signal: AbortSignal;
  onText: (text: string) => void;
}

type StreamPart = TextStreamPart<ToolSet>;

/** Until the first piece of the answer: some models reason for a while. */
const FIRST_PART_MS = 60_000;
/** Between one piece of the answer and the next. */
const NEXT_PART_MS = 45_000;
const STEP_MS = 120_000;

/** Replies are short: the rest is room for the reasoning and the tools. */
export const MAX_OUTPUT_TOKENS = 8192;
/** An unknown model may have a small limit, and refuse a larger one. */
const COMPATIBLE_MAX_OUTPUT_TOKENS = 4096;

// The other providers cache on their own when the start of the request is the same.
const CACHE_MARKER = { anthropic: { cacheControl: { type: "ephemeral" } } };
/** What writing its cache costs over the price of the input, where the marker is sent. */
export const CACHE_WRITE_SURCHARGE: Readonly<Partial<Record<AiProvider, number>>> = {
  anthropic: 0.25,
};

const tokensSchema = z.int().min(0).max(100_000_000);
const usageSchema = z.object({
  inputTokens: tokensSchema,
  outputTokens: tokensSchema,
  inputTokenDetails: z.object({ cacheReadTokens: tokensSchema.optional() }),
});

const partsSchema = z.array(assistantPartSchema);

function toModelMessage(message: ChatMessage): ModelMessage {
  switch (message.role) {
    case "user":
      return {
        role: "user",
        content: [
          ...message.content.map(
            ({ text, endsStablePrefix }): TextContent => ({
              type: "text",
              text,
              ...(endsStablePrefix ? { providerOptions: CACHE_MARKER } : {}),
            }),
          ),
          ...(message.photos ?? []).map(
            (photo): FileContent => ({ type: "file", mediaType: photo.mediaType(), data: photo.bytes() }),
          ),
        ],
      };
    case "assistant":
      return { role: "assistant", content: message.content };
    case "tool":
      return { role: "tool", content: message.content };
    default:
      throw new TypeError("Only the app writes the system prompt");
  }
}

/** Only the JSON schema: the SDK must not check what the model wrote, nor change it. */
function toToolSet(tools: readonly ChatTool[]): ToolSet {
  return Object.fromEntries(
    tools.map(({ name, description, inputSchema }) => [
      name,
      tool({
        description,
        inputSchema: jsonSchema(zodSchema(inputSchema).jsonSchema),
      }),
    ]),
  );
}

/** Null: the provider did not say it, or it makes no sense. */
export function usageOf(usage: LanguageModelUsage): LlmUsage | null {
  const parsed = usageSchema.safeParse(usage);
  if (!parsed.success) return null;

  const { inputTokens, outputTokens, inputTokenDetails } = parsed.data;
  const cachedInputTokens = Math.min(inputTokenDetails.cacheReadTokens ?? 0, inputTokens);
  return { inputTokens, outputTokens, cachedInputTokens };
}

function finishOf(reason: FinishReason, hasRawReason: boolean): ChatFinish | null {
  switch (reason) {
    case "stop":
    case "tool-calls":
      return "complete";
    case "length":
      return "length";
    case "content-filter":
      return "filtered";
    case "other":
      // A reason that the SDK does not know is still the end of the answer.
      return hasRawReason ? "complete" : null;
    default:
      return null;
  }
}

function optionsOf(metadata: ProviderMetadata | null): Pick<AssistantPart, "providerOptions"> {
  if (!metadata) return {};
  return { providerOptions: providerOptionsSchema.parse(JSON.parse(JSON.stringify(metadata))) };
}

/** Puts together what the stream says. */
class StepCollector {
  usage: LlmUsage | null = null;
  finish: ChatFinish | null = null;
  error: Error | null = null;
  /** The HTTP status of the provider. Null: it did not answer. */
  status: number | null = null;
  /** How many messages began, where the provider says it. One answer has one. */
  private messages = 0;
  private readonly parts: AssistantPart[] = [];
  private readonly openTexts = new Map<string, TextPart>();
  private readonly openReasonings = new Map<string, ReasoningPart>();

  /**
   * Whether the usage is all that the answer took. Some providers report it from the first
   * piece, so it is not when the answer did not end; and of several messages, it is only
   * that of the last one that did.
   */
  get hasAllUsage(): boolean {
    return this.finish !== null && this.messages <= 1;
  }

  add(part: StreamPart): void {
    switch (part.type) {
      case "text-start": {
        const text: TextPart = { type: "text", text: "" };
        this.parts.push(Object.assign(text, optionsOf(part.providerMetadata ?? null)));
        this.openTexts.set(part.id, text);
        return;
      }
      case "reasoning-start": {
        const reasoning: ReasoningPart = { type: "reasoning", text: "" };
        this.parts.push(Object.assign(reasoning, optionsOf(part.providerMetadata ?? null)));
        this.openReasonings.set(part.id, reasoning);
        return;
      }
      case "text-delta":
      case "reasoning-delta": {
        const open = part.type === "text-delta" ? this.openTexts : this.openReasonings;
        const target = open.get(part.id);
        if (!target) return;
        target.text += part.text;
        Object.assign(target, optionsOf(part.providerMetadata ?? null));
        return;
      }
      case "text-end":
      case "reasoning-end": {
        const open = part.type === "text-end" ? this.openTexts : this.openReasonings;
        const target = open.get(part.id);
        if (target) Object.assign(target, optionsOf(part.providerMetadata ?? null));
        return;
      }
      case "tool-call":
        this.parts.push({
          type: "tool-call",
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          input: z.json().parse(part.input),
          ...optionsOf(part.providerMetadata ?? null),
        });
        return;
      case "custom":
        if (part.kind === "anthropic.message_start") this.messages += 1;
        return;
      case "finish-step":
        this.usage = usageOf(part.usage);
        this.finish = finishOf(part.finishReason, Boolean(part.rawFinishReason));
        return;
      case "error":
        this.error ??= part.error instanceof Error ? part.error : new Error("Not an error");
        return;
    }
  }

  /** Without the key, nor the parts that say nothing. */
  content(secret: string, keep: (part: AssistantPart) => boolean): AssistantPart[] {
    const parts = this.parts.filter((part) => {
      const saysSomething = part.type === "tool-call" || part.text !== "" || part.providerOptions;
      return saysSomething && keep(part);
    });
    return partsSchema.parse(JSON.parse(maskJson(JSON.stringify(parts), secret)));
  }
}

/** Gives up on an answer that stops moving. */
class Watchdog {
  private readonly controller = new AbortController();
  private readonly total = setTimeout(() => this.controller.abort(), STEP_MS);
  private next = setTimeout(() => this.controller.abort(), FIRST_PART_MS);

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  moved(): void {
    clearTimeout(this.next);
    this.next = setTimeout(() => this.controller.abort(), NEXT_PART_MS);
  }

  stop(): void {
    clearTimeout(this.total);
    clearTimeout(this.next);
  }
}

/** Whether the model is working. Some servers send empty pieces all the time. */
function isProgress(part: StreamPart): boolean {
  switch (part.type) {
    case "text-delta":
    case "reasoning-delta":
      return part.text !== "";
    case "tool-input-delta":
      return part.delta !== "";
    case "tool-call":
      return true;
    default:
      return false;
  }
}

/** Null: the caller gave up first. Finding a host may take long, and takes no signal. */
async function beforeAbort<T extends object>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T | null> {
  if (signal.aborted) return null;
  const { promise: aborted, resolve } = Promise.withResolvers<null>();
  signal.addEventListener("abort", () => resolve(null), { once: true });
  return Promise.race([promise, aborted]);
}

/** Whether no model got the request. The other statuses, as that of a timeout, do not tell. */
function saysRefused(status: number): boolean {
  if (status === 503 || status === 529) return true;
  return status >= 400 && status < 500 && status !== 408 && status !== 499;
}

/** Whether a compatible provider does not know how to give the usage of a stream. */
function refusesStreamUsage(error: Error | null): boolean {
  return (
    APICallError.isInstance(error) &&
    (error.statusCode === 400 || error.statusCode === 422) &&
    (error.responseBody ?? "").includes("stream_options")
  );
}

async function attempt(
  { connection, network, request, signal, onText }: StepOptions,
  streamUsage: boolean,
): Promise<Result<StepCollector, ChatStepFailure>> {
  const step = new StepCollector();
  const watchdog = new Watchdog();
  const mask = createTextMask(connection.apiKey);
  const say = (text: string): void => {
    if (text === "") return;
    try {
      onText(text);
    } catch {
      // Whoever listens may be gone. The answer goes on: it is stored at the end.
    }
  };

  try {
    const abortSignal = AbortSignal.any([signal, watchdog.signal]);
    const onStatus = (status: number): void => {
      step.status = status;
    };
    const creating = createModel(connection, network, { streamUsage, onStatus });
    const model = await beforeAbort(creating, abortSignal);
    if (!model) return ok(step);
    if (!model.ok) return err({ code: model.error.code, parts: [], usage: null });

    const compatible = connection.provider === "openai_compatible";
    const { stream } = streamText({
      model: model.value,
      instructions: { role: "system", content: request.system, providerOptions: CACHE_MARKER },
      messages: request.messages.map(toModelMessage),
      tools: toToolSet(request.tools),
      // Without it, the model chooses: the agent's turns.
      toolChoice: request.toolChoice,
      maxOutputTokens: compatible ? COMPATIBLE_MAX_OUTPUT_TOKENS : MAX_OUTPUT_TOKENS,
      // Health data does not stay at OpenAI, and a summary needs a verified organization.
      providerOptions: { openai: { store: false, reasoningSummary: null } },
      maxRetries: 0,
      abortSignal,
      telemetry: { isEnabled: false },
      onWarning: () => {},
      onError: () => {},
    });

    for await (const part of stream) {
      if (isProgress(part)) watchdog.moved();
      step.add(part);
      if (part.type === "text-delta") say(mask.push(part.text));
      if (part.type === "text-end") say(mask.end());
    }
  } catch (error) {
    step.error ??= error instanceof Error ? error : new Error("Not an error");
  } finally {
    watchdog.stop();
    say(mask.end());
  }
  return ok(step);
}

const everything = (): boolean => true;
const isNotToolCall = ({ type }: AssistantPart): boolean => type !== "tool-call";

/** See `LlmPort.streamChat`. */
export async function streamChatStep(
  options: StepOptions,
): Promise<Result<ChatStep, ChatStepFailure>> {
  const { connection, signal } = options;
  const { provider, apiKey } = connection;
  if (signal.aborted) return err({ code: "aborted", parts: [], usage: null });

  let attempted = await attempt(options, true);
  if (attempted.ok && refusesStreamUsage(attempted.value.error) && !signal.aborted) {
    attempted = await attempt(options, false);
  }
  if (!attempted.ok) return attempted;

  const step = attempted.value;
  const { usage, finish, hasAllUsage } = step;
  if (finish && !step.error && !signal.aborted) {
    const keep = finish === "complete" ? everything : isNotToolCall;
    return ok({ parts: step.content(apiKey, keep), finish, usage: hasAllUsage ? usage : null });
  }

  const failure: ChatStepFailure = {
    code: "aborted",
    parts: step.content(apiKey, isNotToolCall),
    usage,
  };
  if (hasAllUsage) failure.ended = true;
  if (signal.aborted) return err(failure);

  const error = step.error ?? new Error("The answer stopped halfway");
  failure.code = failureOfError(error, provider);
  if (failure.code === "unavailable") logFailure(error, provider);
  if (step.status !== null && saysRefused(step.status)) failure.refused = true;
  return err(failure);
}
