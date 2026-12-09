import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import { DEFAULT_APP_AI_MODEL } from "@/lib/ai/app-ai";
import type { LlmConnection } from "@/lib/ai/llm-port";
import { AI_PROVIDERS, findModel } from "@/lib/ai/model-registry";
import type { AiProvider } from "@/lib/ai/model-registry";
import { CATEGORIES } from "./finance-case";
import { FINANCE_CASES } from "./finance-cases";
import { formatReport, passes } from "./report";
import { STUB_CONNECTION, runCases } from "./run-cases";
import type { ChatModel, ModelOf } from "./run-cases";
import { STUB_MODELS, createStubModel, isStubModel } from "./stub-model";
import type { StubModel } from "./stub-model";

// Ported from AUREN's evals/cli.ts. `npm run eval` runs the cases with the provider and the
// model that the environment names, and the key of that provider's usual variable. It reads
// no file: whoever runs it sets the variables.

/** Reads a variable of the environment of whoever runs it. Null: it is not set. */
export type ReadVariable = (name: string) => string | null;

export interface EvalOptions {
  /** What a real model is called through. The tests put a scripted one; without it, the AI SDK. */
  port?: ChatModel;
}

/** The variables where each provider's key usually is, in order. */
const KEY_VARIABLES: { readonly [provider in AiProvider]: readonly string[] } = {
  anthropic: ["ANTHROPIC_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  google: ["GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY"],
  deepseek: ["DEEPSEEK_API_KEY"],
  openai_compatible: ["OPENAI_COMPATIBLE_API_KEY"],
};

const USAGE = `Usage: npm run eval, with these variables:

  EVAL_MODEL      A model of lib/ai/model-registry.ts. Default: ${DEFAULT_APP_AI_MODEL}, the model of
                  the app's AI. ${STUB_MODELS.join(" and ")} answer from a script: no key, no network.
  EVAL_PROVIDER   Default: the provider of the model in the registry. openai_compatible takes any
                  model, with EVAL_BASE_URL.
  EVAL_ONLY       Runs only one case, or the cases of a category: ${CATEGORIES.join(", ")}.

The key comes from the usual variable of the provider: ${AI_PROVIDERS.map((provider) => KEY_VARIABLES[provider].join(" or ")).join(", ")}.
Each run calls the model once or more for each case: it costs money.`;

interface Target {
  /** As the report names it. */
  name: string;
  connection: LlmConnection;
  /** A model that answers from a script. Null: a real one. */
  stub: StubModel | null;
}

function isProvider(name: string): name is AiProvider {
  return AI_PROVIDERS.some((provider) => provider === name);
}

function providerOf(model: string): AiProvider | null {
  return AI_PROVIDERS.find((provider) => findModel(provider, model) !== null) ?? null;
}

/** What the environment asks for, or why it cannot be run. */
function targetOf(read: ReadVariable): Result<Target, string> {
  const model = read("EVAL_MODEL") ?? DEFAULT_APP_AI_MODEL;
  if (isStubModel(model)) return ok({ name: model, connection: STUB_CONNECTION, stub: model });

  const named = read("EVAL_PROVIDER");
  if (named !== null && !isProvider(named)) return err(`${named} is not a provider: ${AI_PROVIDERS.join(", ")}.`);
  const provider = named ?? providerOf(model);
  if (provider === null) return err(`${model} is not in lib/ai/model-registry.ts. Set EVAL_PROVIDER=openai_compatible for another one.`);
  if (provider !== "openai_compatible" && findModel(provider, model) === null) {
    return err(`${model} is not a model of ${provider} in lib/ai/model-registry.ts.`);
  }
  const baseUrl = provider === "openai_compatible" ? read("EVAL_BASE_URL") : null;
  if (provider === "openai_compatible" && baseUrl === null) return err("openai_compatible needs its address in EVAL_BASE_URL.");

  const variables = KEY_VARIABLES[provider];
  const apiKey = variables.map(read).find((value) => value !== null && value.trim() !== "") ?? null;
  const name = `${provider} ${model}`;
  if (apiKey === null) return err(`No key for ${name}: set ${variables.join(" or ")}. Nothing was called.`);

  return ok({ name, connection: { provider, model, apiKey: apiKey.trim(), baseUrl }, stub: null });
}

/** The model of every case. The AI SDK is loaded only when a real model runs. */
async function modelOfTarget({ stub }: Target, port: ChatModel | null): Promise<ModelOf> {
  if (stub !== null) return (one, seeded) => createStubModel(stub, one, seeded);
  if (port !== null) return () => port;
  const { createAiSdkAdapter } = await import("@/lib/ai/ai-sdk-adapter");
  const real = createAiSdkAdapter();
  return () => real;
}

/**
 * Runs the cases and prints the report. The code is 0 when the model reaches the threshold,
 * 1 when it does not, and 2 when nothing could run.
 */
export async function runEval(read: ReadVariable, print: (text: string) => void, options: EvalOptions = {}): Promise<number> {
  const only = read("EVAL_ONLY");
  const cases = FINANCE_CASES.filter(({ id, category }) => only === null || id === only || category === only);
  if (cases.length === 0) {
    print(`There are no cases "${only ?? ""}": name one case, or a category.\n\n${USAGE}`);
    return 2;
  }

  const target = targetOf(read);
  if (!target.ok) {
    print(`${target.error}\n\n${USAGE}`);
    return 2;
  }
  const { name, connection } = target.value;
  const modelOf = await modelOfTarget(target.value, options.port ?? null);

  const runs = await runCases(cases, connection, modelOf);
  const report = { target: name, runs, cases: cases.length };
  // The adapter hides the key already: this is for what a model writes of its own.
  const { apiKey } = connection;
  print(formatReport(report, (text) => text.replaceAll(apiKey, "[redacted]")));
  return passes(report) ? 0 : 1;
}
