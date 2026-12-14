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

// query_database against Supabase: public.agent_query, which only the server may call, with
// the client of the server. It copies the views of the person, as the person (their policies
// apply), and runs the SQL over those copies as a role that reads nothing else and cannot change
// role (supabase/migrations/20261213210000_agent_query.sql). The SQL reaches it only after
// sql-guard.ts let it through.

/** Under the time of a tool; the database cuts a statement of `authenticated` at 8 s. */
const QUERY_MS = 10_000;

const rowsSchema = z.array(jsonObjectSchema);

export class SupabaseAgentSql implements AgentSql {
  /** Made on the first query: the client of the server, with the key of service_role. */
  private readonly server: () => SupabaseClient<Database>;

  constructor(server: () => SupabaseClient<Database>) {
    this.server = server;
  }

  async run(userId: string, sql: string, maxRows: number): Promise<Result<JsonObject[], SqlFailure>> {
    try {
      const { data, error } = await this.server()
        .rpc("agent_query", { person: userId, query: sql, max_rows: maxRows })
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
