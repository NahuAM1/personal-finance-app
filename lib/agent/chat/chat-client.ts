import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import { routeProblemOf } from "@/lib/ai/settings/connect-ai";
import { chatEventSchema, chatHistorySchema, undoneViewSchema } from "./chat-view";
import type { ChatEvent, ChatMessageView, ProblemView, UndoneView } from "./chat-view";

// After AUREN's src/modules/chat/chat-client.ts: how the browser talks to /api/agent, one
// request per message. The network is given to it, so that its tests do not replace `fetch`.

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

export type SendFailure =
  /** The server did not take the message, and says why. Nothing of it was stored. */
  | { kind: "refused"; problem: ProblemView }
  /** It broke on the way: the message may be stored, and its answer too. */
  | { kind: "broke" };

export type SendOutcome = Result<"ended", SendFailure>;

export interface UndoFailure {
  problem: ProblemView;
  /** Whether the answer is undone anyway: it was before, or it is but could not finish. */
  undone: boolean;
}

export interface AgentChatClient {
  /** Says something. Its events go to `onEvent`: the last one says how it ended. */
  send(text: string, signal: AbortSignal, onEvent: (event: ChatEvent) => void): Promise<SendOutcome>;
  /** The stored conversation, oldest first. */
  history(): Promise<Result<ChatMessageView[], ProblemView>>;
  /** "Deshacer" of one answer. */
  undo(answerId: string): Promise<Result<UndoneView, UndoFailure>>;
}

const AGENT = "/api/agent";
/** The server writes something every few seconds while it answers. */
export const SILENCE_MS = 25_000;
const REQUEST_MS = 15_000;

const UNEXPECTED: ProblemView = { code: "unexpected", message: "Algo salió mal. Probá de nuevo." };
const CONNECTION: ProblemView = {
  code: "connection",
  message: "No pudimos conectarnos. Revisá tu conexión y probá de nuevo.",
};
const SIGNED_OUT: ProblemView = { code: "signed_out", message: "Tu sesión terminó. Volvé a iniciar sesión." };

/** What a reply that is not a success says, in Spanish. */
async function problemOfReply(response: Response): Promise<ProblemView> {
  const { message, code } = await routeProblemOf(response);
  if (response.status === 401) return SIGNED_OUT;
  return message === null ? UNEXPECTED : { code: code ?? UNEXPECTED.code, message };
}

/** JSON, or null when it is something else. */
async function jsonOf(response: Response): Promise<object | null> {
  try {
    const read: object | null = await response.json();
    return read;
  } catch {
    return null;
  }
}

async function ask(fetcher: Fetcher, url: string, init: RequestInit): Promise<Result<Response, ProblemView>> {
  try {
    const response = await fetcher(url, init);
    return response.ok ? ok(response) : err(await problemOfReply(response));
  } catch {
    return err(CONNECTION);
  }
}

function parseEvent(line: string): ChatEvent | null {
  try {
    return chatEventSchema.safeParse(JSON.parse(line)).data ?? null;
  } catch {
    return null;
  }
}

/** Every event until the last one. Anything else is a connection that broke. */
async function readEvents(
  body: ReadableStream<Uint8Array>,
  onPiece: () => void,
  onEvent: (event: ChatEvent) => void,
): Promise<SendOutcome> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      onPiece();
      if (done) break;
      const lines = (rest + decoder.decode(value, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines.filter((one) => one.trim() !== "")) {
        const event = parseEvent(line);
        if (!event) return err({ kind: "broke" });
        onEvent(event);
        if (event.type === "done" || event.type === "failed") return ok("ended");
      }
    }
  } catch {
    // It broke.
  } finally {
    // Whoever does not want more closes the connection.
    reader.cancel().catch(() => {});
  }
  return err({ kind: "broke" });
}

export function createAgentChatClient(fetcher: Fetcher = (input, init) => fetch(input, init)): AgentChatClient {
  return {
    async send(text, signal, onEvent): Promise<SendOutcome> {
      const quiet = new AbortController();
      const stop = (): void => quiet.abort();
      if (signal.aborted) stop();
      signal.addEventListener("abort", stop, { once: true });
      let timer = setTimeout(stop, SILENCE_MS);
      const onPiece = (): void => {
        clearTimeout(timer);
        timer = setTimeout(stop, SILENCE_MS);
      };

      try {
        let response: Response;
        try {
          response = await fetcher(AGENT, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text }),
            signal: quiet.signal,
          });
        } catch {
          return err({ kind: "broke" });
        }
        if (!response.ok) return err({ kind: "refused", problem: await problemOfReply(response) });

        const isStream = response.headers.get("content-type")?.startsWith("application/x-ndjson") ?? false;
        if (!response.body || !isStream) return err({ kind: "refused", problem: UNEXPECTED });
        return await readEvents(response.body, onPiece, onEvent);
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
      }
    },

    async history(): Promise<Result<ChatMessageView[], ProblemView>> {
      const answer = await ask(fetcher, AGENT, { cache: "no-store", signal: AbortSignal.timeout(REQUEST_MS) });
      if (!answer.ok) return answer;
      const page = chatHistorySchema.safeParse(await jsonOf(answer.value));
      return page.success ? ok(page.data.messages) : err(UNEXPECTED);
    },

    async undo(answerId): Promise<Result<UndoneView, UndoFailure>> {
      const answer = await ask(fetcher, `${AGENT}/undo`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messageId: answerId }),
        signal: AbortSignal.timeout(REQUEST_MS),
      });
      if (!answer.ok) {
        const { code } = answer.error;
        return err({ problem: answer.error, undone: code === "already_undone" || code === "incomplete" });
      }
      const undone = undoneViewSchema.safeParse(await jsonOf(answer.value));
      return undone.success ? ok(undone.data) : err({ problem: UNEXPECTED, undone: false });
    },
  };
}
