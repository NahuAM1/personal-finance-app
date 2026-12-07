import "server-only";
import type { ZodType } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { AppAiRefusal, AppAiUse, AppAiUseKind } from "../app-ai-use";
import type { ChatMessage, JsonValue, ToolCallPart } from "../chat-message";
import type {
  ChatRequest,
  ChatStep,
  ChatStepFailure,
  LlmConnection,
  LlmFailureCode,
  LlmPort,
} from "../llm-port";
import { withAi } from "../person-ai";
import type { AiPerson, PersonAi, PhotoAiFailure } from "../person-ai";
import type { StoredKey } from "../stored-key";
import { usageRecordOf } from "./usage-record";
import type { UsageOutcome, UsageRecord } from "./usage-record";

// What every feature of the app with an AI does, as the agent will: it asks person-ai for the
// person's AI, makes one call through `LlmPort` that must answer by calling its only tool,
// reads that tool's arguments with zod, and records the call in ai_usage. It never throws.

/** The features besides the chat. */
export type FeatureKind = Exclude<AppAiUseKind, "chat">;

export interface FeatureFailure {
  code:
    // Before any call: who may not use an AI, see person-ai and app-ai-use.
    | PhotoAiFailure["code"]
    | AppAiRefusal["code"]
    // What the provider of the person's own AI said of their key, account or model.
    | Exclude<LlmFailureCode, "unavailable">
    // The answer did not come in time.
    | "timed_out"
    // The model answered something that is not what it was asked.
    | "invalid_output";
  /** Whether a model was called. */
  called: boolean;
}

/** What a feature needs of the world: `featureDepsOf` gives the real ones. */
export interface FeatureDeps {
  person: AiPerson;
  llm: Pick<LlmPort, "streamChat">;
  /** The person's AI, as `findPersonAi` chooses it. */
  findAi(): Promise<Result<PersonAi<StoredKey, PhotoAiFailure>, PhotoAiFailure>>;
  /** The same for a use with a photo: `findPersonAiForPhotos`. */
  findAiForPhotos(): Promise<Result<PersonAi<StoredKey, PhotoAiFailure>, PhotoAiFailure>>;
  /** One for each call to a provider. It never fails. */
  recordUsage(record: UsageRecord): Promise<void>;
  /** The provider of the person's own AI does not take their key any more. */
  markKeyRejected(own: StoredKey): Promise<void>;
}

/** The only tool of a call: the model answers with its arguments. */
export interface FeatureTool<T> {
  name: string;
  description: string;
  schema: ZodType<T>;
}

/** One call to the model, which must answer by calling its only tool. */
export interface FeatureCall<T> {
  kind: FeatureKind;
  /** For the app's AI: one for each request. */
  useId: string;
  /** Whether a message has a photo: then only an AI that reads photos answers. */
  photos: boolean;
  system: string;
  messages: readonly ChatMessage[];
  tool: FeatureTool<T>;
  signal: AbortSignal;
}

export interface FeatureDone<T> {
  value: T;
  /** Why their own AI did not answer, when the app's did. Null: it did, or they have none. */
  ownKeyFailure: PhotoAiFailure | null;
}

interface CallFailure {
  code: ChatStepFailure["code"] | "invalid_output";
}

/** The request that a feature sends, with its only tool. */
export function requestOf<T>({ system, messages, tool }: Pick<FeatureCall<T>, "system" | "messages" | "tool">): ChatRequest {
  return {
    system,
    tools: [{ name: tool.name, description: tool.description, inputSchema: tool.schema }],
    messages,
    toolChoice: { type: "tool", toolName: tool.name },
  };
}

function isCallOf(name: string) {
  return (part: ChatStep["parts"][number]): part is ToolCallPart =>
    part.type === "tool-call" && part.toolName === name;
}

/** The arguments of the one call of the tool, as the schema reads them. */
function readAnswer<T>(
  answer: Result<ChatStep, ChatStepFailure>,
  tool: FeatureTool<T>,
): Result<T, CallFailure> {
  if (!answer.ok) return err({ code: answer.error.code });
  const { parts, finish } = answer.value;
  const calls = parts.filter(isCallOf(tool.name));
  const [call] = calls;
  if (finish !== "complete" || calls.length !== 1 || !call) return err({ code: "invalid_output" });
  const input: JsonValue = call.input;
  const parsed = tool.schema.safeParse(input);
  return parsed.success ? ok(parsed.data) : err({ code: "invalid_output" });
}

/**
 * What the person is told of a call that failed. What a provider says of the app's own
 * account is the app's to fix, not the person's: to them it is unavailable.
 */
function failureOf({ code }: CallFailure, paidBy: "person" | "app"): FeatureFailure {
  if (code === "aborted") return { code: "timed_out", called: true };
  if (code === "invalid_output") return { code, called: true };
  if (paidBy === "app" || code === "unavailable") return { code: "unavailable", called: true };
  return { code, called: true };
}

const ignoreText = (): void => {};

/** Of the person's own key, or of the app's AI. */
function connectionOf(chosen: StoredKey | AppAiUse["connection"]): LlmConnection {
  return "validatedAt" in chosen ? chosen.connection : chosen;
}

export async function runFeature<T>(
  deps: FeatureDeps,
  call: FeatureCall<T>,
): Promise<Result<FeatureDone<T>, FeatureFailure>> {
  const found = await (call.photos ? deps.findAiForPhotos() : deps.findAi());
  if (!found.ok) return err({ code: found.error.code, called: false });

  const ai = found.value;
  const request = requestOf(call);
  const use = { userId: deps.person.userId, useId: call.useId, kind: call.kind };
  const ran = await withAi(ai, use, deps.llm, async (chosen, llm) => {
    const connection = connectionOf(chosen);
    const answer = await llm.streamChat(connection, request, call.signal, ignoreText);
    const read = readAnswer(answer, call.tool);
    const outcome: UsageOutcome = read.ok ? "ok" : read.error.code;
    await deps.recordUsage(usageRecordOf(call.kind, connection, request, answer, outcome));
    return read;
  });
  if (!ran.ok) return err({ code: ran.error.code, called: false });

  const read = ran.value.value;
  if (read.ok) {
    return ok({ value: read.value, ownKeyFailure: ai.paidBy === "app" ? ai.ownKeyFailure : null });
  }
  if (ai.paidBy === "person" && read.error.code === "rejected_key") await deps.markKeyRejected(ai.own);
  return err(failureOf(read.error, ai.paidBy));
}
