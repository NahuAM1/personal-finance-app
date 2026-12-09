import { z } from "zod";
import {
  reasoningPartSchema,
  textPartSchema,
  toolCallPartSchema,
  toolResultPartSchema,
} from "@/lib/ai/chat-message";
import type { AssistantMessage, JsonObject, JsonValue, ToolMessage } from "@/lib/ai/chat-message";

// Ported from AUREN's src/modules/conversation/message-parts.ts, without the photos: this
// agent takes none (the receipt scan is a feature of its own).
//
// What `messages.parts` holds. The message of the assistant has those of all the steps
// of its turn, in order, with the results of the tools of each one.

/** The limit of the database, which measures the text of the `jsonb`. */
export const MAX_PARTS_BYTES = 64 * 1024;
/** Each character takes three bytes at most, once the control characters are out. */
const MAX_TEXT_LENGTH = 20_000;
const MAX_DEPTH = 20;

export const messagePartsSchema = z.array(
  z.discriminatedUnion("type", [
    textPartSchema,
    reasoningPartSchema,
    toolCallPartSchema,
    toolResultPartSchema,
  ]),
);

export type MessagePart = z.infer<typeof messagePartsSchema>[number];

/** Postgres refuses these in `jsonb`. */
function storableText(text: string): string {
  return text.replaceAll("\u0000", "").toWellFormed();
}

/** Postgres writes the numbers in full: 1e300 would take three hundred characters. */
function isStorableNumber(value: number): boolean {
  const size = Math.abs(value);
  return size === 0 || (size >= 1e-9 && size <= 1e15);
}

function storable(value: JsonValue, depth = 0): JsonValue {
  if (typeof value === "string") return storableText(value);
  if (typeof value === "number") return isStorableNumber(value) ? value : null;
  if (value === null || typeof value === "boolean") return value;
  if (depth >= MAX_DEPTH) return null;
  if (Array.isArray(value)) return value.map((item) => storable(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [storableText(key), storable(item, depth + 1)]),
  );
}

const encoder = new TextEncoder();

function textBytes(text: string): number {
  return encoder.encode(JSON.stringify(text)).length;
}

/** JSON writes 1e-9 in four characters, and Postgres 0.000000001 in eleven. */
function numberBytes(value: number): number {
  const [mantissa = "", exponent = "0"] = String(value).split("e-");
  if (exponent === "0") return mantissa.length;
  const sign = value < 0 ? 1 : 0;
  const digits = mantissa.replace(/[-.]/g, "").length;
  // "0." and as many zeros as the exponent, less one.
  return sign + 1 + Number(exponent) + digits;
}

/** What Postgres writes for it: a space after each colon and comma, and the numbers in full. */
function storedBytes(value: JsonValue): number {
  if (typeof value === "string") return textBytes(value);
  if (typeof value === "number") return numberBytes(value);
  if (value === null || typeof value === "boolean") return String(value).length;

  const sizes = Array.isArray(value)
    ? value.map(storedBytes)
    : Object.entries(value).map(([key, item]) => textBytes(key) + 2 + storedBytes(item));
  const separators = 2 * Math.max(sizes.length - 1, 0);
  return 2 + separators + sizes.reduce((sum, size) => sum + size, 0);
}

function fits(parts: MessagePart[]): boolean {
  return storedBytes(z.json().parse(parts)) <= MAX_PARTS_BYTES;
}

/** What the person reads. */
export function textOf(parts: readonly MessagePart[]): string {
  return parts
    .flatMap((part) => (part.type === "text" && part.text.trim() !== "" ? [part.text] : []))
    .join("\n\n");
}

/**
 * What the database takes. Too long, it loses the reasoning; still too long, all but the
 * text. `hide` takes the JSON after the characters that the database refuses are out.
 */
export function fitParts(
  parts: MessagePart[],
  hide: (json: string) => string = (json) => json,
): MessagePart[] {
  const hidden = (value: JsonValue): MessagePart[] =>
    messagePartsSchema.parse(JSON.parse(hide(JSON.stringify(value))));

  const clean = hidden(storable(z.json().parse(parts)));
  if (fits(clean)) return clean;

  const withoutReasoning = clean.filter(({ type }) => type !== "reasoning");
  if (fits(withoutReasoning)) return withoutReasoning;

  const visible = textOf(clean).replace(/(?![\n\t])\p{Cc}/gu, "");
  const [whole] = hidden([{ type: "text", text: visible }]);
  const text = whole?.type === "text" ? whole.text : "";
  return [{ type: "text", text: text.slice(0, MAX_TEXT_LENGTH).toWellFormed() }];
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const CALL_ID_LENGTH = 9;

/** 53 bits of a text (cyrb53). It tells texts apart; it keeps no secret. */
function hash(text: string): number {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    high = Math.imul(high ^ unit, 2654435761);
    low = Math.imul(low ^ unit, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return 4294967296 * (2097151 & low) + (high >>> 0);
}

function callIdOf(text: string): string {
  let left = hash(text);
  let id = "";
  while (id.length < CALL_ID_LENGTH) {
    id += LETTERS[left % LETTERS.length];
    left = Math.floor(left / LETTERS.length);
  }
  return id;
}

/** Gives an id for a text. */
export type CallIds = (text: string) => string;

/**
 * Ids for the calls of the tools: nine letters and numbers, which is what the strictest
 * API takes. The same text gives the same one, but none is given twice.
 */
export function createCallIds(used: Set<string> = new Set()): CallIds {
  return (text) => {
    let id = callIdOf(text);
    for (let attempt = 1; used.has(id); attempt += 1) id = callIdOf(`${text}\n${attempt}`);
    used.add(id);
    return id;
  };
}

/** A provider refuses the arguments of a call that are not an object. */
export function callInput(input: JsonValue): JsonObject {
  return typeof input === "object" && input !== null && !Array.isArray(input) ? input : {};
}

/** The calls that have a result after them, with the index of each one in `parts`. */
function pairsOf(parts: readonly MessagePart[]): Map<number, number> {
  const pairs = new Map<number, number>();
  const waiting = new Map<string, number[]>();
  for (const [index, part] of parts.entries()) {
    if (part.type === "tool-call") {
      waiting.set(part.toolCallId, [...(waiting.get(part.toolCallId) ?? []), index]);
    }
    if (part.type === "tool-result") {
      const call = waiting.get(part.toolCallId)?.shift() ?? null;
      if (call !== null) pairs.set(call, index);
    }
  }
  return pairs;
}

/**
 * The messages of an earlier turn, for the next request. Without the reasoning and the
 * signatures: they are only needed inside their turn, and the person may have changed
 * to another provider. The calls get the ids of `ids`, when there is one.
 */
export function toChatMessages(
  parts: readonly MessagePart[],
  ids: CallIds = (id) => id,
): (AssistantMessage | ToolMessage)[] {
  const pairs = pairsOf(parts);
  const idOfResult = new Map<number, string>();
  const messages: (AssistantMessage | ToolMessage)[] = [];

  const assistant = (): AssistantMessage => {
    const last = messages.at(-1);
    if (last?.role === "assistant") return last;
    const next: AssistantMessage = { role: "assistant", content: [] };
    messages.push(next);
    return next;
  };
  const tools = (): ToolMessage => {
    const last = messages.at(-1);
    if (last?.role === "tool") return last;
    const next: ToolMessage = { role: "tool", content: [] };
    messages.push(next);
    return next;
  };

  for (const [index, part] of parts.entries()) {
    switch (part.type) {
      case "text":
        if (part.text.trim() !== "") assistant().content.push({ type: "text", text: part.text });
        break;
      case "tool-call": {
        const result = pairs.get(index) ?? null;
        if (result === null) break;
        const toolCallId = ids(part.toolCallId);
        idOfResult.set(result, toolCallId);
        const { type, toolName, input } = part;
        assistant().content.push({ type, toolCallId, toolName, input: callInput(input) });
        break;
      }
      case "tool-result": {
        const toolCallId = idOfResult.get(index);
        if (toolCallId !== undefined) tools().content.push({ ...part, toolCallId });
        break;
      }
      case "reasoning":
        break;
    }
  }
  return messages;
}
