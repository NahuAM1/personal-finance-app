import { z } from "zod";
import type { JsonObject } from "@/lib/ai/chat-message";
import { err, ok } from "@/lib/result";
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
import { describeAgentSchema } from "./agent-schema";
import { MAX_SQL_CHARS, checkAgentSql } from "./sql-guard";
import type { AgentSql } from "./sql-ports";
import { periodShape, resolvePeriod } from "./when";
import { filterCategoryOf, unavailable } from "./tool-parts";

// What the agent reads of the person's money. Every total comes from the store: the model
// never adds up.

const MAX_LISTED = 50;
const DEFAULT_LISTED = 20;
const MAX_RECORDS = 100;
/** Rows of one answer of query_database: enough for months or categories, not for a dump. */
const MAX_QUERY_ROWS = 100;
/** About 5,000 tokens of rows. */
const MAX_QUERY_CHARS = 20_000;

const QUERY_DESCRIPTION = `Runs one read-only PostgreSQL 17 SELECT over the person's own records and answers its rows. Use it for any question about their money that the blocks do not answer: any period of their whole history, averages, differences, comparisons between months, balances at a day, joins.
- Write every sum, average, difference, percentage or balance in the SQL (sum, avg, count, group by, filter, window functions, subqueries): never add up or average rows yourself.
- Days are calendar days in Argentina. Write them as 'YYYY-MM-DD', taken from <now>: there is no current_date nor now(). "Los últimos N meses" are the N full months before the current one, unless they say to include this one.
- Alias every column with a clear name. At most ${MAX_QUERY_ROWS} rows come back: group or aggregate instead of listing.
- Spending is type expense plus type credit. Total balance at a day = income - expense - credit of the movements up to that day. Liquid balance at a day = total balance - amount of the investments active that day - current_amount of the savings goals (in their currency; for a past day only today's amount of the goals created by then is known, so call it approximate).
- Only these views exist, each with the records of this person only:
${describeAgentSchema()}`;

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

/** The rows that fit in an answer, and whether some were left out. */
function fitted(rows: readonly JsonObject[]): { rows: JsonObject[]; truncated: boolean } {
  const kept: JsonObject[] = [];
  let chars = 0;
  for (const row of rows.slice(0, MAX_QUERY_ROWS)) {
    chars += JSON.stringify(row).length;
    if (chars > MAX_QUERY_CHARS) break;
    kept.push(row);
  }
  return { rows: kept, truncated: kept.length < rows.length };
}

export function createQueryTools(finance: FinanceStore, agentSql: AgentSql): AgentTool[] {
  return [
    defineTool({
      name: "query_database",
      description: QUERY_DESCRIPTION,
      inputSchema: z.strictObject({
        sql: z.string().min(1).max(MAX_SQL_CHARS).describe("One SELECT over the views below."),
      }),
      async handle({ sql }, { userId }) {
        const checked = await checkAgentSql(sql);
        if (!checked.ok) return checked;
        const answer = await agentSql.run(userId, checked.value, MAX_QUERY_ROWS);
        if (!answer.ok) {
          return answer.error.code === "refused"
            ? err({ code: "invalid_input", message: `La base rechazó la consulta: ${answer.error.message}` })
            : unavailable();
        }
        return ok(fitted(answer.value));
      },
    }),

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
