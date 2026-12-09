import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ok } from "@/lib/result";
import type { JsonObject } from "@/lib/ai/chat-message";
import { DataApiStub, stubServerClient } from "@/lib/ai/testing/data-api-stub";
import type { Change, DeletedMovement, MovementSnapshot } from "./finance-ports";
import { SupabaseFinance } from "./supabase-finance";

// The finances of a person through their own client, with only the network under it fake:
// every query names the person, besides the policies of the tables.

const ME = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER = "1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const LUNCH = "5b1f9c2e-6a7d-4e8f-9a0b-1c2d3e4f5a6b";

const lunchRow = {
  id: LUNCH,
  type: "expense",
  amount: 2_000,
  original_amount: 2_000,
  currency: "ARS",
  category: "Salidas",
  description: "Almuerzo",
  date: "2026-12-05",
};

const lunchSnapshot: DeletedMovement = {
  type: "expense",
  amount: 2_000,
  original_amount: 2_000,
  currency: "ARS",
  exchange_rate: 1,
  rate_source: "auto",
  base_currency: "ARS",
  category: "Salidas",
  description: "Almuerzo",
  date: "2026-12-05",
  created_at: "2026-12-05T13:00:00+00:00",
  is_recurring: null,
  paid: null,
  due_date: null,
  installments: null,
  current_installment: null,
};

/** As a movement is read before it is changed. */
const lunchRead: MovementSnapshot = {
  type: "expense",
  amount: 2_000,
  original_amount: 2_000,
  currency: "ARS",
  exchange_rate: 1,
  rate_source: "auto",
  base_currency: "ARS",
  category: "Salidas",
  description: "Almuerzo",
  date: "2026-12-05",
};

const GOAL = "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f";

function goalRow(currentAmount: number): JsonObject {
  return { id: GOAL, name: "Auto", target_amount: 10_000, current_amount: currentAmount, currency: "ARS", deadline: "2027-12-31", category: "Auto" };
}

let api: DataApiStub;
let finance: SupabaseFinance;
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  api = new DataApiStub();
  api.install();
  finance = new SupabaseFinance(stubServerClient());
});

afterEach(() => {
  vi.unstubAllGlobals();
  errors.mockRestore();
});

/** Every call to the table was filtered by the person. */
function allOf(request: string, filter: string): boolean {
  const calls = api.to(request);
  return calls.length > 0 && calls.every(({ path }) => path.includes(filter));
}

describe("reading", () => {
  it("asks the database for the totals in cents, with the filters, and orders them as the app does", async () => {
    api.reply("POST /rest/v1/rpc/month_totals", 200, {
      count: 3,
      by_type: [{ type: "expense", cents: 30 }, { type: "income", cents: 100_000 }],
      by_currency: [{ type: "expense", currency: "USD", cents: 10 }, { type: "expense", currency: "ARS", cents: 20 }],
      by_category: [{ type: "expense", category: "Compras", cents: 10 }, { type: "expense", category: "Salidas", cents: 20 }],
      by_month: [{ type: "expense", month: "2026-11", cents: 30 }],
    });

    const totals = await finance.totals(ME, { from: "2026-11-01", to: "2026-11-30", type: "expense", category: null, text: "50%_off*" });

    expect(totals).toEqual(
      ok({
        from: "2026-11-01",
        to: "2026-11-30",
        count: 3,
        byType: [{ type: "income", total: 1_000 }, { type: "expense", total: 0.3 }],
        byCurrency: [{ type: "expense", currency: "ARS", total: 0.2 }, { type: "expense", currency: "USD", total: 0.1 }],
        byCategory: [{ type: "expense", category: "Salidas", total: 0.2 }, { type: "expense", category: "Compras", total: 0.1 }],
        byMonth: [{ month: "2026-11", type: "expense", total: 0.3 }],
      }),
    );
    // The person is the one of the session (auth.uid()); the text goes as it is, not as a pattern.
    expect(api.bodiesOf("POST /rest/v1/rpc/month_totals")).toEqual([
      { period_from: "2026-11-01", period_to: "2026-11-30", movement_type: "expense", movement_category: null, description_text: "50%_off*" },
    ]);
    expect(api.to("GET /rest/v1/transactions")).toEqual([]);
  });

  it("is unavailable when the totals of the database are not what it expects", async () => {
    api.reply("POST /rest/v1/rpc/month_totals", 200, { count: 1, by_type: [{ type: "loan", cents: 1 }] });

    const totals = await finance.totals(ME, { from: "2026-11-01", to: "2026-11-30", type: null, category: null, text: null });

    expect(totals).toEqual({ ok: false, error: { code: "unavailable" } });
  });

  it("reads the installments due only of the person's purchases", async () => {
    api.reply("GET /rest/v1/credit_installments", 200, [
      {
        credit_purchase_id: "p-1",
        installment_number: 2,
        due_date: "2027-01-10",
        amount: 40_000,
        currency: "ARS",
        credit_purchases: { description: "Heladera", installments: 3 },
      },
    ]);

    const due = await finance.installmentsDue(ME, "2027-01-01", "2027-01-31");

    expect(due).toEqual(
      ok([{ purchaseId: "p-1", description: "Heladera", number: 2, of: 3, dueDate: "2027-01-10", amount: 40_000, currency: "ARS" }]),
    );
    expect(allOf("GET /rest/v1/credit_installments", `credit_purchases.user_id=eq.${ME}`)).toBe(true);
  });

  it("is unavailable when the database fails, and logs only the operation", async () => {
    api.reply("GET /rest/v1/expense_plans", 500, { code: "XX000", message: "Almuerzo con Ana", details: "secret" });

    expect(await finance.savingsGoals(ME)).toEqual({ ok: false, error: { code: "unavailable" } });
    expect(JSON.stringify(errors.mock.calls)).not.toMatch(/Almuerzo|secret/);
  });

  it("is unavailable when a row is not what it expects", async () => {
    api.reply("GET /rest/v1/cards", 200, [{ id: "c-1", name: "Visa", network: "diners", last_four: null }]);

    expect(await finance.cards(ME)).toEqual({ ok: false, error: { code: "unavailable" } });
  });

  it("locks a movement that other records point at", async () => {
    api.reply("GET /rest/v1/transactions", 200, [
      { type: "expense", service_id: "s-1", ticket_id: null, parent_transaction_id: null },
    ]);
    for (const table of ["credit_installments", "investments", "loans", "loan_payments", "trip_expenses"]) {
      api.reply(`HEAD /rest/v1/${table}`, 200, []);
    }

    const lock = await finance.lockOf(ME, LUNCH);

    expect(lock.ok && typeof lock.value).toBe("string");
    expect(allOf("GET /rest/v1/transactions", `user_id=eq.${ME}`)).toBe(true);
    expect(allOf("HEAD /rest/v1/loans", `transaction_id=eq.${LUNCH}`)).toBe(true);
    // Only the records of the person: theirs, or of their purchases and loans.
    expect(allOf("HEAD /rest/v1/credit_installments", `credit_purchases.user_id=eq.${ME}`)).toBe(true);
    expect(allOf("HEAD /rest/v1/investments", `user_id=eq.${ME}`)).toBe(true);
    expect(allOf("HEAD /rest/v1/loans", `user_id=eq.${ME}`)).toBe(true);
    expect(allOf("HEAD /rest/v1/loan_payments", `loans.user_id=eq.${ME}`)).toBe(true);
  });
});

describe("writing", () => {
  it("saves a movement as the person's, and keeps how to undo it", async () => {
    api.reply("POST /rest/v1/transactions", 200, [lunchRow]);
    api.reply("GET /rest/v1/transactions", 200, []);

    const written = await finance.addMovement(ME, {
      type: "expense",
      money: { amount: 2_000, original_amount: 2_000, currency: "ARS", exchange_rate: 1, rate_source: "auto", base_currency: "ARS" },
      category: "Salidas",
      description: "Almuerzo",
      date: "2026-12-05",
    });

    expect(written.ok && written.value.change).toEqual({ kind: "created", table: "transactions", id: LUNCH });
    expect(api.bodiesOf("POST /rest/v1/transactions")).toEqual([
      expect.objectContaining({ user_id: ME, amount: 2_000, category: "Salidas", date: "2026-12-05" }),
    ]);
  });

  it("deletes a movement of the person, and keeps the whole row and its owner", async () => {
    api.reply("GET /rest/v1/transactions", 200, [lunchSnapshot]);
    api.reply("DELETE /rest/v1/transactions", 200, [lunchRow]);

    const deleted = await finance.deleteMovement(ME, LUNCH);

    expect(deleted.ok && deleted.value?.change).toEqual({
      kind: "movement_deleted",
      table: "transactions",
      id: LUNCH,
      owner: ME,
      previous: lunchSnapshot,
    });
    expect(allOf("DELETE /rest/v1/transactions", `user_id=eq.${ME}`)).toBe(true);
    expect(allOf("DELETE /rest/v1/transactions", "type=in.(income,expense)")).toBe(true);
  });

  it("changes a movement of the person only while it holds what was read", async () => {
    api.reply("GET /rest/v1/transactions", 200, [lunchRead]);
    api.reply("PATCH /rest/v1/transactions", 200, [{ ...lunchRead, id: LUNCH, amount: 2_500, original_amount: 2_500 }]);

    const changed = await finance.updateMovement(ME, LUNCH, {
      type: "expense",
      money: { amount: 2_500, original_amount: 2_500, currency: "ARS", exchange_rate: 1, rate_source: "auto", base_currency: "ARS" },
      category: "Salidas",
      description: "Almuerzo",
      date: "2026-12-05",
    });

    expect(changed.ok && changed.value?.change).toEqual({
      kind: "movement_updated",
      table: "transactions",
      id: LUNCH,
      previous: lunchRead,
      current: { ...lunchRead, amount: 2_500, original_amount: 2_500 },
    });
    expect(allOf("GET /rest/v1/transactions", `user_id=eq.${ME}`)).toBe(true);
    const [update] = api.to("PATCH /rest/v1/transactions");
    const filters = [`id=eq.${LUNCH}`, `user_id=eq.${ME}`, "type=in.(income,expense)", "&amount=eq.2000", "description=eq.Almuerzo"];
    for (const filter of filters) expect(update?.path).toContain(filter);
  });

  it("deposits to a goal of the person only over the amount that it read", async () => {
    api.reply("GET /rest/v1/expense_plans", 200, [goalRow(250)]);
    api.reply("PATCH /rest/v1/expense_plans", 200, [goalRow(350)]);

    const deposited = await finance.depositToGoal(ME, GOAL, 100);

    expect(deposited.ok && deposited.value?.change).toEqual({ kind: "goal_deposited", table: "expense_plans", id: GOAL, amount: 100 });
    expect(allOf("GET /rest/v1/expense_plans", `user_id=eq.${ME}`)).toBe(true);
    expect(allOf("PATCH /rest/v1/expense_plans", `user_id=eq.${ME}`)).toBe(true);
    expect(allOf("PATCH /rest/v1/expense_plans", "current_amount=eq.250")).toBe(true);
    expect(api.bodiesOf("PATCH /rest/v1/expense_plans")).toEqual([{ current_amount: 350 }]);
  });

  it("does not delete a card installment", async () => {
    api.reply("GET /rest/v1/transactions", 200, [{ ...lunchSnapshot, type: "credit" }]);

    expect(await finance.deleteMovement(ME, LUNCH)).toEqual(ok(null));
    expect(api.to("DELETE /rest/v1/transactions")).toEqual([]);
  });
});

describe("undoing", () => {
  const created: Change = { kind: "created", table: "transactions", id: LUNCH };

  it("removes what was created, only if it is the person's", async () => {
    api.reply("DELETE /rest/v1/transactions", 200, [{ id: LUNCH }]);
    api.reply("GET /rest/v1/transactions", 200, []);

    expect(await finance.revert(ME, created)).toEqual(ok({ status: "reverted" }));
    expect(allOf("DELETE /rest/v1/transactions", `user_id=eq.${ME}`)).toBe(true);
  });

  it("refuses what nothing of the person matches", async () => {
    api.reply("DELETE /rest/v1/transactions", 200, []);

    expect(await finance.revert(OTHER, created)).toEqual(ok({ status: "refused", reason: "No existe o no es tuyo." }));
  });

  it("removes a goal as the app does: it is marked deleted", async () => {
    api.reply("PATCH /rest/v1/expense_plans", 200, [{ id: LUNCH }]);

    expect(await finance.revert(ME, { kind: "created", table: "expense_plans", id: LUNCH })).toEqual(ok({ status: "reverted" }));
    expect(api.bodiesOf("PATCH /rest/v1/expense_plans")).toEqual([{ deleted_at: expect.any(String) }]);
    expect(allOf("PATCH /rest/v1/expense_plans", `user_id=eq.${ME}`)).toBe(true);
  });

  it("puts back a changed movement only while it holds what the change left", async () => {
    const current = { ...lunchRead, amount: 2_500, original_amount: 2_500, description: "Almuerzo con Ana" };
    api.reply("PATCH /rest/v1/transactions", 200, [{ id: LUNCH }]);
    api.reply("GET /rest/v1/transactions", 200, []);

    const reverted = await finance.revert(ME, { kind: "movement_updated", table: "transactions", id: LUNCH, previous: lunchRead, current });

    expect(reverted).toEqual(ok({ status: "reverted" }));
    const [update] = api.to("PATCH /rest/v1/transactions");
    const filters = [`user_id=eq.${ME}`, "type=in.(income,expense)", "&amount=eq.2500", "description=eq.Almuerzo+con+Ana"];
    for (const filter of filters) expect(update?.path).toContain(filter);
    expect(update?.body).toEqual(lunchRead);
  });

  it("takes a deposit out of a goal of the person only over the amount that it read", async () => {
    api.reply("GET /rest/v1/expense_plans", 200, [goalRow(1_600)]);
    api.reply("PATCH /rest/v1/expense_plans", 200, [{ id: GOAL }]);

    const reverted = await finance.revert(ME, { kind: "goal_deposited", table: "expense_plans", id: GOAL, amount: 1_000 });

    expect(reverted).toEqual(ok({ status: "reverted" }));
    expect(api.bodiesOf("PATCH /rest/v1/expense_plans")).toEqual([{ current_amount: 600 }]);
    expect(allOf("GET /rest/v1/expense_plans", `user_id=eq.${ME}`)).toBe(true);
    expect(allOf("PATCH /rest/v1/expense_plans", `user_id=eq.${ME}`)).toBe(true);
    expect(allOf("PATCH /rest/v1/expense_plans", "current_amount=eq.1600")).toBe(true);
  });

  it.each(["transactions", "credit_purchases", "investments"] as const)(
    "removes a record of %s that was created only if it is the person's",
    async (table) => {
      api.reply(`DELETE /rest/v1/${table}`, 200, [{ id: LUNCH }]);
      api.reply("GET /rest/v1/transactions", 200, []);

      expect(await finance.revert(ME, { kind: "created", table, id: LUNCH })).toEqual(ok({ status: "reverted" }));
      expect(allOf(`DELETE /rest/v1/${table}`, `user_id=eq.${ME}`)).toBe(true);
    },
  );

  it("puts back a deleted movement only for its owner, and never over a taken id", async () => {
    const deleted: Change = { kind: "movement_deleted", table: "transactions", id: LUNCH, owner: ME, previous: lunchSnapshot };

    expect(await finance.revert(OTHER, deleted)).toEqual(ok({ status: "refused", reason: "No existe o no es tuyo." }));
    expect(api.calls).toEqual([]);

    api.reply("POST /rest/v1/transactions", 409, { code: "23505", message: "duplicate key" });
    expect(await finance.revert(ME, deleted)).toEqual(ok({ status: "refused", reason: "Ya hay un movimiento con ese id." }));
    expect(api.bodiesOf("POST /rest/v1/transactions")).toEqual([
      expect.objectContaining({ id: LUNCH, user_id: ME, amount: 2_000, created_at: "2026-12-05T13:00:00+00:00" }),
    ]);
  });
});
