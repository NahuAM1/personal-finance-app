// Ported from AUREN's src/modules/onboarding/key-guide/key-recognition.ts. The browser imports it.

import type { AiProvider } from "@/lib/ai/model-registry";

interface KeyStart {
  start: string;
  provider: AiProvider;
}

/** Only what no other provider of the list begins with: "sk-" alone is of several. */
const KEY_STARTS: readonly KeyStart[] = [
  { start: "sk-ant-", provider: "anthropic" },
  { start: "sk-proj-", provider: "openai" },
  { start: "sk-svcacct-", provider: "openai" },
  { start: "AIza", provider: "google" },
  // The keys that AI Studio creates since May 2026.
  { start: "AQ.", provider: "google" },
];

const PART_OF_A_KEY = /[\w.-]/;

/** Whether a key that begins like this is in what was pasted: alone, between quotes or after its name. */
function holds(pasted: string, start: string): boolean {
  const index = pasted.indexOf(start);
  return index === 0 || (index > 0 && !PART_OF_A_KEY.test(pasted.charAt(index - 1)));
}

/** Whose key it is, by how it begins. Null when that is not certain. */
export function recognizeProvider(key: string): AiProvider | null {
  return KEY_STARTS.find(({ start }) => holds(key, start))?.provider ?? null;
}

/** Whether a key is certainly not of what was chosen. At another server, the person decides. */
export function isAnother(chosen: AiProvider | null, recognized: AiProvider | null): boolean {
  return (
    chosen !== null &&
    chosen !== "openai_compatible" &&
    recognized !== null &&
    recognized !== chosen
  );
}

/** Whether a key must not go to this provider. */
export function isKeyOfAnother(provider: AiProvider, key: string): boolean {
  return isAnother(provider, recognizeProvider(key));
}
