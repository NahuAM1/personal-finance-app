import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { JsonValue } from "../chat-message";
import type {
  ChatRequest,
  ChatStep,
  ChatStepFailure,
  LlmConnection,
  LlmPort,
  LlmUsage,
} from "../llm-port";

// For the tests: a model that answers what it is told, in order, and keeps what it was asked.

export type ScriptedAnswer = Result<ChatStep, ChatStepFailure>;

export interface Asked {
  connection: LlmConnection;
  request: ChatRequest;
}

export interface ScriptedLlm {
  llm: Pick<LlmPort, "streamChat">;
  asked: Asked[];
}

export const SOME_USAGE: LlmUsage = { inputTokens: 1_000, outputTokens: 50, cachedInputTokens: 0 };

export function scriptedLlm(...answers: ScriptedAnswer[]): ScriptedLlm {
  const left = [...answers];
  const asked: Asked[] = [];
  return {
    asked,
    llm: {
      async streamChat(connection, request): ReturnType<LlmPort["streamChat"]> {
        asked.push({ connection, request });
        const answer = left.shift();
        if (!answer) throw new Error("The model was called more than expected");
        return answer;
      },
    },
  };
}

/** An answer that calls one tool with those arguments. */
export function callsTool(
  name: string,
  input: JsonValue,
  usage: LlmUsage | null = SOME_USAGE,
): ScriptedAnswer {
  return ok({
    parts: [{ type: "tool-call", toolCallId: "call-1", toolName: name, input }],
    finish: "complete",
    usage,
  });
}

/** An answer that only writes. */
export function writes(text: string, usage: LlmUsage | null = SOME_USAGE): ScriptedAnswer {
  return ok({ parts: [{ type: "text", text }], finish: "complete", usage });
}

export function failsWith(
  code: ChatStepFailure["code"],
  rest: Partial<ChatStepFailure> = {},
): ScriptedAnswer {
  return err({ code, parts: [], usage: null, ...rest });
}
