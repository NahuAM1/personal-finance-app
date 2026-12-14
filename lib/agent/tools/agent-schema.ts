// The views of the schema `agent` (supabase/migrations/20261213210000_agent_query.sql), as the
// model reads them in the description of query_database: what each one holds and what each
// column means. supabase/tests/agent-query.db.test.ts checks that the database has exactly
// these columns, in this order and of these types.

export type AgentColumnType = "uuid" | "date" | "text" | "numeric" | "integer" | "boolean";

export interface AgentColumn {
  name: string;
  type: AgentColumnType;
  /** What it means, when the name does not say it. */
  about?: string;
}

export interface AgentView {
  name: string;
  about: string;
  columns: readonly AgentColumn[];
}

const id: AgentColumn = { name: "id", type: "uuid" };
const currency: AgentColumn = { name: "currency", type: "text", about: "ISO code: ARS, USD, EUR..." };
const originalAmount: AgentColumn = { name: "original_amount", type: "numeric", about: "in currency, as paid" };

export const AGENT_SCHEMA: readonly AgentView[] = [
  {
    name: "movements",
    about:
      "Every income and spending. Spending is type expense plus type credit. Total balance at a day = income - expense - credit of every movement up to that day.",
    columns: [
      id,
      { name: "date", type: "date", about: "day of the movement in Argentina" },
      { name: "month", type: "text", about: "YYYY-MM of date" },
      { name: "type", type: "text", about: "income | expense | credit (paid installment of a card purchase)" },
      { name: "category", type: "text" },
      { name: "description", type: "text" },
      { name: "amount", type: "numeric", about: "in the base currency, always positive" },
      currency,
      originalAmount,
      { name: "exchange_rate", type: "numeric", about: "base currency units for one unit of currency" },
    ],
  },
  {
    name: "investments",
    about:
      "Investments. Creating one writes no movement: while active (start_date <= day and not liquidated by then) its amount is not liquid money. Liquidating one writes the gain or loss as a movement.",
    columns: [
      id,
      { name: "type", type: "text", about: "plazo_fijo, fci, bonos, acciones, crypto, cedears..." },
      { name: "description", type: "text" },
      { name: "amount", type: "numeric", about: "invested, in the base currency" },
      currency,
      originalAmount,
      { name: "start_date", type: "date" },
      { name: "maturity_date", type: "date" },
      { name: "annual_rate", type: "numeric", about: "percent" },
      { name: "estimated_return", type: "numeric" },
      { name: "is_liquidated", type: "boolean" },
      { name: "liquidation_date", type: "date" },
      { name: "actual_return", type: "numeric" },
    ],
  },
  {
    name: "savings_goals",
    about:
      "Savings goals. current_amount is what each holds today, in its currency: there is no history of deposits, so for a past day only today's amount of the goals created by then is known.",
    columns: [
      id,
      { name: "name", type: "text" },
      { name: "category", type: "text" },
      { name: "target_amount", type: "numeric" },
      { name: "current_amount", type: "numeric" },
      currency,
      { name: "deadline", type: "date" },
      { name: "created_on", type: "date" },
    ],
  },
  {
    name: "cards",
    about: "Credit cards.",
    columns: [id, { name: "name", type: "text" }, { name: "network", type: "text", about: "visa, mastercard, amex..." }],
  },
  {
    name: "card_purchases",
    about: "Credit card purchases in installments.",
    columns: [
      id,
      { name: "card_id", type: "uuid", about: "cards.id" },
      { name: "description", type: "text" },
      { name: "category", type: "text" },
      { name: "total_amount", type: "numeric", about: "in the base currency" },
      { name: "monthly_amount", type: "numeric", about: "in the base currency" },
      { name: "installments", type: "integer" },
      { name: "start_date", type: "date" },
      currency,
      originalAmount,
    ],
  },
  {
    name: "card_installments",
    about: "Each installment of a card purchase. Paying one writes a movement of type credit.",
    columns: [
      id,
      { name: "purchase_id", type: "uuid", about: "card_purchases.id" },
      { name: "number", type: "integer" },
      { name: "due_date", type: "date" },
      { name: "amount", type: "numeric", about: "in the base currency" },
      currency,
      originalAmount,
      { name: "paid", type: "boolean" },
      { name: "paid_date", type: "date" },
    ],
  },
  {
    name: "loans",
    about: "Loans.",
    columns: [
      id,
      { name: "loan_type", type: "text", about: "given (they lent) | received (they borrowed) | payment_plan" },
      { name: "counterparty", type: "text" },
      { name: "description", type: "text" },
      { name: "principal_amount", type: "numeric" },
      { name: "interest_rate", type: "numeric", about: "percent" },
      { name: "total_amount", type: "numeric" },
      { name: "installments_count", type: "integer" },
      { name: "status", type: "text", about: "active | completed" },
      { name: "start_date", type: "date" },
      { name: "due_date", type: "date" },
      currency,
      originalAmount,
    ],
  },
  {
    name: "loan_payments",
    about: "Each payment of a loan.",
    columns: [
      id,
      { name: "loan_id", type: "uuid", about: "loans.id" },
      { name: "number", type: "integer" },
      { name: "due_date", type: "date" },
      { name: "amount", type: "numeric" },
      currency,
      originalAmount,
      { name: "paid", type: "boolean" },
      { name: "paid_date", type: "date" },
    ],
  },
  {
    name: "services",
    about: "Fixed services they pay every month (rent, electricity, phone...).",
    columns: [
      id,
      { name: "name", type: "text" },
      { name: "amount", type: "numeric", about: "in the base currency" },
      currency,
      originalAmount,
      { name: "due_day", type: "integer", about: "day of the month" },
      { name: "mode", type: "text", about: "automatic | manual" },
      { name: "is_active", type: "boolean" },
      { name: "notes", type: "text" },
    ],
  },
  {
    name: "tickets",
    about: "Scanned receipts.",
    columns: [
      id,
      { name: "store_name", type: "text" },
      { name: "total_amount", type: "numeric" },
      { name: "ticket_date", type: "date" },
      { name: "notes", type: "text" },
    ],
  },
  {
    name: "ticket_items",
    about: "Products of a scanned receipt.",
    columns: [
      id,
      { name: "ticket_id", type: "uuid", about: "tickets.id" },
      { name: "product_name", type: "text" },
      { name: "quantity", type: "numeric" },
      { name: "unit_price", type: "numeric" },
      { name: "total_price", type: "numeric" },
      { name: "category", type: "text" },
    ],
  },
  {
    name: "exchange_rates",
    about: "Rates of other currencies, the same for everybody.",
    columns: [
      { name: "rate_date", type: "date" },
      currency,
      { name: "rate_type", type: "text", about: "oficial | blue | bolsa | tarjeta" },
      { name: "ars_per_unit", type: "numeric", about: "pesos for one unit of currency" },
    ],
  },
];

/** The views, one per line, as the model reads them: name(column type: meaning, ...): what it holds. */
export function describeAgentSchema(): string {
  return AGENT_SCHEMA.map(({ name, about, columns }) => {
    const listed = columns
      .map((column) => `${column.name} ${column.type}${column.about ? `: ${column.about}` : ""}`)
      .join("; ");
    return `- ${name}(${listed}). ${about}`;
  }).join("\n");
}
