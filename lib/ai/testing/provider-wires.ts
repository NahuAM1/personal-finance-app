import { z } from "zod";
import type { JsonValue } from "../chat-message";
import type { LlmConnection } from "../llm-port";
import type { AiProvider } from "../model-registry";

// For the tests: how each provider writes a stream, so that none of them reaches one.

export const KEY = 'sk-test-"quoted\\-0123456789-secret-cdef';
/** Every error holds it, so a leak of the provider's text shows up. */
export const PROVIDER_TEXT = "text-written-by-the-provider";
export const USAGE = { inputTokens: 100, outputTokens: 7, cachedInputTokens: 90 };
/** What the wires say of an answer that did not end. */
export const PARTIAL = { input: 100, output: 3 };

export type ErrorKind = "overloaded" | "key" | "credit" | "strange";
type Reason = "stop" | "tools" | "length" | "filter";

export interface Call {
  id: string;
  name: string;
  /** The JSON of the arguments, in pieces. */
  input: [string, string];
}

/** How a provider writes each thing in its stream. */
export interface Wire {
  connection: LlmConnection;
  url: string;
  start: () => string[];
  text: (text: string) => string[];
  /** The arguments arrive mixed, where the provider can do that. */
  calls: (calls: Call[]) => string[];
  /** What it took until then, without saying that the answer ended, where it can do that. */
  partial: () => string[];
  end: (reason: Reason) => string[];
  error: (kind: ErrorKind) => string[];
}

function connectTo(
  provider: AiProvider,
  model: string,
  baseUrl: string | null = null,
): LlmConnection {
  return { provider, model, apiKey: KEY, baseUrl };
}

export const data = (value: JsonValue): string => `data: ${JSON.stringify(value)}\n\n`;
export const named = (type: string, value: { [key: string]: JsonValue }): string =>
  `event: ${type}\n${data({ type, ...value })}`;

const CODES: { [kind in ErrorKind]: string } = {
  overloaded: "overloaded_error",
  key: "authentication_error",
  credit: "insufficient_quota",
  strange: "something_new",
};

function chatCompletions(
  connection: LlmConnection,
  url: string,
  cached: { [key: string]: JsonValue },
): Wire {
  const chunk = (delta: JsonValue, finish: string | null = null): string =>
    data({
      id: "chat_1",
      created: 1,
      model: "m",
      choices: [{ index: 0, delta, finish_reason: finish }],
    });
  const piece = (index: number, value: { [key: string]: JsonValue }): string =>
    chunk({ tool_calls: [{ index, ...value }] });
  const reasons = { stop: "stop", tools: "tool_calls", length: "length", filter: "content_filter" };

  return {
    connection,
    url,
    start: () => [chunk({ role: "assistant", content: "" })],
    text: (text) => [chunk({ content: text })],
    calls: (calls) => [
      ...calls.map(({ id, name, input }, index) =>
        piece(index, { id, type: "function", function: { name, arguments: input[0] } }),
      ),
      ...calls.map(({ input }, index) => piece(index, { function: { arguments: input[1] } })),
    ],
    partial: () => [
      data({
        id: "chat_1",
        created: 1,
        model: "m",
        choices: [],
        usage: {
          prompt_tokens: PARTIAL.input,
          completion_tokens: PARTIAL.output,
          total_tokens: PARTIAL.input + PARTIAL.output,
        },
      }),
    ],
    end: (reason) => [
      chunk({}, reasons[reason]),
      data({
        id: "chat_1",
        created: 1,
        model: "m",
        choices: [],
        usage: { prompt_tokens: 100, completion_tokens: 7, total_tokens: 107, ...cached },
      }),
      "data: [DONE]\n\n",
    ],
    error: (kind) => [
      data({ error: { message: `${PROVIDER_TEXT} ${KEY}`, type: CODES[kind], code: CODES[kind] } }),
    ],
  };
}

export const anthropic: Wire = {
  connection: connectTo("anthropic", "claude-sonnet-5-5"),
  url: "https://api.anthropic.com/v1/messages",
  start: () => [
    named("message_start", {
      message: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 90 },
      },
    }),
  ],
  text: (text) => [
    named("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
    named("content_block_delta", { index: 0, delta: { type: "text_delta", text } }),
    named("content_block_stop", { index: 0 }),
  ],
  calls: (calls) => {
    const blocks = calls.map((call, index) => ({ ...call, index: index + 1 }));
    return [
      ...blocks.map(({ id, name, index }) =>
        named("content_block_start", {
          index,
          content_block: { type: "tool_use", id, name, input: {} },
        }),
      ),
      ...[0, 1].flatMap((half) =>
        blocks.map(({ index, input }) =>
          named("content_block_delta", {
            index,
            delta: { type: "input_json_delta", partial_json: input[half] ?? "" },
          }),
        ),
      ),
      ...blocks.map(({ index }) => named("content_block_stop", { index })),
    ];
  },
  partial: () => [
    named("message_delta", {
      delta: { stop_reason: null, stop_sequence: null },
      usage: { output_tokens: PARTIAL.output },
    }),
    named("message_stop", {}),
  ],
  end: (reason) => [
    named("message_delta", {
      delta: {
        stop_reason: { stop: "end_turn", tools: "tool_use", length: "max_tokens", filter: "refusal" }[
          reason
        ],
        stop_sequence: null,
      },
      usage: { output_tokens: 7 },
    }),
    named("message_stop", {}),
  ],
  error: (kind) => [
    named("error", {
      error: {
        type: kind === "credit" ? "billing_error" : CODES[kind],
        message: `${PROVIDER_TEXT} ${KEY}`,
      },
    }),
  ],
};

export const openai: Wire = {
  connection: connectTo("openai", "gpt-6.2-sol"),
  url: "https://api.openai.com/v1/responses",
  start: () => [
    data({ type: "response.created", response: { id: "resp_1", created_at: 1, model: "gpt" } }),
  ],
  text: (text) => [
    data({
      type: "response.output_item.added",
      output_index: 0,
      item: { type: "message", id: "msg_1" },
    }),
    data({ type: "response.output_text.delta", item_id: "msg_1", delta: text }),
    data({
      type: "response.output_item.done",
      output_index: 0,
      item: { type: "message", id: "msg_1" },
    }),
  ],
  calls: (calls) => {
    const items = calls.map((call, index) => ({ ...call, index: index + 1, item: `fc_${index}` }));
    return [
      ...items.map(({ id, name, index, item }) =>
        data({
          type: "response.output_item.added",
          output_index: index,
          item: { type: "function_call", id: item, call_id: id, name, arguments: "" },
        }),
      ),
      ...[0, 1].flatMap((half) =>
        items.map(({ index, item, input }) =>
          data({
            type: "response.function_call_arguments.delta",
            item_id: item,
            output_index: index,
            delta: input[half] ?? "",
          }),
        ),
      ),
      ...items.map(({ id, name, index, item, input }) =>
        data({
          type: "response.output_item.done",
          output_index: index,
          item: {
            type: "function_call",
            id: item,
            call_id: id,
            name,
            arguments: input.join(""),
            status: "completed",
          },
        }),
      ),
    ];
  },
  partial: () => [
    data({
      type: "response.in_progress",
      response: { usage: { input_tokens: PARTIAL.input, output_tokens: PARTIAL.output } },
    }),
  ],
  end: (reason) => {
    const reasons = { stop: null, tools: null, length: "max_output_tokens", filter: "content_filter" };
    const why = reasons[reason];
    return [
      data({
        type: why ? "response.incomplete" : "response.completed",
        response: {
          incomplete_details: why ? { reason: why } : null,
          usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 90 }, output_tokens: 7 },
        },
      }),
    ];
  },
  error: (kind) => [
    data({
      type: "error",
      sequence_number: 9,
      error: {
        type: kind === "key" ? "authentication_error" : "server_error",
        code: kind === "key" ? "invalid_api_key" : CODES[kind],
        message: `${PROVIDER_TEXT} ${KEY}`,
      },
    }),
  ],
};

export const google: Wire = {
  connection: connectTo("google", "gemini-4-hydrogen"),
  url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:streamGenerateContent?alt=sse",
  start: () => [],
  text: (text) => [data({ candidates: [{ content: { role: "model", parts: [{ text }] } }] })],
  calls: (calls) => [
    data({
      candidates: [
        {
          content: {
            role: "model",
            parts: calls.map(({ name, input }) => ({
              functionCall: { name, args: z.json().parse(JSON.parse(input.join(""))) },
              thoughtSignature: "signature",
            })),
          },
        },
      ],
    }),
  ],
  partial: () => [
    data({
      candidates: [{ content: { role: "model", parts: [{ text: " y" }] } }],
      usageMetadata: {
        promptTokenCount: PARTIAL.input,
        candidatesTokenCount: PARTIAL.output,
        totalTokenCount: PARTIAL.input + PARTIAL.output,
      },
    }),
  ],
  end: (reason) => [
    data({
      candidates: [
        {
          content: { role: "model", parts: [] },
          finishReason: { stop: "STOP", tools: "STOP", length: "MAX_TOKENS", filter: "SAFETY" }[
            reason
          ],
        },
      ],
      usageMetadata: {
        promptTokenCount: 100,
        cachedContentTokenCount: 90,
        candidatesTokenCount: 7,
        totalTokenCount: 107,
      },
    }),
  ],
  error: (kind) => [
    data({
      error: {
        code: { overloaded: 503, key: 401, credit: 429, strange: 418 }[kind],
        status: {
          overloaded: "UNAVAILABLE",
          key: "UNAUTHENTICATED",
          credit: "RESOURCE_EXHAUSTED",
          strange: "ODD",
        }[kind],
        message: kind === "credit" ? "You exceeded your current quota" : `${PROVIDER_TEXT} ${KEY}`,
      },
    }),
  ],
};

export const deepseek = chatCompletions(
  connectTo("deepseek", "deepseek-flash"),
  "https://api.deepseek.com/chat/completions",
  { prompt_cache_hit_tokens: 90, prompt_cache_miss_tokens: 10 },
);

export const compatible = chatCompletions(
  connectTo("openai_compatible", "acme/llm", "https://api.example.com/openai/v1"),
  "https://api.example.com/openai/v1/chat/completions",
  { prompt_tokens_details: { cached_tokens: 90 } },
);

export const WIRES: Wire[] = [anthropic, openai, google, deepseek, compatible];

const encoder = new TextEncoder();

export type End = "close" | "drop" | "hang";

/** An answer in events. After them it ends, the connection drops, or nothing else comes. */
export function sse(events: string[], end: End, signal: AbortSignal | null): Response {
  const left = events.map((event) => encoder.encode(event));
  const body = new ReadableStream<Uint8Array>({
    start(controller): void {
      signal?.addEventListener("abort", () => controller.error(signal.reason));
    },
    async pull(controller): Promise<void> {
      const next = left.shift();
      if (next) controller.enqueue(next);
      else if (end === "close") controller.close();
      else if (end === "drop") controller.error(new TypeError(`terminated ${PROVIDER_TEXT} ${KEY}`));
      else await new Promise<void>(() => {});
    },
  });
  return new Response(body, {
    headers: { "content-type": "text/event-stream", "x-request-id": PROVIDER_TEXT },
  });
}
