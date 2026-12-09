import { scriptedLlm, writes } from "@/lib/ai/testing/scripted-llm";
import type { FinanceCase, Seeded } from "./finance-case";
import type { ChatModel } from "./run-cases";

// Ported from AUREN's evals/stub-model.ts: models that answer without a key nor a network.
// They prove the runner and the checks, not a model.

export const STUB_MODELS = ["stub", "stub-silent"] as const;
export type StubModel = (typeof STUB_MODELS)[number];

export function isStubModel(model: string): model is StubModel {
  return STUB_MODELS.some((one) => one === model);
}

/** `stub` answers what each case expects; `stub-silent` only says "Listo." */
export function createStubModel(kind: StubModel, one: FinanceCase, seeded: Seeded): ChatModel {
  const script = kind === "stub" ? one.ideal(seeded) : [writes("Listo.")];
  return scriptedLlm(...script).llm;
}
