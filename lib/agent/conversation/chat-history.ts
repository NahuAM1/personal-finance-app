import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { StorageFailure } from "@/lib/agent/tools/finance-ports";
import { messagePartsSchema } from "@/lib/agent/turn/message-parts";
import { messageViewOf } from "@/lib/agent/chat/to-view";
import type { ChatMessageView } from "@/lib/agent/chat/chat-view";
import type { Database } from "@/types/database";

// What the drawer of the agent shows when it opens: the last messages of the person, read
// through their own client, so the policies say whose they are. Of what an answer wrote, only
// how many records, and whether it was undone: "Deshacer" reads the rest (undo-turn.ts).

type Client = SupabaseClient<Database>;

const STORAGE_MS = 8_000;

const rowSchema = z
  .object({
    id: z.uuid(),
    role: z.enum(["user", "assistant"]),
    parts: messagePartsSchema,
    status: z.enum(["writing", "complete", "interrupted", "failed"]),
    changes: z.array(z.json()),
    undone_at: z.string().nullable(),
    created_at: z.iso.datetime({ offset: true }),
  })
  .transform(({ changes, undone_at: undoneAt, created_at: createdAt, ...row }) => ({
    ...row,
    changes: changes.length,
    undoneAt,
    createdAt: new Date(createdAt),
  }));

/** The rows that pass the schema. One that does not is left out, and logged. */
function readRows(data: object | null): ChatMessageView[] {
  const rows = z.array(z.json()).safeParse(data ?? []);
  if (!rows.success) return [];
  return rows.data.flatMap((row): ChatMessageView[] => {
    const read = rowSchema.safeParse(row);
    if (read.success) return [messageViewOf(read.data)];
    console.error("Conversation: a message is not as expected", { issues: read.error.issues.length });
    return [];
  });
}

/** The last `limit` messages of the person, oldest first. */
export async function readChatHistory(
  person: Client,
  userId: string,
  limit: number,
): Promise<Result<ChatMessageView[], StorageFailure>> {
  try {
    const { data, error } = await person
      .from("messages")
      .select("id, role, parts, status, changes, undone_at, created_at")
      .eq("user_id", userId)
      .order("position", { ascending: false })
      .limit(limit)
      .abortSignal(AbortSignal.timeout(STORAGE_MS));
    if (error) {
      // Only what identifies it: the details of an error can hold what was said.
      console.error("Conversation: the history could not be read", { code: error.code });
      return err({ code: "unavailable" });
    }
    return ok(readRows(data).toReversed());
  } catch {
    console.error("Conversation: the history could not be read", { code: null });
    return err({ code: "unavailable" });
  }
}
