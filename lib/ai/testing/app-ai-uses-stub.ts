import { err, ok } from "@/lib/result";
import type { AppAiRefusal, AppAiUse, AppAiUses } from "../app-ai-use";
import type { LlmPort } from "../llm-port";

// Ported from AUREN's src/modules/ai/testing/auren-uses-stub.ts.
// For the tests: the app's AI, without its database.

export const APP_AI_CONNECTION: AppAiUse["connection"] = {
  provider: "google",
  model: "gemini-3.5-flash-lite",
  apiKey: ["the", "key", "of", "the", "app", "0123456789"].join("-"),
  baseUrl: null,
  paidBy: "app",
};

export interface AppAiUsesStub {
  uses: AppAiUses;
  /** What was asked of it and of the model, in order. */
  journal: string[];
}

export function stubAppAiUses(
  answer: "granted" | AppAiRefusal["code"] = "granted",
  settledAtZero = false,
): AppAiUsesStub {
  const journal: string[] = [];
  const use: AppAiUse = {
    connection: APP_AI_CONNECTION,
    through: (llm) => ({
      async streamChat(...asked): ReturnType<LlmPort["streamChat"]> {
        journal.push("call");
        return llm.streamChat(...asked);
      },
    }),
    settle: async () => {
      journal.push("settle");
      return settledAtZero;
    },
  };
  return {
    journal,
    uses: {
      model: APP_AI_CONNECTION,
      async claim({ userId, useId, kind }): ReturnType<AppAiUses["claim"]> {
        journal.push(`claim ${userId} ${useId} ${kind}`);
        return answer === "granted" ? ok(use) : err({ code: answer });
      },
    },
  };
}
