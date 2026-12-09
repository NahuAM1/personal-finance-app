import type { LlmConnection, LlmUsage } from "./llm-port";
import { findModel } from "./model-registry";

/**
 * In millionths of a dollar: a price per million tokens is the cost of one token in
 * them. What came from a cache counts as the rest, so it is rather high. Null: the
 * price is not known.
 */
export function estimateCostMicros(
  { provider, model }: Pick<LlmConnection, "provider" | "model">,
  { inputTokens, outputTokens }: LlmUsage,
): number | null {
  const prices = findModel(provider, model);
  if (!prices) return null;
  return Math.ceil(inputTokens * prices.inputPrice + outputTokens * prices.outputPrice);
}
