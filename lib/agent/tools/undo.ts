import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { JsonValue } from "@/lib/ai/chat-message";
import { changesSchema } from "./finance-ports";
import type { Change, FinanceStore } from "./finance-ports";

export interface RefusedChange {
  change: Change;
  /** In Spanish, for the person. */
  reason: string;
}

// "Deshacer": puts back what the tools of a turn wrote, the last first, and only in the records
// of the person who asks. What is not theirs, or is not as the change says, is refused.

export interface UndoReport {
  reverted: Change[];
  /** Not theirs, gone, changed after the turn, or taken by another record: nothing changed. */
  refused: RefusedChange[];
  /** The database did not answer: it may be done again. */
  failed: Change[];
}

export interface UndoFailure {
  code: "invalid_changes";
}

/**
 * `changes` may come from the browser: it is read with the schema of a change, and every revert
 * names the person, so nobody undoes or writes the records of somebody else.
 */
export async function undoChanges(
  finance: Pick<FinanceStore, "revert">,
  userId: string,
  changes: JsonValue | readonly Change[],
): Promise<Result<UndoReport, UndoFailure>> {
  const parsed = changesSchema.safeParse(changes);
  if (!parsed.success) return err({ code: "invalid_changes" });

  const report: UndoReport = { reverted: [], refused: [], failed: [] };
  for (const change of parsed.data.toReversed()) {
    try {
      const reverted = await finance.revert(userId, change);
      if (!reverted.ok) report.failed.push(change);
      else if (reverted.value.status === "reverted") report.reverted.push(change);
      else report.refused.push({ change, reason: reverted.value.reason });
    } catch {
      report.failed.push(change);
    }
  }
  return ok(report);
}
