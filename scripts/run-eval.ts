// Runs the eval of the agent (lib/agent/evals) against a real model, with the key of whoever
// runs it. It costs money: each case calls the model once or more.
//
//   EVAL_MODEL=stub npm run eval                                   (no key, no network)
//   GEMINI_API_KEY=... npm run eval                                (gemini-3.5-flash-lite)
//   EVAL_MODEL=gemini-4-hydrogen GEMINI_API_KEY=... npm run eval
//   EVAL_PROVIDER=anthropic EVAL_MODEL=claude-haiku-5-5 ANTHROPIC_API_KEY=... npm run eval
//
// Node 22 or later runs the TypeScript of the app as it is; lib/agent/evals/node-hooks finds
// its modules. Only node builtins are imported before the hooks are in place.
import { register } from "node:module";

register("../lib/agent/evals/node-hooks.ts", import.meta.url);

const { runEval } = await import("../lib/agent/evals/cli");
process.exitCode = await runEval(
  (name) => process.env[name] ?? null,
  (text) => console.log(text),
);
