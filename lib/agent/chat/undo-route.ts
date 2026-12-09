import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Result } from "@/lib/result";
import type { UndoneTurn, UndoTurnFailure } from "@/lib/agent/conversation/undo-turn";
import type { Database } from "@/types/database";
import { chatReply, undoFailureReply, undoneView } from "./chat-replies";
import { readJson } from "./json-request";

// What /api/agent/undo (app/api/agent/undo/route.ts) does: "Deshacer" of one answer of the
// agent. The body names only the answer. What its tools wrote, and whose it is, are read from
// the stored message through the person's own client (lib/agent/conversation/undo-turn.ts):
// nothing of it comes from the browser.

type Client = SupabaseClient<Database>;

export interface UndoClients {
  /** Signed in as the person: the policies say which answers are theirs. */
  person: Client;
}

/** undoTurn, with the client of the person. */
export type UndoAnswer = (person: Client, messageId: string) => Promise<Result<UndoneTurn, UndoTurnFailure>>;

export interface UndoHandlers {
  POST(request: Request): Promise<Response>;
}

const bodySchema = z.strictObject({ messageId: z.uuid() });
/** An id, and some room. */
const MAX_BODY_BYTES = 1024;
const UNCACHED = { "cache-control": "no-store" };

function json(body: object, status: number): Response {
  return Response.json(body, { status, headers: UNCACHED });
}

export function undoHandlers(open: () => UndoClients, undo: UndoAnswer): UndoHandlers {
  return {
    async POST(request: Request): Promise<Response> {
      const { person } = open();
      const {
        data: { user },
      } = await person.auth.getUser();
      if (!user) return json({ error: "Unauthorized" }, 401);

      const sent = await readJson(request, bodySchema, MAX_BODY_BYTES);
      if (!sent.ok) {
        const { status, ...body } = chatReply(sent.error.code);
        return json(body, status);
      }

      const undone = await undo(person, sent.value.messageId);
      if (undone.ok) return json(undoneView(undone.value), 200);
      const { status, ...body } = undoFailureReply(undone.error);
      return json(body, status);
    },
  };
}
