import { z } from "zod";
import { err, ok } from "@/lib/result";
import { defineTool, lineOfText, maybe } from "@/lib/ai/agent-tool";
import type { AgentTool } from "@/lib/ai/agent-tool";
import type { ChangeLog } from "./change-log";
import { describeGoal, describeInvestment } from "./describe";
import { INVESTMENT_TYPES } from "./finance-ports";
import type { FinanceStore } from "./finance-ports";
import { addDays, daysBetween, isLocalDate } from "@/lib/dates/local-time";
import { amountSchema, currencySchema, moneyOf } from "./money";
import type { RateSource } from "./money";
import { categoryOf, categorySchema, notFound, recordIdSchema, unavailable, wrongCategory } from "./tool-parts";
import { PAST_DAYS, dateSchema, resolveDay, todayOf } from "./when";

// Savings goals and investments that the agent writes for the person of the session.

export interface GoalToolDeps {
  finance: FinanceStore;
  rates: RateSource;
  log: ChangeLog;
}

/** Without a deadline, a goal has a year. */
const DEFAULT_GOAL_DAYS = 365;
const MAX_GOAL_DAYS = 30 * 366;

export function createGoalTools({ finance, rates, log }: GoalToolDeps): AgentTool[] {
  return [
    defineTool({
      name: "create_savings_goal",
      description: "Creates a savings goal that the person asked for, in their base currency.",
      inputSchema: z.strictObject({
        name: lineOfText(200).describe('What it is for, as "Vacaciones" or "Auto nuevo".'),
        target_amount: amountSchema.describe("How much they want to save, in the base currency."),
        deadline: maybe(z.string().max(10)).describe("YYYY-MM-DD, after today. Default: in a year."),
        category: categorySchema.describe("One of the expense categories."),
      }),
      async handle({ name, target_amount: targetAmount, deadline, category: said }, { userId, now }) {
        const today = todayOf(now);
        const day = deadline ?? addDays(today, DEFAULT_GOAL_DAYS);
        if (!isLocalDate(day)) return err({ code: "invalid_input", message: "La fecha límite va como YYYY-MM-DD." });
        const ahead = daysBetween(today, day);
        if (ahead <= 0) return err({ code: "invalid_input", message: `La fecha límite tiene que ser después de hoy (${today}).` });
        if (ahead > MAX_GOAL_DAYS) return err({ code: "implausible", message: "La fecha límite es de más de 30 años." });
        const category = categoryOf("expense", said);
        if (!category) return wrongCategory("expense");
        const settings = await finance.settings(userId);
        if (!settings.ok) return unavailable();

        const written = await finance.addSavingsGoal(userId, {
          name,
          targetAmount,
          currency: settings.value.baseCurrency,
          deadline: day,
          category,
        });
        if (!written.ok) return unavailable();
        log.record(written.value.change);
        return ok({ goal: describeGoal(written.value.value) });
      },
    }),

    defineTool({
      name: "deposit_to_savings_goal",
      description:
        "Adds money that the person put aside to one of their savings goals. The app adds it up.",
      inputSchema: z.strictObject({
        goal_id: recordIdSchema.describe("The id of <savings_goals>."),
        amount: amountSchema.describe("What they put aside now, in the currency of the goal."),
      }),
      async handle({ goal_id: goalId, amount }, { userId }) {
        const deposited = await finance.depositToGoal(userId, goalId, amount);
        if (!deposited.ok) return unavailable();
        if (!deposited.value) return notFound("meta de ahorro");
        log.record(deposited.value.change);
        return ok({ goal: describeGoal(deposited.value.value) });
      },
    }),

    defineTool({
      name: "add_investment",
      description: "Records an investment that the person made: a plazo fijo, a fund, shares, crypto, dollars...",
      inputSchema: z.strictObject({
        type: z.enum(INVESTMENT_TYPES),
        amount: amountSchema,
        currency: maybe(currencySchema),
        description: lineOfText(200),
        start_date: maybe(dateSchema),
      }),
      async handle({ type, amount, currency, description, start_date: date }, { userId, now }) {
        const day = resolveDay(date, now, PAST_DAYS);
        if (!day.ok) return day;
        const settings = await finance.settings(userId);
        if (!settings.ok) return unavailable();
        const money = await moneyOf(rates, settings.value, { amount, currency, date: day.value });
        if (!money.ok) return money;

        const written = await finance.addInvestment(userId, {
          type,
          description,
          money: money.value,
          startDate: day.value,
        });
        if (!written.ok) return unavailable();
        log.record(written.value.change);
        return ok({ investment: describeInvestment(written.value.value) });
      },
    }),
  ];
}
