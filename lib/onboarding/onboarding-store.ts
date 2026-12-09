import type { SupabaseClient } from "@supabase/supabase-js";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Database } from "@/types/database";

// Where the onboarding (S4) is recorded: `user_settings.onboarding_completed_at`. No row, or a
// row without a date, is an onboarding still pending. A person reads it on their own row; only
// the server writes it (supabase/migrations/*_onboarding_completion.sql). middleware.ts imports
// this module too, so it holds no secret and never imports "server-only".

/** How long a request to the database may take: the gate of every page waits for it. */
const STORAGE_BUDGET_MS = 3_000;

/** The database did not answer, or not as expected. */
export interface OnboardingStoreFailure {
  code: "unexpected";
}

type Client = SupabaseClient<Database>;

function failure(operation: string, code: string | null): Result<never, OnboardingStoreFailure> {
  // Only what identifies it: the details of an error can hold the row.
  console.error("Onboarding: the database did not do it", { operation, code });
  return err({ code: "unexpected" });
}

/**
 * When the person completed the onboarding, read with their own session. Null: not yet. It asks
 * for no user id: the policy "own settings select" gives a person only their own row, which is
 * what lets the gate read it from the session's cookie without trusting the user it holds.
 */
export async function readOwnCompletion(person: Client): Promise<Result<string | null, OnboardingStoreFailure>> {
  try {
    const { data, error } = await person
      .from("user_settings")
      .select("onboarding_completed_at")
      .limit(1)
      .abortSignal(AbortSignal.timeout(STORAGE_BUDGET_MS));
    if (error) return failure("read the onboarding", error.code);
    const [row] = data;
    return ok(row?.onboarding_completed_at ?? null);
  } catch {
    return failure("read the onboarding", null);
  }
}

/**
 * Marks the onboarding of `userId` completed at `at`, with the server's client: the person has no
 * grant on the column. The row is created with the table's defaults when it is missing, and a
 * date already there stays, also when two completions race: the insert does nothing on a row
 * that exists, and the update only dates a row without a date.
 */
export async function completeOnboarding(
  server: Client,
  userId: string,
  at: string,
): Promise<Result<"completed", OnboardingStoreFailure>> {
  try {
    const created = await server
      .from("user_settings")
      .upsert({ user_id: userId, onboarding_completed_at: at }, { onConflict: "user_id", ignoreDuplicates: true })
      .abortSignal(AbortSignal.timeout(STORAGE_BUDGET_MS));
    if (created.error) return failure("create the settings", created.error.code);

    const dated = await server
      .from("user_settings")
      .update({ onboarding_completed_at: at })
      .eq("user_id", userId)
      .is("onboarding_completed_at", null)
      .abortSignal(AbortSignal.timeout(STORAGE_BUDGET_MS));
    if (dated.error) return failure("date the onboarding", dated.error.code);
    return ok("completed");
  } catch {
    return failure("complete the onboarding", null);
  }
}
