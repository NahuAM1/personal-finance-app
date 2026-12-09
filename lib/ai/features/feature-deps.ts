import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { createAiSdkAdapter } from "../ai-sdk-adapter";
import { appAiUsesOf } from "../app-ai-use";
import type { AppAiUses } from "../app-ai-use";
import type { LlmPort } from "../llm-port";
import { findPersonAi, findPersonAiForPhotos } from "../person-ai";
import type { AiPerson } from "../person-ai";
import { markKeyRejected } from "../stored-key";
import type { FeatureDeps } from "./feature-ai";
import { recordUsage } from "./usage-record";

/**
 * What a feature uses for a person. `server` is the client of the server
 * (`createSupabaseAdminClient`): the only one that reads their key and writes ai_usage.
 */
export function featureDepsOf(
  server: SupabaseClient<Database>,
  person: AiPerson,
  llm: Pick<LlmPort, "streamChat"> = createAiSdkAdapter(),
  appAiUses: () => AppAiUses | null = () => appAiUsesOf(server),
): FeatureDeps {
  const clients = { server };
  return {
    person,
    llm,
    findAi: () => findPersonAi(clients, person, appAiUses),
    findAiForPhotos: () => findPersonAiForPhotos(clients, person, appAiUses),
    recordUsage: (record) => recordUsage(server, person.userId, record),
    markKeyRejected: (own) => markKeyRejected(clients, person.userId, own),
  };
}
