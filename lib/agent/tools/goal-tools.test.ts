import { describe, expect, it } from "vitest";
import { ok } from "@/lib/result";
import type { JsonObject, JsonValue } from "@/lib/ai/chat-message";
import type { ToolSession } from "@/lib/ai/agent-tool";
import { ChangeLog } from "./change-log";
import { createGoalTools } from "./goal-tools";
import { InMemoryFinance } from "./in-memory-finance";
import { APP_TIME_ZONE } from "@/lib/dates/local-time";

// Savings goals and investments: what the person asked for, in their base currency.

const ME = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER = "1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const SESSION: ToolSession = {
  userId: ME,
  timeZone: APP_TIME_ZONE,
  now: new Date("2026-12-07T15:00:00Z"),
  messageId: "m-1",
  heightCm: null,
};

function setup(): { finance: InMemoryFinance; log: ChangeLog; run: (name: string, input: JsonValue) => Promise<JsonObject> } {
  const finance = new InMemoryFinance();
  const log = new ChangeLog();
  const tools = createGoalTools({ finance, rates: { rate: async () => ok(1_000) }, log });
  const run = async (name: string, input: JsonValue): Promise<JsonObject> => {
    const tool = tools.find((one) => one.name === name);
    if (!tool) throw new Error(`No tool ${name}`);
    return tool.run(input, SESSION);
  };
  return { finance, log, run };
}

const trip = { name: "Vacaciones", target_amount: 500_000, deadline: "2027-06-01", category: "Entretenimiento" };

describe("create_savings_goal", () => {
  it("creates it in the base currency, from zero", async () => {
    const { finance, log, run } = setup();
    finance.setSettings(ME, { baseCurrency: "USD", rateType: "blue" });

    const output = await run("create_savings_goal", trip);

    const [goal] = finance.goalsOf(ME);
    expect(goal).toMatchObject({ name: "Vacaciones", targetAmount: 500_000, currentAmount: 0, currency: "USD" });
    expect(output).toMatchObject({ ok: true, goal: { id: goal?.id, progress_percent: 0 } });
    expect(log.changes()).toEqual([{ kind: "created", table: "expense_plans", id: goal?.id }]);
  });

  it("is for a year when nobody says until when", async () => {
    const { finance, run } = setup();

    await run("create_savings_goal", { ...trip, deadline: null });

    expect(finance.goalsOf(ME)).toEqual([expect.objectContaining({ deadline: "2027-12-07" })]);
  });

  it.each([
    ["a deadline of today", { ...trip, deadline: "2026-12-07" }, "invalid_input"],
    ["a deadline that is not a date", { ...trip, deadline: "junio" }, "invalid_input"],
    ["a deadline of more than 30 years", { ...trip, deadline: "2060-01-01" }, "implausible"],
    ["an income category", { ...trip, category: "Salario" }, "invalid_input"],
  ])("refuses %s", async (_case, input, code) => {
    const { finance, run } = setup();

    expect(await run("create_savings_goal", input)).toMatchObject({ ok: false, error: code });
    expect(finance.goalsOf(ME)).toEqual([]);
  });
});

describe("deposit_to_savings_goal", () => {
  const goal = { name: "Auto", targetAmount: 1_000, currentAmount: 250, currency: "ARS", deadline: "2027-12-01", category: "Auto" };

  it("adds it up in the store, and keeps what there was to undo it", async () => {
    const { finance, log, run } = setup();
    const car = finance.seedGoal(ME, goal);

    const output = await run("deposit_to_savings_goal", { goal_id: car.id, amount: 100.1 });

    expect(output).toMatchObject({ ok: true, goal: { current_amount: 350.1, progress_percent: 35 } });
    expect(log.changes()).toEqual([
      { kind: "goal_deposited", table: "expense_plans", id: car.id, amount: 100.1 },
    ]);
  });

  it("does not find a goal of somebody else", async () => {
    const { finance, log, run } = setup();
    const theirs = finance.seedGoal(OTHER, goal);

    expect(await run("deposit_to_savings_goal", { goal_id: theirs.id, amount: 100 })).toMatchObject({
      ok: false,
      error: "not_found",
    });
    expect(finance.goalsOf(OTHER)).toEqual([expect.objectContaining({ currentAmount: 250 })]);
    expect(log.changes()).toEqual([]);
  });
});

describe("add_investment", () => {
  it("records it, in its currency converted to the base one", async () => {
    const { finance, log, run } = setup();

    const output = await run("add_investment", {
      type: "compra_divisas",
      amount: 100,
      currency: "USD",
      description: "Dólares MEP",
      start_date: "2026-12-01",
    });

    const [investment] = finance.investmentsOf(ME);
    expect(investment).toMatchObject({ type: "compra_divisas", amount: 100_000, originalAmount: 100, currency: "USD", startDate: "2026-12-01" });
    expect(output).toMatchObject({ ok: true, investment: { id: investment?.id } });
    expect(log.changes()).toEqual([{ kind: "created", table: "investments", id: investment?.id }]);
  });

  it("refuses a type that the app does not have", async () => {
    const { finance, run } = setup();

    expect(await run("add_investment", { type: "nft", amount: 1, description: "Mono" })).toMatchObject({
      ok: false,
      error: "invalid_input",
    });
    expect(finance.investmentsOf(ME)).toEqual([]);
  });
});
