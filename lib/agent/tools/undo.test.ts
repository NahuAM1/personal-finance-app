import { describe, expect, it } from "vitest";
import { ok } from "@/lib/result";
import type { JsonObject, JsonValue } from "@/lib/ai/chat-message";
import type { AgentTool, ToolSession } from "@/lib/ai/agent-tool";
import { ChangeLog } from "./change-log";
import { createGoalTools } from "./goal-tools";
import { InMemoryFinance } from "./in-memory-finance";
import { APP_TIME_ZONE } from "@/lib/dates/local-time";
import { createMovementTools } from "./movement-tools";
import { undoChanges } from "./undo";

// "Deshacer": what the tools of a turn wrote goes back, only for its owner.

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
  const deps = { finance, rates: { rate: async () => ok(1_000) }, log };
  const tools: AgentTool[] = [...createMovementTools(deps), ...createGoalTools(deps)];
  const run = async (name: string, input: JsonValue): Promise<JsonObject> => {
    const tool = tools.find((one) => one.name === name);
    if (!tool) throw new Error(`No tool ${name}`);
    return tool.run(input, SESSION);
  };
  return { finance, log, run };
}

const coffee = { type: "expense", amount: 2_500, category: "Salidas", description: "Café" };
const goal = { name: "Auto", targetAmount: 1_000, currentAmount: 250, currency: "ARS", deadline: "2027-12-01", category: "Auto" };

describe("undoChanges", () => {
  it("reverts everything that a turn wrote, the last first", async () => {
    const { finance, log, run } = setup();
    const lunch = finance.seedMovement(ME, { amount: 2_000, description: "Almuerzo", date: "2026-12-05" });
    const twice = finance.seedMovement(ME, { amount: 900, description: "Taxi", date: "2026-12-06" });
    const car = finance.seedGoal(ME, goal);
    const card = finance.seedCard(ME, { name: "Visa", network: "visa", lastFour: null });
    await run("add_movement", coffee);
    await run("update_movement", { movement_id: lunch.id, amount: 2_500, description: "Almuerzo con Ana" });
    await run("update_movement", { movement_id: lunch.id, amount: 3_000 });
    await run("delete_movement", { movement_id: twice.id });
    await run("deposit_to_savings_goal", { goal_id: car.id, amount: 100 });
    await run("create_savings_goal", { name: "Viaje", target_amount: 5_000, category: "Entretenimiento" });
    await run("add_investment", { type: "plazo_fijo", amount: 50_000, description: "Plazo fijo" });
    await run("add_card_purchase", { total_amount: 9_000, installments: 3, category: "Hogar", description: "Silla", card_id: card.id });

    const undone = await undoChanges(finance, ME, log.changes());

    expect(undone).toEqual(ok({ reverted: log.changes().toReversed(), refused: [], failed: [] }));
    expect(finance.movementsOf(ME)).toEqual([
      expect.objectContaining({ id: lunch.id, amount: 2_000, description: "Almuerzo", date: "2026-12-05" }),
      expect.objectContaining({ id: twice.id, amount: 900, description: "Taxi", date: "2026-12-06" }),
    ]);
    expect(finance.goalsOf(ME)).toEqual([expect.objectContaining({ id: car.id, currentAmount: 250 })]);
    expect(finance.investmentsOf(ME)).toEqual([]);
    expect(finance.purchasesOf(ME)).toEqual([]);
  });

  it("refuses what is of somebody else, and changes nothing of theirs", async () => {
    const { finance, log, run } = setup();
    const car = finance.seedGoal(ME, goal);
    const lunch = finance.seedMovement(ME, { amount: 2_000, date: "2026-12-05" });
    await run("add_movement", coffee);
    await run("deposit_to_savings_goal", { goal_id: car.id, amount: 100 });
    await run("delete_movement", { movement_id: lunch.id });

    const undone = await undoChanges(finance, OTHER, log.changes());

    expect(undone.ok && undone.value.refused).toHaveLength(3);
    expect(finance.movementsOf(ME)).toEqual([expect.objectContaining({ amount: 2_500 })]);
    expect(finance.goalsOf(ME)).toEqual([expect.objectContaining({ currentAmount: 350 })]);
    expect(undone.ok && undone.value.reverted).toEqual([]);
    expect(finance.movementsOf(OTHER)).toEqual([]);

    // Their owner still can.
    const owner = await undoChanges(finance, ME, log.changes());
    expect(owner.ok && owner.value.reverted).toHaveLength(3);
    expect(finance.movementsOf(ME)).toEqual([expect.objectContaining({ id: lunch.id, amount: 2_000 })]);
  });

  it("does not undo twice", async () => {
    const { finance, log, run } = setup();
    await run("add_movement", coffee);
    await undoChanges(finance, ME, log.changes());

    const again = await undoChanges(finance, ME, log.changes());

    expect(again.ok && again.value).toEqual({
      reverted: [],
      refused: log.changes().map((change) => ({ change, reason: "No existe o no es tuyo." })),
      failed: [],
    });
  });

  it("refuses changes that are not what a turn writes", async () => {
    const finance = new InMemoryFinance();

    expect(await undoChanges(finance, ME, [{ kind: "created", table: "user_settings", id: ME }])).toEqual({
      ok: false,
      error: { code: "invalid_changes" },
    });
    expect(await undoChanges(finance, ME, "drop table")).toEqual({ ok: false, error: { code: "invalid_changes" } });
  });

  it("says which ones failed when the storage is not available", async () => {
    const { finance, log, run } = setup();
    await run("add_movement", coffee);
    finance.breakDown();

    const undone = await undoChanges(finance, ME, log.changes());

    expect(undone.ok && undone.value.failed).toEqual(log.changes());
  });
});

describe("undoing what changed after the turn", () => {
  const empty = { name: "Auto", targetAmount: 10_000, currentAmount: 0, currency: "ARS", deadline: "2027-12-01", category: "Auto" };

  it("takes away only what the turn deposited, and keeps the later deposits", async () => {
    const { finance, log, run } = setup();
    const car = finance.seedGoal(ME, empty);
    await run("deposit_to_savings_goal", { goal_id: car.id, amount: 1_000 });
    await finance.depositToGoal(ME, car.id, 100);
    await finance.depositToGoal(ME, car.id, 500);

    const undone = await undoChanges(finance, ME, log.changes());

    expect(undone.ok && undone.value.reverted).toEqual(log.changes());
    expect(finance.goalsOf(ME)).toEqual([expect.objectContaining({ currentAmount: 600 })]);
  });

  it("refuses to take away more than the goal holds now", async () => {
    const { finance, log, run } = setup();
    const car = finance.seedGoal(ME, empty);
    await run("deposit_to_savings_goal", { goal_id: car.id, amount: 1_000 });
    const [goal] = finance.goalsOf(ME);
    if (goal) goal.currentAmount = 200;

    const undone = await undoChanges(finance, ME, log.changes());

    expect(undone.ok && undone.value.refused).toEqual([
      { change: log.changes()[0], reason: "La meta ya no tiene ese monto para restar." },
    ]);
    expect(finance.goalsOf(ME)).toEqual([expect.objectContaining({ currentAmount: 200 })]);
  });

  it("refuses to put back a movement that the person changed after the turn", async () => {
    const { finance, log, run } = setup();
    const bread = finance.seedMovement(ME, { amount: 1_000, category: "Compras", description: "Pan", date: "2026-12-05" });
    await run("update_movement", { movement_id: bread.id, amount: 2_000 });
    const [changed] = finance.movementsOf(ME);
    await finance.updateMovement(ME, bread.id, {
      type: "expense",
      money: { amount: 3_000, original_amount: 3_000, currency: "ARS", exchange_rate: 1, rate_source: "auto", base_currency: "ARS" },
      category: changed?.category ?? "Compras",
      description: "Pan y facturas",
      date: "2026-12-05",
    });

    const undone = await undoChanges(finance, ME, log.changes());

    expect(undone.ok && undone.value.refused).toEqual([
      { change: log.changes()[0], reason: "Cambió después: no se deshizo para no pisar lo nuevo." },
    ]);
    expect(finance.movementsOf(ME)).toEqual([expect.objectContaining({ amount: 3_000, description: "Pan y facturas" })]);
  });

  it("puts back a movement that nobody changed after the turn", async () => {
    const { finance, log, run } = setup();
    const bread = finance.seedMovement(ME, { amount: 1_000, category: "Compras", description: "Pan", date: "2026-12-05" });
    await run("update_movement", { movement_id: bread.id, amount: 2_000, description: "Pan dulce" });

    const undone = await undoChanges(finance, ME, log.changes());

    expect(undone.ok && undone.value.reverted).toEqual(log.changes());
    expect(finance.movementsOf(ME)).toEqual([expect.objectContaining({ amount: 1_000, description: "Pan" })]);
  });
});
