import "server-only";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Failure } from "@/lib/result";
import type { Database } from "@/types/database";
import type { StorageFailure } from "./finance-ports";
import { FACT_KINDS } from "./memory-ports";
import type { Fact, FactStore } from "./memory-ports";

// Ported from AUREN's src/modules/memory/supabase-memory.ts: what is known of people, in
// `user_facts`. The person reads their own through their client; only the server writes what
// the conversation learned (`source = 'conversation'`), which a person cannot.

type Client = SupabaseClient<Database>;

export interface MemoryClients {
  person: Client;
  /** With the secret key: it is the server's only. */
  server: Client;
}

const FACT_COLUMNS = "id, kind, content";
const STORAGE_MS = 8_000;
/** How the database says that a person has as many facts as they can. */
const FACTS_LIMIT_MESSAGE = "user_facts_limit";

const factRowSchema = z.object({ id: z.uuid(), kind: z.enum(FACT_KINDS), content: z.string() });

function failed(operation: string, error: Pick<PostgrestError, "code"> | null): Failure<StorageFailure> {
  // The details of an error can hold what the person said.
  console.error("Memory: the database did not do it", { operation, code: error?.code ?? null });
  return err({ code: "unavailable" });
}

export class SupabaseMemory implements FactStore {
  private readonly clients: MemoryClients;

  constructor(clients: MemoryClients) {
    this.clients = clients;
  }

  async listFacts(userId: string): ReturnType<FactStore["listFacts"]> {
    try {
      const { data, error } = await this.clients.person
        .from("user_facts")
        .select(FACT_COLUMNS)
        .eq("user_id", userId)
        .order("created_at")
        .order("id")
        .abortSignal(AbortSignal.timeout(STORAGE_MS));
      if (error) return failed("read the facts", error);
      // A fact that is not as expected is left out: the others still help.
      return ok(data.flatMap((row): Fact[] => {
        const fact = factRowSchema.safeParse(row);
        return fact.success ? [fact.data] : [];
      }));
    } catch {
      return failed("read the facts", null);
    }
  }

  async addFact(...[userId, { kind, content }]: Parameters<FactStore["addFact"]>): ReturnType<FactStore["addFact"]> {
    try {
      const { data, error } = await this.clients.server
        .from("user_facts")
        .insert({ user_id: userId, kind, content, source: "conversation" })
        .select(FACT_COLUMNS)
        .abortSignal(AbortSignal.timeout(STORAGE_MS))
        .single();
      if (error?.message.startsWith(FACTS_LIMIT_MESSAGE)) return err({ code: "limit_reached" });
      if (error) return failed("add a fact", error);
      const fact = factRowSchema.safeParse(data);
      return fact.success ? ok(fact.data) : failed("read the new fact", null);
    } catch {
      return failed("add a fact", null);
    }
  }
}
