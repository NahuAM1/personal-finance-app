import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Failure } from "@/lib/result";
import { defineTool, lineOfText, maybe } from "@/lib/ai/agent-tool";
import type { AgentTool, ToolError } from "@/lib/ai/agent-tool";
import { buildAgentCreditPurchase } from "@/lib/agent/credit-purchase-builder";
import type { ChangeLog } from "./change-log";
import { describeMovement, describePurchase } from "./describe";
import type { FinanceStore, Movement } from "./finance-ports";
import { amountSchema, currencySchema, moneyOf } from "./money";
import type { RateSource } from "./money";
import { categoryOf, categorySchema, notFound, recordIdSchema, unavailable, wrongCategory } from "./tool-parts";
import { PAST_DAYS, dateSchema, resolveDay } from "./when";

// The movements that the agent writes for the person of the session, in the same turn, as
// AUREN's entry tools: each write is recorded in the change log so that it can be undone.

export interface MovementToolDeps {
  finance: FinanceStore;
  rates: RateSource;
  log: ChangeLog;
}

/** The first installment of a purchase may fall in the next two months. */
const PURCHASE_DAYS = { daysBack: 366, daysAhead: 62 };
const MAX_INSTALLMENTS = 72;

const movementTypeSchema = z.enum(["expense", "income"]);
const descriptionSchema = lineOfText(200).describe("Short, in the person's words.");
const movementIdField = recordIdSchema.describe("The id of <recent_movements> or of get_movements.");

function locked(reason: string): Failure<ToolError> {
  return err({ code: "wrong_type", message: `${reason} No se cambió nada.` });
}

export function createMovementTools({ finance, rates, log }: MovementToolDeps): AgentTool[] {
  return [
    defineTool({
      name: "add_movement",
      description:
        "Records an expense or an income that already happened. One call per movement. Not for card purchases in installments.",
      inputSchema: z.strictObject({
        type: movementTypeSchema,
        amount: amountSchema,
        currency: maybe(currencySchema),
        category: categorySchema,
        description: descriptionSchema,
        date: maybe(dateSchema),
      }),
      async handle({ type, amount, currency, category: said, description, date }, { userId, now }) {
        const day = resolveDay(date, now, PAST_DAYS);
        if (!day.ok) return day;
        const category = categoryOf(type, said);
        if (!category) return wrongCategory(type);
        const settings = await finance.settings(userId);
        if (!settings.ok) return unavailable();
        const money = await moneyOf(rates, settings.value, { amount, currency, date: day.value });
        if (!money.ok) return money;

        const written = await finance.addMovement(userId, {
          type,
          money: money.value,
          category,
          description,
          date: day.value,
        });
        if (!written.ok) return unavailable();
        log.record(written.value.change);
        return ok({ movement: describeMovement(written.value.value, settings.value.baseCurrency) });
      },
    }),

    defineTool({
      name: "add_card_purchase",
      description:
        "Records a credit card purchase in installments (cuotas). The app splits it into monthly installments.",
      inputSchema: z.strictObject({
        total_amount: amountSchema.describe("The total of the purchase, in the base currency."),
        installments: z.int().min(1).max(MAX_INSTALLMENTS),
        category: categorySchema.describe("One of the expense categories."),
        description: descriptionSchema,
        start_date: maybe(dateSchema).describe("The day of the purchase. Default: today."),
        card_id: maybe(recordIdSchema).describe("The id of one of the cards of <person_profile>."),
      }),
      async handle(input, { userId, now }) {
        const day = resolveDay(input.start_date, now, PURCHASE_DAYS);
        if (!day.ok) return day;
        const category = categoryOf("expense", input.category);
        if (!category) return wrongCategory("expense");
        const [settings, cards] = await Promise.all([finance.settings(userId), finance.cards(userId)]);
        if (!settings.ok || !cards.ok) return unavailable();
        const cardId = input.card_id;
        if (cardId !== null && !cards.value.some(({ id }) => id === cardId)) return notFound("tarjeta");

        const records = buildAgentCreditPurchase(
          {
            action: "credit_purchase",
            description: input.description,
            category,
            totalAmount: input.total_amount,
            installments: input.installments,
            startDate: day.value,
            cardId,
          },
          userId,
        );
        const written = await finance.addCreditPurchase(userId, records);
        if (!written.ok) return unavailable();
        log.record(written.value.change);
        const first = records.installments[0]?.due_date ?? day.value;
        return ok({ purchase: describePurchase(written.value.value), first_due_date: first });
      },
    }),

    defineTool({
      name: "update_movement",
      description:
        "Corrects an income or an expense that is already recorded. Use it instead of recording it again. Send only what changes.",
      inputSchema: z.strictObject({
        movement_id: movementIdField,
        type: maybe(movementTypeSchema),
        amount: maybe(amountSchema),
        currency: maybe(currencySchema),
        category: maybe(categorySchema),
        description: maybe(descriptionSchema),
        date: maybe(dateSchema),
      }),
      async handle(input, { userId, now }) {
        const [found, lock, settings] = await Promise.all([
          finance.findMovement(userId, input.movement_id),
          finance.lockOf(userId, input.movement_id),
          finance.settings(userId),
        ]);
        if (!found.ok || !lock.ok || !settings.ok) return unavailable();
        const current = found.value;
        if (!current) return notFound("movimiento");
        if (lock.value !== null || current.type === "credit") {
          return locked(lock.value ?? "Solo se pueden cambiar ingresos y gastos.");
        }

        const day = input.date === null ? ok(current.date) : resolveDay(input.date, now, PAST_DAYS);
        if (!day.ok) return day;
        const type = input.type ?? current.type;
        // A category of before, that the app does not offer any more, stays when nobody changes it.
        const keepsCategory = input.category === null && type === current.type;
        const category = keepsCategory ? current.category : categoryOf(type, input.category ?? current.category);
        if (!category) return wrongCategory(type);

        const moneyChanged = input.amount !== null || input.currency !== null || day.value !== current.date;
        const money = moneyChanged
          ? await moneyOf(rates, settings.value, {
              amount: input.amount ?? current.originalAmount,
              currency: input.currency ?? current.currency,
              date: day.value,
            })
          : ok(null);
        if (!money.ok) return money;

        const updated = await finance.updateMovement(userId, current.id, {
          type,
          money: money.value,
          category,
          description: input.description ?? current.description,
          date: day.value,
        });
        if (!updated.ok) return unavailable();
        if (!updated.value) return notFound("movimiento");
        log.record(updated.value.change);
        const { baseCurrency } = settings.value;
        return ok({
          movement: describeMovement(updated.value.value, baseCurrency),
          before: describeMovement(current, baseCurrency),
        });
      },
    }),

    defineTool({
      name: "delete_movement",
      description:
        "Deletes an income or an expense, when the person says that it did not happen or was recorded twice.",
      inputSchema: z.strictObject({ movement_id: movementIdField }),
      async handle({ movement_id: id }, { userId }) {
        const [lock, settings] = await Promise.all([finance.lockOf(userId, id), finance.settings(userId)]);
        if (!lock.ok || !settings.ok) return unavailable();
        if (lock.value !== null) return locked(lock.value);
        const deleted = await finance.deleteMovement(userId, id);
        if (!deleted.ok) return unavailable();
        if (!deleted.value) return notFound("movimiento");
        log.record(deleted.value.change);
        const movement: Movement = deleted.value.value;
        return ok({ deleted: describeMovement(movement, settings.value.baseCurrency) });
      },
    }),
  ];
}
