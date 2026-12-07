import { z } from "zod";

// What a chat request holds, in the shape that the AI SDK reads and writes, so a
// stored message goes back to the provider as it came. Plain JSON, no SDK types.

export const jsonObjectSchema = z.record(z.string(), z.json());
export type JsonValue = z.infer<ReturnType<typeof z.json>>;
export type JsonObject = z.infer<typeof jsonObjectSchema>;

/** Signatures and ids that only the provider that wrote them understands. */
export const providerOptionsSchema = z.record(z.string(), jsonObjectSchema);

export const textPartSchema = z.object({
  type: z.literal("text"),
  text: z.string(),
  providerOptions: providerOptionsSchema.exactOptional(),
});

export const reasoningPartSchema = z.object({
  type: z.literal("reasoning"),
  text: z.string(),
  providerOptions: providerOptionsSchema.exactOptional(),
});

export const toolCallPartSchema = z.object({
  type: z.literal("tool-call"),
  toolCallId: z.string(),
  toolName: z.string(),
  /** As the model wrote it: nothing has checked it yet. */
  input: z.json(),
  providerOptions: providerOptionsSchema.exactOptional(),
});

export const toolResultPartSchema = z.object({
  type: z.literal("tool-result"),
  toolCallId: z.string(),
  toolName: z.string(),
  output: z.object({ type: z.literal("json"), value: jsonObjectSchema }),
});

/** What one call to the model writes. */
export const assistantPartSchema = z.discriminatedUnion("type", [
  textPartSchema,
  reasoningPartSchema,
  toolCallPartSchema,
]);

export type TextPart = z.infer<typeof textPartSchema>;
export type ReasoningPart = z.infer<typeof reasoningPartSchema>;
export type ToolCallPart = z.infer<typeof toolCallPartSchema>;
export type ToolResultPart = z.infer<typeof toolResultPartSchema>;
export type AssistantPart = z.infer<typeof assistantPartSchema>;

export interface UserText {
  type: "text";
  text: string;
  /** Everything up to here is the same on the next request, so it can be cached. */
  endsStablePrefix?: true;
}

/**
 * A photo that the person sent, as a JPEG, for the provider and nobody else. Whatever writes
 * a request as text (a log, an error, what is stored, what counts its bytes) does not have it:
 * the bytes are in no field, and its JSON says only what it is.
 */
export class PhotoPart {
  readonly type = "photo";
  readonly #jpeg: Uint8Array;

  constructor(jpeg: Uint8Array) {
    this.#jpeg = jpeg;
  }

  bytes(): Uint8Array {
    return this.#jpeg;
  }

  toJSON(): { type: "photo" } {
    return { type: "photo" };
  }
}

export interface UserMessage {
  role: "user";
  content: UserText[];
  /** After the texts. */
  photos?: readonly PhotoPart[];
}

export interface AssistantMessage {
  role: "assistant";
  content: AssistantPart[];
}

export interface ToolMessage {
  role: "tool";
  content: ToolResultPart[];
}

/** There is no system role here: the system prompt travels apart, and only the app writes it. */
export type ChatMessage = UserMessage | AssistantMessage | ToolMessage;

/** How many photos some messages have. */
export function photosOf(messages: readonly ChatMessage[]): number {
  return messages.reduce(
    (total, message) => total + (message.role === "user" ? (message.photos?.length ?? 0) : 0),
    0,
  );
}
