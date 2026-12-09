import type { AnswerStatus, ChangeView, ChatEvent, ChatMessageView, ProblemView, RateView } from "./chat-view";
import { MAX_ANSWER_LENGTH } from "./chat-view";

// After AUREN's src/modules/chat/chat-state.ts: what the drawer of the agent shows, and how it
// changes. Nothing here asks the server (chat-client.ts does). There is one conversation per
// person, stored by the server: this keeps what the screen knows of it.

export interface SaidItem {
  role: "user";
  /** Stays the same while the item is on the screen. */
  key: string;
  /** Null until the server stores it. */
  id: string | null;
  text: string;
}

export type UndoState = "available" | "undoing" | "undone" | "none";

export interface AnswerItem {
  role: "assistant";
  key: string;
  /** Null until the server stores it: a refused message has none. */
  id: string | null;
  text: string;
  status: AnswerStatus | "streaming";
  /** Why it is not complete, or why there is none. */
  problem: ProblemView | null;
  rates: RateView[];
  undo: UndoState;
  /** What "Deshacer" said. */
  undoNote: string | null;
  /** What the person may ask next, of what it saved. */
  suggestion: string | null;
}

export type ChatItem = SaidItem | AnswerItem;

interface RunningTurn {
  step: number;
  accepted: boolean;
}

export interface AgentChatState {
  /** Oldest first. */
  items: ChatItem[];
  history: "idle" | "loading" | "loaded" | "failed";
  /** The message that this page is getting answered. */
  turn: RunningTurn | null;
  /** How many messages this page sent: the keys of their items. */
  sent: number;
}

export type AgentChatAction =
  | { type: "history_asked" }
  | { type: "history_loaded"; messages: ChatMessageView[] }
  | { type: "history_failed" }
  | { type: "sent"; text: string }
  | { type: "event"; event: ChatEvent }
  /** The server did not take it. */
  | { type: "refused"; problem: ProblemView }
  /** The connection did. */
  | { type: "broke" }
  | { type: "undo_asked"; answerId: string }
  | { type: "undo_done"; answerId: string; note: string }
  | { type: "undo_failed"; answerId: string; note: string; undone: boolean }
  /** Signed out: nothing of the conversation stays. */
  | { type: "reset" };

export const INITIAL_CHAT: AgentChatState = { items: [], history: "idle", turn: null, sent: 0 };

const NOT_SENT: ProblemView = {
  code: "connection",
  message: "No pudimos conectarnos. Revisá tu conexión y probá de nuevo.",
};
const CUT_OFF: ProblemView = {
  code: "connection",
  message: "Se cortó la conexión antes de terminar. Lo que se guardó vas a verlo cuando vuelvas a abrir el chat.",
};

/** What to ask next, of the first record that an answer saved. */
const NEXT_QUESTIONS: Readonly<Record<ChangeView["table"], string>> = {
  transactions: "Mostrame el resumen del mes",
  credit_purchases: "Mostrame mis cuotas pendientes",
  expense_plans: "Mostrame cómo van mis metas de ahorro",
  investments: "Mostrame mis inversiones",
};

export function isAnswering({ turn }: Pick<AgentChatState, "turn">): boolean {
  return turn !== null;
}

function lastAnswer(items: readonly ChatItem[]): AnswerItem | null {
  const last = items.at(-1);
  return last?.role === "assistant" ? last : null;
}

function withAnswer(state: AgentChatState, change: Partial<AnswerItem>): ChatItem[] {
  const answer = lastAnswer(state.items);
  return answer ? [...state.items.slice(0, -1), { ...answer, ...change }] : state.items;
}

function withoutSuggestions(items: readonly ChatItem[]): ChatItem[] {
  return items.map((item) => (item.role === "assistant" && item.suggestion ? { ...item, suggestion: null } : item));
}

function itemOf(message: ChatMessageView): ChatItem {
  const { id, text } = message;
  if (message.role === "user") return { role: "user", key: id, id, text };
  const { status, rates, undo } = message;
  return { role: "assistant", key: id, id, text, status, problem: null, rates, undo, undoNote: null, suggestion: null };
}

function sent(state: AgentChatState, text: string): AgentChatState {
  const key = `sent-${state.sent + 1}`;
  const said: SaidItem = { role: "user", key, id: null, text };
  const answer: AnswerItem = {
    role: "assistant",
    key: `${key}-answer`,
    id: null,
    text: "",
    status: "streaming",
    problem: null,
    rates: [],
    undo: "none",
    undoNote: null,
    suggestion: null,
  };
  return {
    ...state,
    items: [...withoutSuggestions(state.items), said, answer],
    turn: { step: 0, accepted: false },
    sent: state.sent + 1,
  };
}

/** The turn ended, with an answer or with why there is none. */
function ended(state: AgentChatState, change: Partial<AnswerItem>): AgentChatState {
  return { ...state, items: withAnswer(state, change), turn: null };
}

function afterEvent(state: AgentChatState, turn: RunningTurn, event: ChatEvent): AgentChatState {
  switch (event.type) {
    case "accepted": {
      const items = state.items.map((item, index) =>
        index === state.items.length - 2 && item.role === "user" ? { ...item, id: event.messageId } : item,
      );
      return { ...state, items, turn: { ...turn, accepted: true } };
    }
    case "text": {
      const said = lastAnswer(state.items)?.text ?? "";
      const isNewParagraph = said !== "" && event.step !== turn.step;
      const text = (said + (isNewParagraph ? "\n\n" : "") + event.text).slice(0, MAX_ANSWER_LENGTH);
      return { ...state, items: withAnswer(state, { text }), turn: { ...turn, step: event.step } };
    }
    case "rates":
      return { ...state, items: withAnswer(state, { rates: event.rates }) };
    case "done": {
      const { answerId, status, problem, changes } = event;
      const [first] = changes;
      return ended(state, {
        id: answerId,
        status,
        problem,
        undo: changes.length > 0 ? "available" : "none",
        suggestion: status === "complete" && first ? NEXT_QUESTIONS[first.table] : null,
      });
    }
    case "failed":
      // Not stored: there is no answer to undo.
      return ended(state, { status: "failed", problem: event.problem, undo: "none" });
  }
}

function withUndo(state: AgentChatState, answerId: string, change: Partial<AnswerItem>): AgentChatState {
  const items = state.items.map((item) => (item.role === "assistant" && item.id === answerId ? { ...item, ...change } : item));
  return { ...state, items };
}

export function chatReducer(state: AgentChatState, action: AgentChatAction): AgentChatState {
  const { turn } = state;
  switch (action.type) {
    case "history_asked":
      return { ...state, history: "loading" };
    case "history_loaded":
      // What this page is getting answered is newer than what was stored when it was asked.
      if (turn) return { ...state, history: "loaded" };
      return { ...state, history: "loaded", items: action.messages.map(itemOf) };
    case "history_failed":
      return { ...state, history: "failed" };
    case "sent":
      return turn ? state : sent(state, action.text);
    case "event":
      return turn ? afterEvent(state, turn, action.event) : state;
    case "refused":
      return turn ? ended(state, { status: "failed", problem: action.problem }) : state;
    case "broke":
      if (!turn) return state;
      return turn.accepted
        ? ended(state, { status: "interrupted", problem: CUT_OFF })
        : ended(state, { status: "failed", problem: NOT_SENT });
    case "undo_asked":
      return withUndo(state, action.answerId, { undo: "undoing", undoNote: null });
    case "undo_done":
      return withUndo(state, action.answerId, { undo: "undone", undoNote: action.note });
    case "undo_failed":
      return withUndo(state, action.answerId, {
        undo: action.undone ? "undone" : "available",
        undoNote: action.note,
      });
    case "reset":
      return INITIAL_CHAT;
  }
}
