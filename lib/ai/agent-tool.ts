import { z } from "zod";
import { err } from "@/lib/result";
import type { Failure, Result } from "@/lib/result";
import type { JsonObject, JsonValue } from "./chat-message";
import type { ChatTool } from "./llm-port";

/** Whose turn it is. It comes from the signed-in person, never from the model. */
export interface ToolSession {
  userId: string;
  timeZone: string;
  /** One for the whole turn, so that a turn that crosses midnight has one today. */
  now: Date;
  /** The message that asked for what the tools do. */
  messageId: string;
  /** From the profile. It decides which weights are safe. */
  heightCm: number | null;
  /** The person sent a photo in this conversation. Without it, they did not. */
  hasPhotos?: boolean;
}

/** Why a tool did nothing, for the model to tell the person or to try again. */
export interface ToolError {
  code:
    | "invalid_input"
    | "missing_data"
    | "implausible"
    | "future"
    | "too_old"
    | "not_found"
    | "wrong_type"
    | "limit_reached"
    | "unsafe_goal"
    | "unavailable";
  message: string;
}

export interface AgentTool extends ChatTool {
  /** Takes what the model wrote. It never throws: the answer goes back to the model. */
  run(input: JsonValue, session: ToolSession): Promise<JsonObject>;
}

interface ToolDefinition<Schema extends z.ZodType> {
  name: string;
  description: string;
  inputSchema: Schema;
  handle(input: z.output<Schema>, session: ToolSession): Promise<Result<JsonObject, ToolError>>;
}

const MAX_ISSUES = 5;
const MAX_ISSUE_LENGTH = 100;

function describeIssues({ issues }: z.ZodError): string {
  return issues
    .slice(0, MAX_ISSUES)
    .map(({ path, message }) => `${path.join(".") || "input"}: ${message}`)
    .map((text) => text.slice(0, MAX_ISSUE_LENGTH))
    .join("; ");
}

function refusal({ code, message }: ToolError): JsonObject {
  return { ok: false, error: code, message };
}

/** A tool whose handler only sees input that passed its schema. */
export function defineTool<Schema extends z.ZodType>({
  name,
  description,
  inputSchema,
  handle,
}: ToolDefinition<Schema>): AgentTool {
  return {
    name,
    description,
    inputSchema,
    async run(input, session): Promise<JsonObject> {
      const parsed = inputSchema.safeParse(input);
      if (!parsed.success) {
        return refusal({ code: "invalid_input", message: describeIssues(parsed.error) });
      }

      try {
        const outcome = await handle(parsed.data, session);
        return outcome.ok ? { ok: true, ...outcome.value } : refusal(outcome.error);
      } catch (error) {
        // The error may hold data of the person.
        const reason = error instanceof Error ? error.name : "unknown";
        console.error("Conversation: a tool broke", { tool: name, reason });
        return refusal(unavailable().error);
      }
    },
  };
}

/** What a tool answers when the storage does not. */
export function unavailable(): Failure<ToolError> {
  return err({ code: "unavailable", message: "It could not be saved or read. Nothing changed." });
}

/** One line, without the characters that hide or reorder what people read. */
function cleanLine(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/[\p{Cf}\p{Co}\p{Cs}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A field that the model may leave out or write as null. */
export function maybe<Schema extends z.ZodType>(
  schema: Schema,
): z.ZodType<z.output<Schema> | null> {
  return schema.nullish().transform((value) => value ?? null);
}

/** A line that the model writes and people read. */
export function lineOfText(max: number): z.ZodType<string, string> {
  return z
    .string()
    // Not the limit of the line, which has spaces to lose.
    .max(max * 4)
    .transform(cleanLine)
    .pipe(z.string().min(1).max(max));
}
