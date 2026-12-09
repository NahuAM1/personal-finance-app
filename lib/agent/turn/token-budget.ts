import { z } from "zod";
import { photosOf } from "@/lib/ai/chat-message";
import type { ChatMessage, JsonObject, JsonValue, ToolResultPart } from "@/lib/ai/chat-message";
import type { ChatTool } from "@/lib/ai/llm-port";
import { MOST_PHOTO_TOKENS } from "@/lib/ai/model-registry";

// Ported from AUREN's src/modules/conversation/token-budget.ts.
// What a request may take: it is the person's own money, on every message.

/** Where the conversation is cut, for the first request of a turn. */
export const CONTEXT_TOKENS = 24_000;
/** No request of a turn goes over it, with what the model wrote and what its tools answered. */
export const REQUEST_TOKENS = 48_000;
/**
 * The same, of a turn that the app pays. Its meter refuses what is over, so that a use never
 * costs more than what was reserved for it: here it is cut to fit instead.
 */
export const APP_REQUEST_TOKENS = 30_000;
/** What one tool may answer. */
const RESULT_TOKENS = 4000;

const encoder = new TextEncoder();

/** Without the tokenizer of each model: rough, and rather high. */
export function estimateTokens(text: string): number {
  return Math.ceil(encoder.encode(text).length / 3);
}

export function tokensOfTools(tools: readonly ChatTool[]): number {
  const texts = tools.map(({ name, description, inputSchema }) => [
    name,
    description,
    JSON.stringify(z.toJSONSchema(inputSchema, { io: "input" })),
  ]);
  return estimateTokens(texts.flat().join("\n"));
}

/** A photo is the most that one may take, whoever the provider is. */
export function tokensOfMessages(messages: readonly ChatMessage[]): number {
  return messages.reduce(
    (total, message) => total + estimateTokens(JSON.stringify(message)),
    photosOf(messages) * MOST_PHOTO_TOKENS,
  );
}

function isObject(value: JsonValue): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only the ids of what a tool wrote, so that the model can still correct it. */
function onlyIds(value: JsonObject): JsonObject {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]): [string, JsonValue][] =>
      isObject(item) && typeof item.id === "string" ? [[key, { id: item.id }]] : [],
    ),
  );
}

/** Whether it worked, and on what. */
function shorten(part: ToolResultPart): ToolResultPart {
  const { ok = null, error = null } = part.output.value;
  const value = {
    ok,
    ...(error === null ? {} : { error }),
    ...onlyIds(part.output.value),
    truncated: true,
  };
  return { ...part, output: { type: "json", value } };
}

function tokensOfResult(part: ToolResultPart): number {
  return estimateTokens(`${JSON.stringify(part)},`);
}

/**
 * The results of a step in those tokens: whole from the first one while they fit, and
 * the rest short. Null: they do not fit even short.
 */
export function fitResults(results: ToolResultPart[], tokens: number): ToolResultPart[] | null {
  const short = results.map(shorten);
  const around = tokensOfMessages([{ role: "tool", content: [] }]);
  let total = short.reduce((sum, part) => sum + tokensOfResult(part), around);
  if (total > tokens) return null;

  return results.map((part, index) => {
    const cut = short[index] ?? part;
    const size = tokensOfResult(part);
    const grown = total + size - tokensOfResult(cut);
    if (size > RESULT_TOKENS || grown > tokens) return cut;
    total = grown;
    return part;
  });
}
