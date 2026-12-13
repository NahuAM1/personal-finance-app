import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { jsonObjectSchema } from "@/lib/ai/chat-message";
import type { JsonObject } from "@/lib/ai/chat-message";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Database } from "@/types/database";
import { sqlFailureOf } from "./sql-ports";
import type { AgentSql, SqlFailure } from "./sql-ports";

// query_database against Supabase: public.agent_query, on the person's own client, so the
// policies of every table apply and it only reads the views of that person
// (supabase/migrations/20261213210000_agent_query.sql).

/** Under the time of a tool; the database cuts a statement of `authenticated` at 8 s. */
const QUERY_MS = 10_000;

const rowsSchema = z.array(jsonObjectSchema);

export class SupabaseAgentSql implements AgentSql {
  constructor(private readonly client: SupabaseClient<Database>) {}

  async run(_userId: string, sql: string, maxRows: number): Promise<Result<JsonObject[], SqlFailure>> {
    try {
      const { data, error } = await this.client
        .rpc("agent_query", { query: sql, max_rows: maxRows })
        .abortSignal(AbortSignal.timeout(QUERY_MS));
      if (error) {
        const failure = sqlFailureOf(error.code, error.message);
        if (failure.code === "unavailable") console.error("Agent SQL: the database did not answer", { code: error.code });
        return err(failure);
      }
      const rows = rowsSchema.safeParse(data);
      if (!rows.success) {
        console.error("Agent SQL: the answer is not a list of rows");
        return err({ code: "unavailable" });
      }
      return ok(rows.data);
    } catch (error) {
      console.error("Agent SQL: the database did not answer", { name: error instanceof Error ? error.name : null });
      return err({ code: "unavailable" });
    }
  }
}
