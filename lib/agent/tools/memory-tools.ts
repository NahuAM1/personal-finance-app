import { z } from "zod";
import { err, ok } from "@/lib/result";
import { defineTool, lineOfText } from "@/lib/ai/agent-tool";
import type { AgentTool } from "@/lib/ai/agent-tool";
import { FACT_KINDS } from "./memory-ports";
import type { FactStore } from "./memory-ports";
import { unavailable } from "./tool-parts";

// Ported from AUREN's src/modules/memory/memory-tools.ts: `remember_fact`, without the goals
// and without the nets of a health app. This one keeps nothing that opens an account.

/**
 * Twelve digits or more, maybe in groups split by spaces, dots, dashes or slashes: a card, an
 * account, a CBU or CVU, a phone.
 */
const LONG_NUMBER = /\d(?:[\s./-]{0,3}\d){11,}/;

/** Without accents nor capital letters. */
function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** What makes two facts the same for a person. */
function essenceOf(content: string): string {
  return plain(content).replace(/[\p{P}\s]/gu, "");
}

export function createMemoryTools(facts: FactStore): AgentTool[] {
  return [
    defineTool({
      name: "remember_fact",
      description:
        "Remembers something lasting that the person said about themselves and that helps in the next conversations: how and when they get paid, their fixed expenses, how they like to be answered. Not a movement, which goes to its own tool, nor what happened today, nor what they did not say. Never card numbers, accounts, CBU or CVU, passwords nor codes.",
      inputSchema: z.strictObject({
        kind: z.enum(FACT_KINDS),
        content: lineOfText(200).describe("One short sentence, in their language."),
      }),
      async handle({ kind, content }, { userId }) {
        if (LONG_NUMBER.test(content)) {
          return err({
            code: "invalid_input",
            message: "No se guardan números de tarjetas, cuentas, CBU ni claves. No se guardó.",
          });
        }
        const known = await facts.listFacts(userId);
        if (!known.ok) return unavailable();
        const essence = essenceOf(content);
        const same = known.value.find((fact) => essenceOf(fact.content) === essence);
        if (same) {
          return ok({ fact: { kind: same.kind, content: same.content }, already_known: true });
        }

        const added = await facts.addFact(userId, { kind, content });
        if (added.ok) return ok({ fact: { kind: added.value.kind, content: added.value.content } });
        if (added.error.code === "unavailable") return unavailable();
        return err({
          code: "limit_reached",
          message: "No hay lugar para más datos. La persona puede borrar algunos en Configuración.",
        });
      },
    }),
  ];
}
