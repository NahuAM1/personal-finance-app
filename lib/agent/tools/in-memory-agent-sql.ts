import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import type { JsonObject } from "@/lib/ai/chat-message";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import { AGENT_SCHEMA } from "./agent-schema";
import type { InMemoryFinance } from "./in-memory-finance";
import { sqlFailureOf } from "./sql-ports";
import type { AgentSql, SqlFailure } from "./sql-ports";

// query_database for the tests and the evals: the SQL of the model runs on Postgres 17 in
// WebAssembly (PGlite), over tables with the columns of the views of the schema `agent`, filled
// with what an InMemoryFinance holds for the person at the moment of the query. What the store
// does not keep (dates of liquidation, of creation of a goal) is null. One database serves the
// whole process, one query at a time: starting one takes a second or two.

type Cell = string | number | boolean | null;
type Rows = Record<string, Cell>[];

/** The SQLSTATE of an error of Postgres. */
function codeOf(error: Error): string | undefined {
  return "code" in error && typeof error.code === "string" ? error.code : undefined;
}

let shared: Promise<PGlite> | null = null;
let queue: Promise<void> = Promise.resolve();

function open(): Promise<PGlite> {
  shared ??= (async () => {
    const db = new PGlite();
    const tables = AGENT_SCHEMA.map(
      ({ name, columns }) => `create table agent.${name} (${columns.map((column) => `${column.name} ${column.type}`).join(", ")});`,
    ).join("\n");
    await db.exec(`create schema agent;\n${tables}
      set search_path = agent, pg_catalog;
      set timezone = 'America/Argentina/Buenos_Aires';`);
    return db;
  })();
  return shared;
}

/** One after another: each query first fills the tables with the records of its person. */
function serialized<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/** Starts the database before a test needs it, so its first query is not slow. */
export async function warmAgentSql(): Promise<void> {
  await open();
}

export class InMemoryAgentSql implements AgentSql {
  private readonly finance: InMemoryFinance;

  constructor(finance: InMemoryFinance) {
    this.finance = finance;
  }

  run(userId: string, sql: string, maxRows: number): Promise<Result<JsonObject[], SqlFailure>> {
    return serialized(() => this.runAlone(userId, sql, maxRows));
  }

  private async runAlone(userId: string, sql: string, maxRows: number): Promise<Result<JsonObject[], SqlFailure>> {
    const db = await open();
    await this.fill(db, userId);
    try {
      await db.exec("begin read only;");
      const { rows } = await db.query<{ found: JsonObject[] }>(
        `select coalesce(jsonb_agg(to_jsonb(found)), '[]'::jsonb) as found
           from (select * from (\n${sql}\n) as asked limit ${maxRows + 1}) as found`,
      );
      return ok(rows[0]?.found ?? []);
    } catch (error) {
      return err(error instanceof Error ? sqlFailureOf(codeOf(error), error.message) : sqlFailureOf(undefined, ""));
    } finally {
      await db.exec("rollback;");
    }
  }

  /** The tables hold the records of `userId` now, and nobody else's. */
  private async fill(db: PGlite, userId: string): Promise<void> {
    const records = await this.recordsOf(userId);
    await db.exec(AGENT_SCHEMA.map(({ name }) => `delete from agent.${name};`).join("\n"));
    for (const { name, columns } of AGENT_SCHEMA) {
      for (const row of records[name] ?? []) {
        const names = columns.map((column) => column.name);
        const placeholders = names.map((_, index) => `$${index + 1}`).join(", ");
        await db.query(
          `insert into agent.${name} (${names.join(", ")}) values (${placeholders})`,
          names.map((column) => row[column] ?? null),
        );
      }
    }
  }

  private async recordsOf(userId: string): Promise<Record<string, Rows>> {
    const cards = await this.finance.cards(userId);
    const purchases = this.finance.purchasesOf(userId);
    return {
      movements: this.finance.movementsOf(userId).map((movement) => ({
        id: movement.id,
        date: movement.date,
        month: movement.date.slice(0, 7),
        type: movement.type,
        category: movement.category,
        description: movement.description,
        amount: movement.amount,
        currency: movement.currency,
        original_amount: movement.originalAmount,
        exchange_rate: movement.originalAmount === 0 ? 1 : movement.amount / movement.originalAmount,
      })),
      investments: this.finance.investmentsOf(userId).map((investment) => ({
        id: investment.id,
        type: investment.type,
        description: investment.description,
        amount: investment.amount,
        currency: investment.currency,
        original_amount: investment.originalAmount,
        start_date: investment.startDate,
        is_liquidated: investment.isLiquidated,
      })),
      savings_goals: this.finance.goalsOf(userId).map((goal) => ({
        id: goal.id,
        name: goal.name,
        category: goal.category,
        target_amount: goal.targetAmount,
        current_amount: goal.currentAmount,
        currency: goal.currency,
        deadline: goal.deadline,
      })),
      cards: (cards.ok ? cards.value : []).map(({ id, name, network }) => ({ id, name, network })),
      card_purchases: purchases.map((purchase) => ({
        id: purchase.id,
        card_id: purchase.cardId,
        description: purchase.description,
        category: purchase.category,
        total_amount: purchase.totalAmount,
        monthly_amount: purchase.monthlyAmount,
        installments: purchase.installments,
        start_date: purchase.startDate,
        currency: purchase.currency,
      })),
      card_installments: purchases.flatMap((purchase) =>
        this.finance.installmentsOf(purchase.id).map((installment) => ({
          id: randomUUID(),
          purchase_id: installment.purchaseId,
          number: installment.number,
          due_date: installment.dueDate,
          amount: installment.amount,
          currency: installment.currency,
          paid: false,
        })),
      ),
    };
  }
}
