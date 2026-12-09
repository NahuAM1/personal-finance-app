import { GUIDE_PAGES, isGuided } from "@/lib/ai/key-guide/guided-providers";
import type { AiProvider } from "@/lib/ai/model-registry";
import type { AiError } from "@/lib/ai/settings/ai-form";
import { GUIDE_TEXTS, PROVIDER_NAMES } from "../texts";

// Ported from AUREN's src/modules/onboarding/key-guide/components/use-trouble.ts.

export interface Trouble {
  /** What to do. */
  text: string;
  /** Where, without leaving the field. Null when it is nowhere. */
  page: string | null;
}

/** What to do about what went wrong, with the AI that was chosen. */
export function troubleOf(error: AiError | null, provider: AiProvider | null): Trouble | null {
  // Of another server, only its owner knows.
  if (!error || !isGuided(provider)) return null;
  const t = GUIDE_TEXTS.trouble;
  const name = PROVIDER_NAMES[provider];
  const pages = GUIDE_PAGES[provider];
  const code = error.code === "invalid_input" ? error.fields.apiKey : error.code;
  switch (code) {
    case "key_rejected":
      return {
        text: provider === "anthropic" ? t.keyRejectedAnthropic : t.keyRejected(name),
        page: pages.create,
      };
    case "key_without_credit":
      return { text: t.keyWithoutCredit(name), page: pages.credit };
    case "provider_unavailable":
      return { text: t.providerUnavailable(name), page: null };
    default:
      return null;
  }
}
