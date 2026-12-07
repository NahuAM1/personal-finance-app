import "server-only";
import { generateText, tool } from "ai";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import { streamChatStep, usageOf } from "./ai-sdk-chat";
import { createModel, failureOfError, logFailure, withoutToolCall } from "./ai-sdk-model";
import type { GuardedNetwork } from "./ai-sdk-model";
import { checkBaseUrl, createPinnedFetch } from "./base-url-guard";
import type { LlmPort } from "./llm-port";

const PROBE_TOOL = "confirm_connection";
/** Room for a model that always reasons a little before it calls the tool. */
const PROBE_MAX_OUTPUT_TOKENS = 1024;

/** The only adapter of `LlmPort`. Each call creates its provider with its key. */
export function createAiSdkAdapter(
  network: GuardedNetwork = { checkBaseUrl, createPinnedFetch },
): LlmPort {
  return {
    async probeToolCall(connection, signal, onUsage): ReturnType<LlmPort["probeToolCall"]> {
      const { provider } = connection;
      try {
        const model = await createModel(connection, network, { streamUsage: false });
        if (!model.ok) return model;
        // Finding the host may take longer than the caller waits.
        if (signal.aborted) return err({ code: "unavailable" });

        const { toolCalls, finishReason, usage } = await generateText({
          model: model.value,
          tools: {
            [PROBE_TOOL]: tool({
              description: "Confirms that the connection works.",
              inputSchema: z.object({ ready: z.boolean() }),
            }),
          },
          toolChoice: { type: "tool", toolName: PROBE_TOOL },
          // Some models refuse a forced call, so the text asks for it too.
          prompt: `Call the tool ${PROBE_TOOL} now, with ready set to true. Do not write any text.`,
          maxOutputTokens: PROBE_MAX_OUTPUT_TOKENS,
          // The least that each model takes. Unknown models may refuse the option.
          reasoning: provider === "openai_compatible" ? "provider-default" : "none",
          // A summary needs a verified organization.
          providerOptions: { openai: { reasoningSummary: null } },
          maxRetries: 0,
          abortSignal: signal,
          telemetry: { isEnabled: false },
          onWarning: () => {},
        });

        const known = usageOf(usage);
        if (known) onUsage(known);
        const called = toolCalls.some((call) => call.toolName === PROBE_TOOL && !call.invalid);
        return called ? ok("tool_called") : err({ code: withoutToolCall(finishReason) });
      } catch (error) {
        if (!(error instanceof Error)) return err({ code: "unavailable" });

        const code = failureOfError(error, provider);
        if (code === "unavailable") logFailure(error, provider);
        return err({ code });
      }
    },

    streamChat(connection, request, signal, onText): ReturnType<LlmPort["streamChat"]> {
      return streamChatStep({ connection, network, request, signal, onText });
    },
  };
}
