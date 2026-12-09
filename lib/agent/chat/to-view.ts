import { z } from "zod";
import type { JsonObject } from "@/lib/ai/chat-message";
import type { Change } from "@/lib/agent/tools/finance-ports";
import type { StoredStatus } from "@/lib/agent/turn/conversation-ports";
import { textOf } from "@/lib/agent/turn/message-parts";
import type { MessagePart } from "@/lib/agent/turn/message-parts";
import { rateViewSchema } from "./chat-view";
import type { ChangeView, ChatMessageView, RateView } from "./chat-view";

// After AUREN's src/modules/chat/to-view.ts: what the browser is shown of a turn and of a stored
// message. Of the tools, only the quotes of the dollar, as a card; of a change, only its kind.

const ratesOutputSchema = z.object({ ok: z.literal(true), rates: z.array(rateViewSchema).max(20) });

/** The quotes that get_dollar_rates read. Null: another tool, or nothing to show. */
export function ratesOfTool(toolName: string, output: JsonObject): RateView[] | null {
  if (toolName !== "get_dollar_rates") return null;
  const read = ratesOutputSchema.safeParse(output);
  if (!read.success) return null;
  return read.data.rates.map(({ name, buy, sell }) => ({ name, buy, sell }));
}

/** Which kind of record a change is: never what undoes it, nor its id. */
export function changeViews(changes: readonly Change[]): ChangeView[] {
  return changes.map(({ kind, table }) => ({ kind, table }));
}

/** The last quotes that the tools of an answer read. */
function ratesOf(parts: readonly MessagePart[]): RateView[] {
  return parts.reduce<RateView[]>((last, part) => {
    if (part.type !== "tool-result") return last;
    return ratesOfTool(part.toolName, part.output.value) ?? last;
  }, []);
}

export interface StoredRow {
  id: string;
  role: "user" | "assistant";
  parts: MessagePart[];
  status: StoredStatus;
  /** How many records its tools wrote. */
  changes: number;
  undoneAt: string | null;
  createdAt: Date;
}

function undoOf({ status, changes, undoneAt }: StoredRow): "available" | "undone" | "none" {
  if (undoneAt !== null) return "undone";
  // Its turn may still add to one that is being written.
  return changes > 0 && status !== "writing" ? "available" : "none";
}

/** A stored message as the conversation shows it. One being written is not complete yet. */
export function messageViewOf(row: StoredRow): ChatMessageView {
  const { id, role, parts, status } = row;
  const createdAt = row.createdAt.toISOString();
  const text = textOf(parts);
  if (role === "user") return { role, id, createdAt, text };
  const shown = status === "writing" ? "interrupted" : status;
  return { role, id, createdAt, text, status: shown, rates: ratesOf(parts), undo: undoOf(row) };
}
