import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { err, ok } from "@/lib/result";
import { getRate } from "@/lib/exchange-rates/service";
import { searchWebOrFail } from "@/lib/agent/web-search";
import type { Database } from "@/types/database";
import { createMarketData } from "./market-data";
import type { MarketData } from "./market-data";
import type { WebSearch } from "./market-tools";
import type { RateSource } from "./money";
import { SupabaseFinance } from "./supabase-finance";
import { SupabaseAgentSql } from "./supabase-agent-sql";
import type { AgentSql } from "./sql-ports";
import type { FinanceStore } from "./finance-ports";

// What the tools use in the app. The route of the agent (T7) passes the person's own client:
// the policies of every table apply to what the tools read and write.

/** The rates of the app (lib/exchange-rates), which never throw here. */
export const serverRates: RateSource = {
  async rate(from, to, date, type) {
    try {
      const { rate } = await getRate(from, to, date, type);
      return ok(rate);
    } catch (error) {
      console.error("Finance: no rate", { from, to, reason: error instanceof Error ? error.name : "unknown" });
      return err({ code: "unavailable" });
    }
  },
};

export interface ServerToolStores {
  finance: FinanceStore;
  rates: RateSource;
  sql: AgentSql;
  market: MarketData;
  search: WebSearch;
}

export function serverToolStores(personClient: SupabaseClient<Database>): ServerToolStores {
  return {
    finance: new SupabaseFinance(personClient),
    rates: serverRates,
    sql: new SupabaseAgentSql(personClient),
    market: createMarketData((url, { signal, headers }) => fetch(url, { signal, headers, cache: "no-store" })),
    search: searchWebOrFail,
  };
}
