import { describe, expect, it } from "vitest";
import { err, ok } from "@/lib/result";
import type { JsonObject, JsonValue } from "@/lib/ai/chat-message";
import type { ToolSession } from "@/lib/ai/agent-tool";
import { ChangeLog } from "./change-log";
import { InMemoryFinance } from "./in-memory-finance";
import { APP_TIME_ZONE } from "@/lib/dates/local-time";
import type { RateSource } from "./money";
import { createMovementTools } from "./movement-tools";

// The tools that write incomes, expenses and card purchases on the server, and what each of
// them leaves to undo it.

const ME = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER = "1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
// Noon of December 7 in Buenos Aires.
const SESSION: ToolSession = {
  userId: ME,
  timeZone: APP_TIME_ZONE,
  now: new Date("2026-12-07T15:00:00Z"),
  messageId: "m-1",
  heightCm: null,
};

const DOLLAR: RateSource = { rate: async () => ok(1_000) };

function setup(rates: RateSource = DOLLAR): {
  finance: InMemoryFinance;
  log: ChangeLog;
  run: (name: string, input: JsonValue) => Promise<JsonObject>;
} {
  const finance = new InMemoryFinance();
  const log = new ChangeLog();
  const tools = createMovementTools({ finance, rates, log });
  const run = async (name: string, input: JsonValue): Promise<JsonObject> => {
    const tool = tools.find((one) => one.name === name);
    if (!tool) throw new Error(`No tool ${name}`);
    return tool.run(input, SESSION);
  };
  return { finance, log, run };
}

const coffee = { type: "expense", amount: 2_500, category: "salidas", description: "Café", date: "today" };

describe("add_movement", () => {
  it("saves an expense of today in Argentina, in the category of the app, and keeps how to undo it", async () => {
    const { finance, log, run } = setup();

    const output = await run("add_movement", coffee);

    const [saved] = finance.movementsOf(ME);
    expect(saved).toMatchObject({ type: "expense", amount: 2_500, category: "Salidas", date: "2026-12-07" });
    expect(output).toMatchObject({ ok: true, movement: { id: saved?.id, amount: 2_500, category: "Salidas" } });
    expect(log.changes()).toEqual([{ kind: "created", table: "transactions", id: saved?.id }]);
  });

  it("converts another currency at the rate of its day", async () => {
    const { finance, run } = setup();

    const output = await run("add_movement", { ...coffee, amount: 10, currency: "USD", date: "yesterday" });

    expect(finance.movementsOf(ME)).toEqual([
      expect.objectContaining({ amount: 10_000, originalAmount: 10, currency: "USD", date: "2026-12-06" }),
    ]);
    expect(output).toMatchObject({ movement: { amount: 10_000, original_amount: 10, original_currency: "USD" } });
  });

  it.each([
    ["a category that the app does not have", { ...coffee, category: "Criptomonedas" }, "invalid_input"],
    ["an income category for an expense", { ...coffee, category: "Salario" }, "invalid_input"],
    ["a day that did not come yet", { ...coffee, date: "2026-12-08" }, "future"],
    ["a day of more than a year ago", { ...coffee, date: "2025-12-01" }, "too_old"],
    ["a day that does not exist", { ...coffee, date: "2026-02-30" }, "invalid_input"],
    ["an amount of zero", { ...coffee, amount: 0 }, "invalid_input"],
    ["a field that it does not know", { ...coffee, user_id: OTHER }, "invalid_input"],
  ])("refuses %s, and saves nothing", async (_case, input, code) => {
    const { finance, log, run } = setup();

    expect(await run("add_movement", input)).toMatchObject({ ok: false, error: code });
    expect(finance.movementsOf(ME)).toEqual([]);
    expect(log.changes()).toEqual([]);
  });

  it("saves nothing when there is no rate for the currency", async () => {
    const { finance, run } = setup({ rate: async () => err({ code: "unavailable" }) });

    const output = await run("add_movement", { ...coffee, currency: "USD" });

    expect(output).toEqual({
      ok: false,
      error: "unavailable",
      message: "No hay cotización de USD para el 2026-12-07. No se guardó nada.",
    });
    expect(finance.movementsOf(ME)).toEqual([]);
  });

  it("says that the storage is not available", async () => {
    const { finance, log, run } = setup();
    finance.breakDown();

    expect(await run("add_movement", coffee)).toEqual({ ok: false, error: "unavailable", message: "No se pudo leer ni guardar ahora. No cambió nada." });
    expect(log.changes()).toEqual([]);
  });
});

describe("add_card_purchase", () => {
  const fridge = { total_amount: 120_000, installments: 3, category: "Hogar", description: "Heladera" };

  it("saves the purchase with its installments on one of the person's cards", async () => {
    const { finance, log, run } = setup();
    const card = finance.seedCard(ME, { name: "Visa Galicia", network: "visa", lastFour: "1234" });

    const output = await run("add_card_purchase", { ...fridge, card_id: card.id });

    const [purchase] = finance.purchasesOf(ME);
    expect(purchase).toMatchObject({ totalAmount: 120_000, installments: 3, monthlyAmount: 40_000, cardId: card.id });
    expect(finance.installmentsOf(purchase?.id ?? "")).toHaveLength(3);
    expect(output).toMatchObject({ ok: true, purchase: { id: purchase?.id, installments: 3 } });
    expect(log.changes()).toEqual([{ kind: "created", table: "credit_purchases", id: purchase?.id }]);
  });

  it("refuses a card that is not the person's", async () => {
    const { finance, run } = setup();
    const theirs = finance.seedCard(OTHER, { name: "Visa", network: "visa", lastFour: null });

    expect(await run("add_card_purchase", { ...fridge, card_id: theirs.id })).toMatchObject({
      ok: false,
      error: "not_found",
    });
    expect(finance.purchasesOf(ME)).toEqual([]);
  });

  it.each([
    ["no installments", { ...fridge, installments: 0 }, "invalid_input"],
    ["more than 72 installments", { ...fridge, installments: 73 }, "invalid_input"],
    ["an income category", { ...fridge, category: "Salario" }, "invalid_input"],
  ])("refuses %s", async (_case, input, code) => {
    const { finance, run } = setup();

    expect(await run("add_card_purchase", input)).toMatchObject({ ok: false, error: code });
    expect(finance.purchasesOf(ME)).toEqual([]);
  });
});

describe("update_movement", () => {
  it("changes only what is said, and keeps what it was to undo it", async () => {
    const { finance, log, run } = setup();
    const lunch = finance.seedMovement(ME, { amount: 2_000, category: "Salidas", description: "Almuerzo", date: "2026-12-05" });

    const output = await run("update_movement", { movement_id: lunch.id, amount: 2_500 });

    expect(finance.movementsOf(ME)).toEqual([expect.objectContaining({ amount: 2_500, description: "Almuerzo" })]);
    expect(output).toMatchObject({ ok: true, movement: { amount: 2_500 }, before: { amount: 2_000 } });
    expect(log.changes()).toEqual([
      expect.objectContaining({
        kind: "movement_updated",
        table: "transactions",
        id: lunch.id,
        previous: expect.objectContaining({ amount: 2_000, original_amount: 2_000, date: "2026-12-05" }),
      }),
    ]);
  });

  it("keeps a category of before that the app does not offer any more", async () => {
    const { finance, run } = setup();
    const old = finance.seedMovement(ME, { amount: 900, category: "Supermercado", date: "2026-12-01" });

    await run("update_movement", { movement_id: old.id, description: "Coto" });

    expect(finance.movementsOf(ME)).toEqual([expect.objectContaining({ category: "Supermercado", description: "Coto" })]);
  });

  it("does not find a movement of somebody else", async () => {
    const { finance, log, run } = setup();
    const theirs = finance.seedMovement(OTHER, { amount: 100, date: "2026-12-01" });

    expect(await run("update_movement", { movement_id: theirs.id, amount: 1 })).toMatchObject({
      ok: false,
      error: "not_found",
    });
    expect(finance.movementsOf(OTHER)).toEqual([expect.objectContaining({ amount: 100 })]);
    expect(log.changes()).toEqual([]);
  });

  it("refuses a movement that other records depend on, and a card installment", async () => {
    const { finance, run } = setup();
    const linked = finance.seedMovement(ME, { amount: 100, date: "2026-12-01", lock: "Es el pago de un préstamo." });
    const installment = finance.seedMovement(ME, { type: "credit", amount: 100, date: "2026-12-01" });

    expect(await run("update_movement", { movement_id: linked.id, amount: 1 })).toEqual({
      ok: false,
      error: "wrong_type",
      message: "Es el pago de un préstamo. No se cambió nada.",
    });
    expect(await run("update_movement", { movement_id: installment.id, amount: 1 })).toMatchObject({
      ok: false,
      error: "wrong_type",
    });
    expect(finance.movementsOf(ME).map(({ amount }) => amount)).toEqual([100, 100]);
  });

  it("refuses a category of the other type", async () => {
    const { finance, run } = setup();
    const lunch = finance.seedMovement(ME, { amount: 100, category: "Salidas", date: "2026-12-01" });

    expect(await run("update_movement", { movement_id: lunch.id, type: "income" })).toMatchObject({
      ok: false,
      error: "invalid_input",
    });
  });
});

describe("delete_movement", () => {
  it("deletes it, and keeps the whole row to put it back", async () => {
    const { finance, log, run } = setup();
    const twice = finance.seedMovement(ME, { amount: 2_500, description: "Café", date: "2026-12-07" });

    const output = await run("delete_movement", { movement_id: twice.id });

    expect(finance.movementsOf(ME)).toEqual([]);
    expect(output).toMatchObject({ ok: true, deleted: { id: twice.id, amount: 2_500 } });
    expect(log.changes()).toEqual([
      expect.objectContaining({ kind: "movement_deleted", id: twice.id, previous: expect.objectContaining({ amount: 2_500 }) }),
    ]);
  });

  it("refuses one that other records depend on", async () => {
    const { finance, run } = setup();
    const linked = finance.seedMovement(ME, { amount: 100, date: "2026-12-01", lock: "Es parte de un viaje." });

    expect(await run("delete_movement", { movement_id: linked.id })).toMatchObject({ ok: false, error: "wrong_type" });
    expect(finance.movementsOf(ME)).toHaveLength(1);
  });

  it("does not find one of somebody else", async () => {
    const { finance, run } = setup();
    const theirs = finance.seedMovement(OTHER, { amount: 100, date: "2026-12-01" });

    expect(await run("delete_movement", { movement_id: theirs.id })).toMatchObject({ ok: false, error: "not_found" });
    expect(finance.movementsOf(OTHER)).toHaveLength(1);
  });
});
