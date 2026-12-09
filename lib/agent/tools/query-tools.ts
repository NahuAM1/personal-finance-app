import { z } from "zod";
import { ok } from "@/lib/result";
import { defineTool, lineOfText, maybe } from "@/lib/ai/agent-tool";
import type { AgentTool } from "@/lib/ai/agent-tool";
import {
  describeGoal,
  describeInstallment,
  describeInvestment,
  describeMovement,
  describePurchase,
  describeTotals,
} from "./describe";
import { MOVEMENT_TYPES } from "./finance-ports";
import type { FinanceStore, Installment } from "./finance-ports";
import { periodShape, resolvePeriod } from "./when";
import { filterCategoryOf, unavailable } from "./tool-parts";

// What the agent reads of the person's money. Every total comes from the store: the model
// never adds up.

const MAX_LISTED = 50;
const DEFAULT_LISTED = 20;
const MAX_RECORDS = 100;

const filterShape = {
  type: maybe(z.enum(MOVEMENT_TYPES)).describe("credit: payments of card installments. Leave it out for all."),
  category: maybe(z.string().max(100)).describe("Exactly as the app writes it. Leave it out for all."),
  text: maybe(lineOfText(100)).describe("Part of the description, as a store or a person."),
};

/** What the installments add up to in each currency, in whole cents. */
function dueByCurrency(installments: readonly Installment[]): { currency: string; total: number }[] {
  const totals = new Map<string, number>();
  for (const { currency, amount } of installments) {
    totals.set(currency, (totals.get(currency) ?? 0) + Math.round(amount * 100));
  }
  return [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([currency, total]) => ({ currency, total: total / 100 }));
}

export function createQueryTools(finance: FinanceStore): AgentTool[] {
  return [
    defineTool({
      name: "get_movements",
      description:
        "Lists the movements of a period, newest first, with their ids and what all of them add up to. For questions about periods outside <month> or for older movements.",
      inputSchema: z.strictObject({
        ...periodShape,
        ...filterShape,
        limit: maybe(z.int().min(1).max(MAX_LISTED)).describe(`Default: ${DEFAULT_LISTED}.`),
      }),
      async handle({ from, to, type, category, text, limit }, { userId }) {
        const period = resolvePeriod(from, to);
        if (!period.ok) return period;
        const query = { ...period.value, type, category: filterCategoryOf(category), text };
        const [settings, movements, totals] = await Promise.all([
          finance.settings(userId),
          finance.movements(userId, { ...query, limit: limit ?? DEFAULT_LISTED }),
          finance.totals(userId, query),
        ]);
        if (!settings.ok || !movements.ok || !totals.ok) return unavailable();
        const listed = movements.value.map((one) => describeMovement(one, settings.value.baseCurrency));
        return ok({
          movements: listed,
          totals: describeTotals(totals.value),
          not_listed: totals.value.count - listed.length,
        });
      },
    }),

    defineTool({
      name: "get_totals",
      description:
        "What the movements of a period add up to: by type, by category and by month in the base currency, and in each currency as they were paid. To compare periods, call it once for each.",
      inputSchema: z.strictObject({ ...periodShape, ...filterShape }),
      async handle({ from, to, type, category, text }, { userId }) {
        const period = resolvePeriod(from, to);
        if (!period.ok) return period;
        const totals = await finance.totals(userId, { ...period.value, type, category: filterCategoryOf(category), text });
        if (!totals.ok) return unavailable();
        return ok({ totals: describeTotals(totals.value) });
      },
    }),

    defineTool({
      name: "get_investments",
      description: "Lists the investments of the person, the newest first.",
      inputSchema: z.strictObject({}),
      async handle(_input, { userId }) {
        const investments = await finance.investments(userId);
        if (!investments.ok) return unavailable();
        return ok({ investments: investments.value.slice(0, MAX_RECORDS).map(describeInvestment) });
      },
    }),

    defineTool({
      name: "get_card_purchases",
      description: "Lists the credit card purchases in installments of the person, the newest first.",
      inputSchema: z.strictObject({}),
      async handle(_input, { userId }) {
        const purchases = await finance.creditPurchases(userId);
        if (!purchases.ok) return unavailable();
        return ok({ purchases: purchases.value.slice(0, MAX_RECORDS).map(describePurchase) });
      },
    }),

    defineTool({
      name: "get_installments_due",
      description:
        "The card installments that are not paid and fall due in a period, and what they add up to. For questions like how much they owe next month.",
      inputSchema: z.strictObject(periodShape),
      async handle({ from, to }, { userId }) {
        const period = resolvePeriod(from, to);
        if (!period.ok) return period;
        const due = await finance.installmentsDue(userId, period.value.from, period.value.to);
        if (!due.ok) return unavailable();
        return ok({
          installments: due.value.slice(0, MAX_RECORDS).map(describeInstallment),
          total_by_currency: dueByCurrency(due.value),
        });
      },
    }),

    defineTool({
      name: "get_savings_goals",
      description: "Lists the savings goals of the person, with what each one has.",
      inputSchema: z.strictObject({}),
      async handle(_input, { userId }) {
        const goals = await finance.savingsGoals(userId);
        if (!goals.ok) return unavailable();
        return ok({ goals: goals.value.map(describeGoal) });
      },
    }),
  ];
}
