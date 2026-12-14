import type { AgentTool } from "@/lib/ai/agent-tool";
import type { ChangeLog } from "@/lib/agent/tools/change-log";
import type { FinanceStore } from "@/lib/agent/tools/finance-ports";
import { createGoalTools } from "@/lib/agent/tools/goal-tools";
import type { MarketData } from "@/lib/agent/tools/market-data";
import { createMarketTools } from "@/lib/agent/tools/market-tools";
import type { FactStore } from "@/lib/agent/tools/memory-ports";
import { createMemoryTools } from "@/lib/agent/tools/memory-tools";
import type { WebSearch } from "@/lib/agent/tools/market-tools";
import type { RateSource } from "@/lib/agent/tools/money";
import { createMovementTools } from "@/lib/agent/tools/movement-tools";
import { createQueryTools } from "@/lib/agent/tools/query-tools";
import type { AgentSql } from "@/lib/agent/tools/sql-ports";

// Ported from AUREN's src/modules/conversation/tool-set.ts.

export interface ToolStores {
  finance: FinanceStore;
  /** What the person said about themselves, for the next conversations. */
  facts: FactStore;
  rates: RateSource;
  /** The SQL of query_database, over the views of the person. */
  sql: AgentSql;
  market: MarketData;
  search: WebSearch;
}

/** How long a search of the web may take: under the time of a tool. */
const SEARCH_MS = 10_000;

/** The tools that write the person's records: what they did is kept, and can be undone. */
export const WRITING_TOOLS: ReadonlySet<string> = new Set([
  "add_movement",
  "add_card_purchase",
  "update_movement",
  "delete_movement",
  "create_savings_goal",
  "deposit_to_savings_goal",
  "add_investment",
]);

/**
 * Everything that the model can do. Always in the same order: it is part of what is cached.
 * `log` is of one turn: what its tools write goes there.
 */
export function createTools({ finance, facts, rates, sql, market, search }: ToolStores, log: ChangeLog): AgentTool[] {
  return [
    ...createMovementTools({ finance, rates, log }),
    ...createGoalTools({ finance, rates, log }),
    ...createQueryTools(finance, sql),
    ...createMarketTools({ market, search, searchMs: SEARCH_MS, log }),
    ...createMemoryTools(facts),
  ];
}
