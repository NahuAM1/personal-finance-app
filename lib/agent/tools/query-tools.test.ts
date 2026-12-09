import { describe, expect, it } from "vitest";
import type { JsonObject, JsonValue } from "@/lib/ai/chat-message";
import type { ToolSession } from "@/lib/ai/agent-tool";
import { InMemoryFinance } from "./in-memory-finance";
import { APP_TIME_ZONE } from "@/lib/dates/local-time";
import { createQueryTools } from "./query-tools";

// What the agent reads of the person's money. Every total comes from the store.

const ME = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER = "1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const SESSION: ToolSession = {
  userId: ME,
  timeZone: APP_TIME_ZONE,
  now: new Date("2026-12-07T15:00:00Z"),
  messageId: "m-1",
  heightCm: null,
};

function setup(): { finance: InMemoryFinance; run: (name: string, input: JsonValue) => Promise<JsonObject> } {
  const finance = new InMemoryFinance();
  const tools = createQueryTools(finance);
  const run = async (name: string, input: JsonValue): Promise<JsonObject> => {
    const tool = tools.find((one) => one.name === name);
    if (!tool) throw new Error(`No tool ${name}`);
    return tool.run(input, SESSION);
  };
  return { finance, run };
}

function seedNovember(finance: InMemoryFinance): void {
  finance.seedMovement(ME, { amount: 0.1, category: "Salidas", description: "Chicle", date: "2026-11-03" });
  finance.seedMovement(ME, { amount: 0.2, category: "Salidas", description: "Café con Ana", date: "2026-11-10" });
  finance.seedMovement(ME, { amount: 30_000, category: "Servicios", description: "Luz", date: "2026-11-15" });
  finance.seedMovement(ME, { type: "income", amount: 900_000, category: "Salario", description: "Sueldo", date: "2026-11-01" });
  finance.seedMovement(OTHER, { amount: 7_777, category: "Salidas", description: "Café", date: "2026-11-10" });
}

const NOVEMBER = { from: "2026-11-01", to: "2026-11-30" };

describe("get_totals", () => {
  it("adds up the person's movements of the period in cents, by type and by category", async () => {
    const { finance, run } = setup();
    seedNovember(finance);

    const output = await run("get_totals", NOVEMBER);

    expect(output).toMatchObject({
      ok: true,
      totals: {
        movements: 4,
        by_type: [
          { type: "income", total: 900_000 },
          { type: "expense", total: 30_000.3 },
        ],
        by_category: expect.arrayContaining([{ type: "expense", category: "Salidas", total: 0.3 }]),
      },
    });
  });

  it("finds the category of the app that the model named without its accents", async () => {
    const { finance, run } = setup();
    seedNovember(finance);
    finance.seedMovement(ME, { amount: 500_000, category: "Tecnología", description: "Notebook", date: "2026-11-20" });

    const totals = await run("get_totals", { ...NOVEMBER, category: "tecnologia" });
    const movements = await run("get_movements", { ...NOVEMBER, category: "TECNOLOGIA" });

    expect(totals).toMatchObject({ ok: true, totals: { movements: 1, by_type: [{ type: "expense", total: 500_000 }] } });
    expect(movements).toMatchObject({ ok: true, movements: [{ description: "Notebook", category: "Tecnología" }] });
  });

  it("adds up only what matches the filters", async () => {
    const { finance, run } = setup();
    seedNovember(finance);

    const output = await run("get_totals", { ...NOVEMBER, type: "expense", text: "café" });

    expect(output).toMatchObject({ totals: { movements: 1, by_type: [{ type: "expense", total: 0.2 }] } });
  });

  it.each([
    ["a period backwards", { from: "2026-11-30", to: "2026-11-01" }, "invalid_input"],
    ["a period of more than three years", { from: "2020-01-01", to: "2026-11-30" }, "limit_reached"],
    ["a date that is not a date", { from: "noviembre", to: "2026-11-30" }, "invalid_input"],
  ])("refuses %s", async (_case, input, code) => {
    const { run } = setup();

    expect(await run("get_totals", input)).toMatchObject({ ok: false, error: code });
  });
});

describe("get_movements", () => {
  it("lists the newest with their ids, and says how many more add up to the totals", async () => {
    const { finance, run } = setup();
    seedNovember(finance);

    const output = await run("get_movements", { ...NOVEMBER, type: "expense", limit: 2 });

    expect(output).toMatchObject({
      ok: true,
      movements: [{ description: "Luz" }, { description: "Café con Ana" }],
      totals: { movements: 3, by_type: [{ type: "expense", total: 30_000.3 }] },
      not_listed: 1,
    });
    expect(JSON.stringify(output)).not.toContain("7777");
  });
});

describe("get_installments_due", () => {
  it("is nothing when the person owes nothing", async () => {
    const { run } = setup();

    expect(await run("get_installments_due", { from: "2027-01-01", to: "2027-01-31" })).toEqual({
      ok: true,
      installments: [],
      total_by_currency: [],
    });
  });
});

describe("the lists of the person", () => {
  it("are only theirs", async () => {
    const { finance, run } = setup();
    finance.seedGoal(OTHER, { name: "Moto", targetAmount: 1, currentAmount: 0, currency: "ARS", deadline: "2027-01-01", category: "Auto" });
    const mine = finance.seedGoal(ME, { name: "Viaje", targetAmount: 100, currentAmount: 50, currency: "ARS", deadline: "2027-02-01", category: "Entretenimiento" });

    expect(await run("get_savings_goals", {})).toEqual({
      ok: true,
      goals: [expect.objectContaining({ id: mine.id, progress_percent: 50 })],
    });
    expect(await run("get_investments", {})).toEqual({ ok: true, investments: [] });
    expect(await run("get_card_purchases", {})).toEqual({ ok: true, purchases: [] });
  });

  it("say that the storage is not available", async () => {
    const { finance, run } = setup();
    finance.breakDown();

    expect(await run("get_savings_goals", {})).toEqual({ ok: false, error: "unavailable", message: "No se pudo leer ni guardar ahora. No cambió nada." });
    expect(await run("get_totals", NOVEMBER)).toMatchObject({ ok: false, error: "unavailable" });
  });
});
