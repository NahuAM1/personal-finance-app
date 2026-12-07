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

/** The types of photo that every provider of the registry reads. */
export const PHOTO_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type PhotoMediaType = (typeof PHOTO_MEDIA_TYPES)[number];

export function isPhotoMediaType(value: string): value is PhotoMediaType {
  return PHOTO_MEDIA_TYPES.some((type) => type === value);
}

/**
 * A photo that the person sent, a JPEG unless it says another type, for the provider and
 * nobody else. Whatever writes a request as text (a log, an error, what is stored, what counts
 * its bytes) does not have it: the bytes are in no field, and its JSON says only what it is.
 */
export class PhotoPart {
  readonly type = "photo";
  readonly #bytes: Uint8Array;
  readonly #mediaType: PhotoMediaType;

  constructor(bytes: Uint8Array, mediaType: PhotoMediaType = "image/jpeg") {
    this.#bytes = bytes;
    this.#mediaType = mediaType;
  }

  bytes(): Uint8Array {
    return this.#bytes;
  }

  mediaType(): PhotoMediaType {
    return this.#mediaType;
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
