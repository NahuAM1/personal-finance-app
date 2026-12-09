import type { AppAiRefusal } from "@/lib/ai/app-ai-use";
import { replyTo } from "@/lib/ai/features/replies";
import type { KeyFailure } from "@/lib/ai/stored-key";
import type { RefusedChange } from "@/lib/agent/tools/undo";
import type { MessageStatus } from "@/lib/agent/turn/conversation-ports";
import type { TurnFailure, TurnReason } from "@/lib/agent/turn/chat-turn";
import type { UndoneTurn, UndoTurnFailure } from "@/lib/agent/conversation/undo-turn";
import { MAX_TEXT_LENGTH } from "./chat-view";
import type { ProblemView, UndoneView } from "./chat-view";

// What the routes of the agent tell the person, in Spanish, of what did not happen: a code that
// the browser may act on ("Conectar tu IA", lib/ai/settings/connect-ai.ts) and an HTTP status.
// The refusals of the AI say the same as those of the other features (lib/ai/features/replies).

/** Why a message was not answered, before anything of it was stored or streamed. */
export type TurnRefusalCode =
  | Exclude<TurnFailure["code"], "answer_undone">
  | KeyFailure["code"]
  | AppAiRefusal["code"]
  /** Another turn of the person is running. */
  | "busy"
  | "too_many_turns"
  | "too_large"
  | "invalid_request"
  | "unsupported_media_type";

export type ChatProblemCode = TurnRefusalCode | "answer_undone" | "history_unavailable";

export interface ChatReply {
  status: number;
  code: string;
  error: string;
}

interface Said {
  status: number;
  message: string;
}

const READ_AGAIN = "No pudimos leer el mensaje. Probá de nuevo.";

const OF_THE_CHAT = {
  busy: { status: 409, message: "Todavía estoy respondiendo otro mensaje tuyo. Esperá a que termine y probá de nuevo." },
  too_many_turns: { status: 429, message: "Mandaste muchos mensajes seguidos. Esperá unos minutos y probá de nuevo." },
  too_large: { status: 413, message: "El mensaje es demasiado largo. Probá con uno más corto." },
  invalid_request: { status: 400, message: READ_AGAIN },
  unsupported_media_type: { status: 415, message: READ_AGAIN },
  empty_message: { status: 400, message: "Escribí algo para que pueda ayudarte." },
  message_too_long: {
    status: 400,
    message: `El mensaje es demasiado largo: como mucho ${MAX_TEXT_LENGTH.toLocaleString("es-AR")} caracteres.`,
  },
  storage_unavailable: { status: 503, message: "No pudimos guardar la conversación. Probá de nuevo en unos minutos." },
  answer_undone: { status: 409, message: "Deshiciste esta respuesta mientras la escribía, así que la corté ahí." },
  history_unavailable: { status: 503, message: "No pudimos leer la conversación. Probá de nuevo en unos minutos." },
} as const satisfies { readonly [code: string]: Said };

type OwnCode = keyof typeof OF_THE_CHAT;

function isOwn(code: ChatProblemCode): code is OwnCode {
  return Object.hasOwn(OF_THE_CHAT, code);
}

function said(code: ChatProblemCode): Said {
  if (isOwn(code)) return OF_THE_CHAT[code];
  // What the person's AI, or the app's, said: the same as every feature of the AI.
  const { status, error } = replyTo({ code, called: false }, "");
  return { status, message: error };
}

/** What a route answers, as JSON, when it did not do what it was asked. */
export function chatReply(code: ChatProblemCode): ChatReply {
  const { status, message } = said(code);
  return { status, code, error: message };
}

export function problemOf(code: ChatProblemCode): ProblemView {
  return { code, message: said(code).message };
}

const OF_THE_ANSWER = {
  aborted: { code: "stopped", message: "Se cortó la respuesta antes de terminar." },
  step_limit: { code: "step_limit", message: "Era mucho para una sola respuesta y quedó a medias. Pedímelo de a partes." },
  length: { code: "length", message: "La respuesta era muy larga y quedó cortada." },
  filtered: { code: "filtered", message: "El proveedor de IA no dejó terminar esta respuesta." },
} as const satisfies { readonly [reason in Exclude<TurnReason, null>]?: ProblemView };

const CUT: ProblemView = { code: "interrupted", message: "La respuesta quedó a medias." };

function isOfTheAnswer(reason: string): reason is keyof typeof OF_THE_ANSWER {
  return Object.hasOwn(OF_THE_ANSWER, reason);
}

/** Why an answer is not complete. Null: it is. */
export function answerProblem(status: MessageStatus, reason: TurnReason): ProblemView | null {
  if (reason === null) return status === "complete" ? null : CUT;
  if (isOfTheAnswer(reason)) return OF_THE_ANSWER[reason];
  // What a provider said: of the person's own AI, or "unavailable" of the app's (chat-turn).
  return { code: reason, message: replyTo({ code: reason, called: true }, "").error };
}

function undoneMessage(reverted: number, refused: readonly RefusedChange[]): string {
  const total = reverted + refused.length;
  if (total === 0) return "No había nada para deshacer.";
  if (refused.length === 0) return reverted === 1 ? "Listo, lo deshice." : `Listo, deshice los ${reverted} cambios.`;
  const why = [...new Set(refused.map(({ reason }) => reason))].join(" ");
  if (reverted > 0) return `Deshice ${reverted} de ${total} cambios. ${why}`;
  return total === 1 ? `No se deshizo el cambio. ${why}` : `No se deshizo ninguno de los ${total} cambios. ${why}`;
}

/** What "Deshacer" says when it undid the answer, whatever it could not undo of it. */
export function undoneView({ reverted, refused }: UndoneTurn): UndoneView {
  return { message: undoneMessage(reverted.length, refused), reverted: reverted.length, refused: refused.length };
}

const OF_THE_UNDO = {
  not_found: { status: 404, message: "No encontramos esa respuesta para deshacerla." },
  already_undone: { status: 409, message: "Esa respuesta ya estaba deshecha." },
  turn_in_progress: { status: 409, message: "Todavía estoy escribiendo esa respuesta. Deshacela cuando termine." },
  unavailable: { status: 503, message: "No pudimos deshacerlo ahora y no cambió nada. Probá de nuevo en unos minutos." },
} as const satisfies { readonly [code in Exclude<UndoTurnFailure["code"], "incomplete">]: Said };

export interface UndoReply extends ChatReply {
  /** Of an undo that could not finish. */
  reverted?: number;
  notReverted?: number;
}

/** Why "Deshacer" did not undo it, or did not finish. */
export function undoFailureReply(failure: UndoTurnFailure): UndoReply {
  if (failure.code !== "incomplete") {
    const { status, message } = OF_THE_UNDO[failure.code];
    return { status, code: failure.code, error: message };
  }
  const { message, reverted, refused, failed } = failure;
  return {
    status: 500,
    code: failure.code,
    error: message,
    reverted: reverted.length,
    notReverted: refused.length + failed.length,
  };
}
