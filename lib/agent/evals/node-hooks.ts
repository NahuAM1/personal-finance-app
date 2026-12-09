import type { ResolveHook } from "node:module";

// For scripts/run-eval.ts, as AUREN's: Node runs the TypeScript of the app as it is, and these
// hooks only find its modules: the `@/` alias, files without extension, and `server-only`,
// which is for the bundler.

const ROOT = new URL("../../../", import.meta.url);

function locate(specifier: string): string {
  if (specifier === "server-only") return new URL("lib/testing/server-only-stub.ts", ROOT).href;
  const ours = specifier.startsWith("@/") ? new URL(specifier.slice("@/".length), ROOT).href : specifier;
  const isFile = ours.startsWith(".") || ours.startsWith("file:");
  return isFile && !/\.[a-z]+$/.test(ours) ? `${ours}.ts` : ours;
}

export const resolve: ResolveHook = (specifier, context, nextResolve) => {
  const fromOurs = !context.parentURL?.includes("/node_modules/");
  return nextResolve(fromOurs ? locate(specifier) : specifier, context);
};
