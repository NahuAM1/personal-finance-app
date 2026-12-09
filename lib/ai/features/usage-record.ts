import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Result } from "@/lib/result";
import type { AiUsagePurpose, Database } from "@/types/database";
import { textBytesOf } from "../app-ai-use";
import { photosOf } from "../chat-message";
import type {
  ChatRequest,
  ChatStep,
  ChatStepFailure,
  LlmConnection,
  LlmUsage,
} from "../llm-port";
import { MOST_PHOTO_TOKENS, PHOTO_TOKENS } from "../model-registry";
import type { AiProvider } from "../model-registry";
import { estimateCostMicros } from "../usage-cost";

// One row of `ai_usage` for each call to a provider, with the person's own key or the app's,
// as AUREN's conversation store records them (src/modules/conversation/supabase-conversation.ts).

/** How long a request to the database may take. */
const STORAGE_BUDGET_MS = 8_000;

/** How a call ended: a code of the app, never the provider's text. */
export type UsageOutcome = "ok" | "invalid_output" | ChatStepFailure["code"];

export interface UsageRecord {
  provider: AiProvider;
  model: string;
  purpose: AiUsagePurpose;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  /** Null: the price of the model is not known. */
  estimatedCostMicros: number | null;
  outcome: UsageOutcome;
  paidBy: "person" | "app";
}

const NOTHING: LlmUsage = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };

/** For a provider that does not say it, or a call that was cut: rather high. */
function estimateUsage({ provider }: LlmConnection, request: ChatRequest, answer: ChatStep | ChatStepFailure): LlmUsage {
  const photoTokens = PHOTO_TOKENS[provider]?.most ?? MOST_PHOTO_TOKENS;
  return {
    inputTokens: textBytesOf(request) + photosOf(request.messages) * photoTokens,
    outputTokens: new TextEncoder().encode(JSON.stringify(answer.parts)).length,
    cachedInputTokens: 0,
  };
}

/** What is recorded of one call: what it took, as the provider says it or as estimated. */
export function usageRecordOf(
  purpose: AiUsagePurpose,
  connection: LlmConnection,
  request: ChatRequest,
  answer: Result<ChatStep, ChatStepFailure>,
  outcome: UsageOutcome,
): UsageRecord {
  const said = answer.ok ? answer.value : answer.error;
  // Who stops an answer had sent its question. An error of the provider costs nothing.
  const sent = answer.ok || said.parts.length > 0 || answer.error.code === "aborted";
  const tokens = said.usage ?? (sent ? estimateUsage(connection, request, said) : NOTHING);
  const { provider, model } = connection;
  return {
    provider,
    model,
    purpose,
    ...tokens,
    estimatedCostMicros: estimateCostMicros({ provider, model }, tokens),
    outcome,
    paidBy: connection.paidBy ?? "person",
  };
}

/**
 * One row for the calls of one use, as a turn of the chat records them: what all of them
 * took and cost, and how the last one ended. Null: there was no call.
 */
export function sumUsageRecords(records: readonly UsageRecord[]): UsageRecord | null {
  const [first] = records;
  const last = records.at(-1);
  if (!first || !last) return null;
  const sum = (of: (record: UsageRecord) => number): number =>
    records.reduce((total, record) => total + of(record), 0);
  const costs = records.map(({ estimatedCostMicros }) => estimatedCostMicros);
  return {
    ...first,
    inputTokens: sum(({ inputTokens }) => inputTokens),
    outputTokens: sum(({ outputTokens }) => outputTokens),
    cachedInputTokens: sum(({ cachedInputTokens }) => cachedInputTokens),
    estimatedCostMicros: costs.some((cost) => cost === null) ? null : sum(({ estimatedCostMicros }) => estimatedCostMicros ?? 0),
    outcome: last.outcome,
  };
}

/** It never fails: a use that cannot be recorded is logged, and goes on. */
export async function recordUsage(
  server: SupabaseClient<Database>,
  userId: string,
  record: UsageRecord,
): Promise<void> {
  const { purpose, outcome } = record;
  try {
    const { error } = await server
      .from("ai_usage")
      .insert({
        user_id: userId,
        provider: record.provider,
        model: record.model,
        purpose,
        input_tokens: record.inputTokens,
        output_tokens: record.outputTokens,
        cached_input_tokens: record.cachedInputTokens,
        estimated_cost_micros: record.estimatedCostMicros,
        outcome,
        paid_by: record.paidBy,
      })
      .abortSignal(AbortSignal.timeout(STORAGE_BUDGET_MS));
    if (error) console.error("AI: the usage was not recorded", { purpose, outcome, code: error.code });
  } catch {
    console.error("AI: the usage was not recorded", { purpose, outcome, code: null });
  }
}
