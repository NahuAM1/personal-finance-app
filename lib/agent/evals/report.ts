import type { UsageRecord } from "@/lib/ai/features/usage-record";
import type { CaseRun } from "./run-cases";

// Ported from AUREN's evals/report.ts: what each case did, and whether the model reaches the
// threshold. The cost is estimated with the prices of lib/ai/model-registry.ts, as the app
// records it in ai_usage.

/** What a model needs to be good enough for the agent (S8). */
export const THRESHOLD = 0.9;

export interface EvalReport {
  /** The provider and the model that answered. */
  target: string;
  runs: CaseRun[];
  /** How many cases there were to run. */
  cases: number;
}

type Scored = Pick<EvalReport, "runs" | "cases">;

/** The average of the cases. A case whose turn did not end, or that did not run, counts as nothing. */
export function overallScore({ runs, cases }: Scored): number {
  if (cases === 0) return 0;
  return runs.reduce((sum, { score, failure }) => sum + (failure === null ? score.score : 0), 0) / cases;
}

export function passes(report: Scored): boolean {
  return overallScore(report) >= THRESHOLD;
}

const MAX_ARGS_LENGTH = 200;
const MAX_REPLY_LENGTH = 400;

function isPassed({ score, failure }: CaseRun): boolean {
  return failure === null && score.passed;
}

function callsLine({ calls }: CaseRun): string {
  if (calls.length === 0) return "none";
  return calls
    .map(({ name, input, ok }) => `${name} ${JSON.stringify(input).slice(0, MAX_ARGS_LENGTH)} ${ok ? "ok" : "refused"}`)
    .join(" | ");
}

function caseLines(run: CaseRun): string[] {
  const { score, failure, reply } = run;
  const points = failure === null ? score.score : 0;
  const lines = [`${isPassed(run) ? "PASS" : "FAIL"} ${score.id} (${score.category}) ${points.toFixed(2)}`];
  if (failure !== null) lines.push(`  the turn did not end: ${failure}`);
  if (score.passedChecks.length > 0) lines.push(`  passed: ${score.passedChecks.join("; ")}`);
  if (score.problems.length > 0) lines.push(`  failed: ${score.problems.join("; ")}`);
  lines.push(`  tools: ${callsLine(run)}`);
  if (!isPassed(run)) lines.push(`  reply: ${JSON.stringify(reply.slice(0, MAX_REPLY_LENGTH))}`);
  return lines;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function usageLine(runs: readonly CaseRun[]): string {
  const usage = runs.flatMap((run) => run.usage);
  const total = (of: (one: UsageRecord) => number): number => usage.reduce((sum, one) => sum + of(one), 0);
  const isPriced = usage.every(({ estimatedCostMicros }) => estimatedCostMicros !== null);
  const micros = total(({ estimatedCostMicros }) => estimatedCostMicros ?? 0);
  const cost = isPriced
    ? `about US$ ${(micros / 1_000_000).toFixed(4)}`
    : "cost not known: the model has no price in lib/ai/model-registry.ts";
  const input = `${total(({ inputTokens }) => inputTokens)} input tokens (${total(({ cachedInputTokens }) => cachedInputTokens)} cached)`;
  return `Usage: ${plural(usage.length, "turn")}, ${input}, ${total(({ outputTokens }) => outputTokens)} output tokens, ${cost}`;
}

/**
 * Each case with the checks that passed and failed and the tools that it called, then the
 * score against the threshold and what it took. Everything goes through `hide`, which takes
 * the key out of what the model wrote.
 */
export function formatReport(report: EvalReport, hide: (text: string) => string): string {
  const { target, runs, cases } = report;
  const passed = runs.filter(isPassed).length;
  const verdict = passes(report) ? "passes" : "does not pass";
  const lines = [
    `Eval of ${target}: ${plural(cases, "case")}`,
    "",
    ...runs.flatMap(caseLines),
    "",
    ...(runs.length < cases ? [`Stopped after ${runs.length} of ${cases} cases.`] : []),
    `Total: ${passed}/${cases} cases passed, score ${overallScore(report).toFixed(2)} (threshold ${THRESHOLD.toFixed(2)}): ${verdict}`,
    usageLine(runs),
  ];
  return hide(lines.join("\n"));
}
