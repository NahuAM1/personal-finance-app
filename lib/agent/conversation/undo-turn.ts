import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Change, FinanceStore } from "@/lib/agent/tools/finance-ports";
import { SupabaseFinance } from "@/lib/agent/tools/supabase-finance";
import { undoChanges } from "@/lib/agent/tools/undo";
import type { RefusedChange } from "@/lib/agent/tools/undo";
import type { Database } from "@/types/database";

// "Deshacer" from the stored answer: what its tools wrote is read through the person's own
// client, so the policies say whose it is, and it never comes from the browser. The answer is
// marked as undone first, in one conditional write, so that two clicks cannot undo it twice.
// An answer that its turn is still writing (`writing`) waits until the turn ends: it could add
// to it after the undo.

type Client = SupabaseClient<Database>;

export interface UndoneTurn {
  reverted: Change[];
  /** Changed after the turn, or not theirs any more: kept as they are, with why. */
  refused: RefusedChange[];
}

export type UndoTurnFailure =
  /** There is no answer of the person with that id. */
  | { code: "not_found" }
  | { code: "already_undone" }
  /** Its turn is still writing it: it can be undone when the turn ends. Nothing was undone. */
  | { code: "turn_in_progress" }
  /** The database did not answer: nothing was undone. */
  | { code: "unavailable" }
  /**
   * It is marked as undone, but it could not finish: some changes are reverted and others are
   * not. `message` tells the person, in Spanish.
   */
  | { code: "incomplete"; message: string; reverted: Change[]; refused: RefusedChange[]; failed: Change[] };

const STORAGE_MS = 8_000;
const markedRow = z.object({ user_id: z.uuid(), changes: z.json() });
const undoneRow = z.object({ undone_at: z.string().nullable(), status: z.string() });
/** Those that do not change any more. */
const ENDED: ("complete" | "interrupted" | "failed")[] = ["complete", "interrupted", "failed"];

function budget(): AbortSignal {
  return AbortSignal.timeout(STORAGE_MS);
}

function incomplete(reverted: Change[], refused: RefusedChange[], failed: Change[]): Result<never, UndoTurnFailure> {
  const total = reverted.length + refused.length + failed.length;
  const done = reverted.length === 1 ? "se deshizo 1" : `se deshicieron ${reverted.length}`;
  const message =
    total === 0
      ? "No se pudo deshacer: no se pudo leer qué había guardado esa respuesta. No cambió nada."
      : `No se pudo terminar de deshacer: ${done} de ${total} cambios. Lo que no se deshizo sigue guardado.`;
  return err({ code: "incomplete", message, reverted, refused, failed });
}

/** Why nothing was marked: it was undone already, it is being written, or it is not theirs. */
async function whyNotMarked(person: Client, messageId: string): Promise<Result<never, UndoTurnFailure>> {
  const { data, error } = await person
    .from("messages")
    .select("undone_at, status")
    .eq("id", messageId)
    .eq("role", "assistant")
    .abortSignal(budget());
  if (error) return err({ code: "unavailable" });
  const [row] = z.array(undoneRow).safeParse(data).data ?? [];
  if (row?.undone_at) return err({ code: "already_undone" });
  return err({ code: row?.status === "writing" ? "turn_in_progress" : "not_found" });
}

/**
 * Undoes what the tools of one answer wrote, once, for the person signed in on `person`.
 * `finance` is where it is undone: their own records, through the same client.
 */
export async function undoTurn(
  person: Client,
  messageId: string,
  finance: Pick<FinanceStore, "revert"> = new SupabaseFinance(person),
): Promise<Result<UndoneTurn, UndoTurnFailure>> {
  if (!z.uuid().safeParse(messageId).success) return err({ code: "not_found" });

  let marked: z.infer<typeof markedRow> | null = null;
  try {
    // The database sets when; this only asks for it to be set.
    const { data, error } = await person
      .from("messages")
      .update({ undone_at: new Date().toISOString() })
      .eq("id", messageId)
      .eq("role", "assistant")
      .is("undone_at", null)
      .in("status", ENDED)
      .select("user_id, changes")
      .abortSignal(budget());
    if (error) {
      console.error("Undo: the answer could not be marked", { code: error.code });
      return err({ code: "unavailable" });
    }
    const [row] = z.array(markedRow).safeParse(data).data ?? [];
    if (!row) return await whyNotMarked(person, messageId);
    marked = row;
  } catch {
    return err({ code: "unavailable" });
  }

  const undone = await undoChanges(finance, marked.user_id, marked.changes);
  if (!undone.ok) {
    console.error("Undo: the stored changes are not as expected", { code: undone.error.code });
    return incomplete([], [], []);
  }
  const { reverted, refused, failed } = undone.value;
  if (failed.length > 0) {
    console.error("Undo: some changes could not be reverted", { failed: failed.length });
    return incomplete(reverted, refused, failed);
  }
  return ok({ reverted, refused });
}
