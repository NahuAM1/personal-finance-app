// Ported from AUREN's src/modules/onboarding/key-guide/monthly-cost.ts, with a month of this
// app instead of AUREN's: the agent, and the receipt scans, the dictations and the shopping
// recommendations, which use the same AI (lib/ai/features). The browser imports it.

import { MOST_PHOTO_TOKENS, PHOTO_TOKENS } from "@/lib/ai/model-registry";
import type { AiModel } from "@/lib/ai/model-registry";

export const MONTH_DAYS = 30;

/** One use of the AI, as many times as a month is taken to have it. */
export interface MonthlyUse {
  perMonth: number;
  /** Of text: the instructions, the tools and what the person sends. */
  readTokens: number;
  writtenTokens: number;
  /** Each one reads as many tokens as its provider says a photo may take at most. */
  photos: number;
}

/**
 * What a month is taken to be. It is shown next to what it costs. An assumption until the
 * real use of this app is measured: a message to the agent is AUREN's (two requests of some
 * six thousand tokens), and the other uses are their instructions, their tool and what they
 * send, with what the model writes back.
 */
export const MONTH_USES = {
  chat: { perMonth: 10 * MONTH_DAYS, readTokens: 12_000, writtenTokens: 500, photos: 0 },
  receipt_scan: { perMonth: 20, readTokens: 2_500, writtenTokens: 1_000, photos: 1 },
  dictation: { perMonth: 2 * MONTH_DAYS, readTokens: 2_500, writtenTokens: 150, photos: 0 },
  shopping_recommendations: { perMonth: 4, readTokens: 5_000, writtenTokens: 1_500, photos: 0 },
} as const satisfies { readonly [use: string]: MonthlyUse };

type PricedModel = Pick<AiModel, "provider" | "imageInput" | "inputPrice" | "outputPrice">;

/** In dollars, to the cent. An estimate, with the prices of the registry. */
export function monthlyCost({ provider, imageInput, inputPrice, outputPrice }: PricedModel): number {
  const photoTokens = PHOTO_TOKENS[provider]?.most ?? MOST_PHOTO_TOKENS;
  const uses: readonly MonthlyUse[] = Object.values(MONTH_USES);
  // A price per million tokens is the cost of one token in millionths of a dollar.
  const micros = uses.reduce((total, { perMonth, readTokens, writtenTokens, photos }) => {
    // A model that reads no photos does not scan receipts: the app's AI does, or nobody.
    if (photos > 0 && imageInput !== true) return total;
    const read = readTokens + photos * photoTokens;
    return total + perMonth * (read * inputPrice + writtenTokens * outputPrice);
  }, 0);
  return Math.round(micros / 10_000) / 100;
}
