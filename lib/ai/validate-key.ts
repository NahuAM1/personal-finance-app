import "server-only";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import { createAiSdkAdapter } from "./ai-sdk-adapter";
import type { LlmConnection, LlmFailure, LlmFailureCode, LlmPort, LlmUsage } from "./llm-port";
import { findModel } from "./model-registry";

/** For everything: finding the host, connecting and answering. */
export const VALIDATION_BUDGET_MS = 20_000;

/** What fits in an HTTP header. Any other character is not part of a key. */
const KEY_SHAPE = /^[\x21-\x7e]{8,512}$/;
const MODEL_SHAPE = /^[\x21-\x7e]{1,200}$/;

/** One request to a provider, with what it took from the account of the person. */
export interface KeyCheck {
  /** Zero when the provider did not say it. */
  usage: LlmUsage;
  outcome: "ok" | LlmFailureCode;
}

export type RecordKeyCheck = (check: KeyCheck) => Promise<void>;

const NO_USAGE: LlmUsage = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };

function isSupportedModel({ provider, model }: LlmConnection): boolean {
  // Any model of another provider, without a quality guarantee.
  if (provider === "openai_compatible") return MODEL_SHAPE.test(model);
  return findModel(provider, model) !== null;
}

/** A check is as good as it was, also when it cannot be recorded. */
async function recorded(record: RecordKeyCheck, check: KeyCheck): Promise<void> {
  try {
    await record(check);
  } catch {
    // The error may hold data of the person.
    console.error("AI: the check of a key was not recorded", { outcome: check.outcome });
  }
}

/**
 * Tries the key with one cheap request that exercises a tool call, and records it. The
 * answer holds neither the key nor what the provider said.
 */
export async function validateKey(
  connection: LlmConnection,
  record: RecordKeyCheck,
  port: Pick<LlmPort, "probeToolCall"> = createAiSdkAdapter(),
): Promise<Result<"valid", LlmFailure>> {
  if (!KEY_SHAPE.test(connection.apiKey)) return err({ code: "rejected_key" });
  if (!isSupportedModel(connection)) return err({ code: "model_unavailable" });

  const needsBaseUrl = connection.provider === "openai_compatible";
  if (needsBaseUrl !== (connection.baseUrl !== null)) return err({ code: "invalid_base_url" });

  const budget = new AbortController();
  const timer = setTimeout(() => budget.abort(), VALIDATION_BUDGET_MS);
  const timeout = new Promise<Result<"tool_called", LlmFailure>>((resolve) => {
    budget.signal.addEventListener("abort", () => resolve(err({ code: "unavailable" })));
  });

  let usage = NO_USAGE;
  const onUsage = (known: LlmUsage): void => {
    usage = known;
  };
  let outcome: Result<"tool_called", LlmFailure>;
  try {
    const probe = port.probeToolCall(connection, budget.signal, onUsage);
    outcome = await Promise.race([probe, timeout]);
  } catch {
    outcome = err({ code: "unavailable" });
  } finally {
    clearTimeout(timer);
  }

  await recorded(record, { usage, outcome: outcome.ok ? "ok" : outcome.error.code });
  return outcome.ok ? ok("valid") : outcome;
}
