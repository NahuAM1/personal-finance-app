import type { JsonObject } from "@/lib/ai/chat-message";
import type { Result } from "@/lib/result";

// How query_database reads with SQL: one SELECT, already checked by sql-guard.ts, over the
// views of the schema `agent` of one person.

export type SqlFailure =
  /** The database refused the SQL (a column that does not exist, a bad date...): the model can fix it. */
  | { code: "refused"; message: string }
  /** The database did not answer. */
  | { code: "unavailable" };

export interface AgentSql {
  /** The rows of a checked SELECT over the views of `userId`: at most `maxRows` + 1. */
  run(userId: string, sql: string, maxRows: number): Promise<Result<JsonObject[], SqlFailure>>;
}

/** SQLSTATE classes of the SQL itself: syntax, names, data, cardinality, features, privileges. */
const SQL_ERROR = /^(42|22|21|0A)/;

/** How the model hears that the database refused its SQL, or that it did not answer. */
export function sqlFailureOf(code: string | undefined, message: string): SqlFailure {
  if (code === "57014") return { code: "refused", message: "La consulta tardó demasiado: simplificala." };
  if (code !== undefined && SQL_ERROR.test(code)) return { code: "refused", message };
  return { code: "unavailable" };
}
