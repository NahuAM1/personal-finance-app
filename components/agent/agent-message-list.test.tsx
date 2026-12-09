import type { JSX } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { INITIAL_CHAT, chatReducer, isAnswering } from "@/lib/agent/chat/chat-state";
import type { AgentChatAction, AgentChatState } from "@/lib/agent/chat/chat-state";
import type { ChatEvent, ChatMessageView } from "@/lib/agent/chat/chat-view";
import { AgentMessageList } from "./agent-message-list";

// The conversation of the drawer of the agent, as it changes with each thing that happens: the
// answer arrives in pieces, ends with what it saved, can be undone, or is refused. The state is
// the reducer of the drawer; the markup is what the server renders of it.

const MESSAGE_ID = "2b9d6c8e-1f2a-4b3c-8d4e-5f6a7b8c9d0e";
const ANSWER_ID = "3c0e7d9f-2a3b-4c4d-9e5f-6a7b8c9d0e1f";
const OLD_ANSWER_ID = "4d1f8e0a-3b4c-4d5e-8f6a-7b8c9d0e1f2a";

function after(...actions: AgentChatAction[]): AgentChatState {
  return actions.reduce(chatReducer, INITIAL_CHAT);
}

function event(happened: ChatEvent): AgentChatAction {
  return { type: "event", event: happened };
}

function done(rest: Partial<Extract<ChatEvent, { type: "done" }>> = {}): AgentChatAction {
  return event({
    type: "done",
    answerId: ANSWER_ID,
    status: "complete",
    problem: null,
    changes: [],
    actions: [],
    ownKeyFailure: null,
    notice: null,
    ...rest,
  });
}

const SENT: AgentChatAction = { type: "sent", text: "gasté 2500 en café" };
const ACCEPTED = event({ type: "accepted", messageId: MESSAGE_ID });
const SAVED = done({ changes: [{ kind: "created", table: "transactions" }] });

function render(state: AgentChatState): string {
  const list: JSX.Element = (
    <AgentMessageList
      items={state.items}
      history={state.history}
      answering={isAnswering(state)}
      greeting="Hola Sofía. ¿En qué te puedo ayudar?"
      onUndo={vi.fn()}
      onSend={vi.fn()}
      onConnectAi={vi.fn()}
    />
  );
  return renderToStaticMarkup(list);
}

function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

function buttons(html: string): string[] {
  return [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([whole, inner]) => {
    const label = textOf(inner ?? "");
    // The attribute, not the `disabled:` classes of every button.
    return /\sdisabled=""/.test(whole) ? `${label} (disabled)` : label;
  });
}

describe("the conversation of the agent", () => {
  it("greets with quick questions while there is nothing", () => {
    const html = render(after({ type: "history_loaded", messages: [] }));

    expect(textOf(html)).toContain("Hola Sofía. ¿En qué te puedo ayudar?");
    expect(buttons(html)).toEqual(["¿Cuánto gasté este mes?", "¿A cuánto está el dólar hoy?"]);
  });

  it("shows what was sent at once, and that the answer is coming", () => {
    const state = after(SENT);

    expect(isAnswering(state)).toBe(true);
    expect(textOf(render(state))).toContain("gasté 2500 en café");
    expect(render(state)).toContain('aria-label="Respondiendo"');
  });

  it("writes the answer as it arrives, a step in a paragraph of its own", () => {
    const state = after(
      SENT,
      ACCEPTED,
      event({ type: "text", step: 1, text: "Anoté " }),
      event({ type: "text", step: 1, text: "$2.500." }),
      event({ type: "text", step: 2, text: "¿Algo más?" }),
    );

    const answer = state.items.at(-1);
    expect(answer).toMatchObject({ role: "assistant", text: "Anoté $2.500.\n\n¿Algo más?", status: "streaming" });
    expect(state.items[0]).toMatchObject({ role: "user", id: MESSAGE_ID });
    expect(buttons(render(state))).toEqual([]);
  });

  it("offers Deshacer and what to ask next once the answer saved something", () => {
    const state = after(SENT, ACCEPTED, event({ type: "text", step: 1, text: "Anotado." }), SAVED);

    expect(isAnswering(state)).toBe(false);
    expect(state.items.at(-1)).toMatchObject({ id: ANSWER_ID, status: "complete", undo: "available" });
    expect(buttons(render(state))).toEqual(["Deshacer", "Mostrame el resumen del mes"]);
  });

  it("offers nothing to undo when the answer saved nothing", () => {
    const state = after(SENT, ACCEPTED, event({ type: "text", step: 1, text: "¡Hola!" }), done());

    expect(buttons(render(state))).toEqual([]);
  });

  it("shows the quotes of the dollar that a tool read", () => {
    const state = after(
      SENT,
      ACCEPTED,
      event({ type: "rates", rates: [{ name: "Blue", buy: 1200, sell: 1230 }] }),
      done(),
    );

    expect(textOf(render(state))).toContain("Blue C: $1.200 V: $1.230");
  });

  it("undoes: waiting, then done with what the server said", () => {
    const saved = after(SENT, ACCEPTED, SAVED);
    const undoing = chatReducer(saved, { type: "undo_asked", answerId: ANSWER_ID });
    const undone = chatReducer(undoing, { type: "undo_done", answerId: ANSWER_ID, note: "Listo, lo deshice." });

    expect(buttons(render(undoing))).toContain("Deshaciendo... (disabled)");
    expect(undone.items.at(-1)).toMatchObject({ undo: "undone", undoNote: "Listo, lo deshice." });
    expect(buttons(render(undone))).not.toContain("Deshacer");
    expect(textOf(render(undone))).toContain("Deshecho. Listo, lo deshice.");
  });

  it("keeps Deshacer when undoing failed, with why, and drops it when the server says it is undone", () => {
    const saved = after(SENT, ACCEPTED, SAVED, { type: "undo_asked", answerId: ANSWER_ID });
    const notYet = chatReducer(saved, {
      type: "undo_failed",
      answerId: ANSWER_ID,
      note: "Todavía estoy escribiendo esa respuesta.",
      undone: false,
    });
    const already = chatReducer(saved, {
      type: "undo_failed",
      answerId: ANSWER_ID,
      note: "Esa respuesta ya estaba deshecha.",
      undone: true,
    });

    expect(buttons(render(notYet))).toContain("Deshacer");
    expect(textOf(render(notYet))).toContain("Todavía estoy escribiendo esa respuesta.");
    expect(buttons(render(already))).not.toContain("Deshacer");
  });

  it("shows a refusal with Conectar tu IA when their own AI gets past it", () => {
    const state = after(SENT, {
      type: "refused",
      problem: { code: "no_key", message: "Para usar esta función, conectá tu propia IA en Configuración o pasate a Premium." },
    });

    expect(isAnswering(state)).toBe(false);
    expect(state.items.at(-1)).toMatchObject({ role: "assistant", status: "failed", id: null });
    expect(textOf(render(state))).toContain("conectá tu propia IA en Configuración");
    expect(buttons(render(state))).toEqual(["Conectar tu IA"]);
  });

  it("shows other refusals without the action", () => {
    const state = after(SENT, {
      type: "refused",
      problem: { code: "busy", message: "Todavía estoy respondiendo otro mensaje tuyo." },
    });

    expect(textOf(render(state))).toContain("Todavía estoy respondiendo otro mensaje tuyo.");
    expect(buttons(render(state))).toEqual([]);
  });

  it("says why an answer is not complete, with the action when it is their key", () => {
    const state = after(
      SENT,
      ACCEPTED,
      event({ type: "text", step: 1, text: "Dej" }),
      done({ status: "interrupted", problem: { code: "rejected_key", message: "Tu proveedor de IA rechazó la clave." } }),
    );

    expect(textOf(render(state))).toContain("Dej Tu proveedor de IA rechazó la clave.");
    expect(buttons(render(state))).toEqual(["Conectar tu IA"]);
  });

  it("says that the answer could not be stored", () => {
    const state = after(
      SENT,
      ACCEPTED,
      event({ type: "failed", problem: { code: "storage_unavailable", message: "No pudimos guardar la conversación." }, changes: [] }),
    );

    expect(state.items.at(-1)).toMatchObject({ status: "failed", undo: "none" });
    expect(textOf(render(state))).toContain("No pudimos guardar la conversación.");
  });

  it.each([
    ["before the message arrived", [SENT], "failed", "No pudimos conectarnos. Revisá tu conexión y probá de nuevo."],
    [
      "after the message arrived",
      [SENT, ACCEPTED],
      "interrupted",
      "Se cortó la conexión antes de terminar. Lo que se guardó vas a verlo cuando vuelvas a abrir el chat.",
    ],
  ] as const)("says that the connection broke %s", (_, before, status, message) => {
    const state = after(...before, { type: "broke" });

    expect(isAnswering(state)).toBe(false);
    expect(state.items.at(-1)).toMatchObject({ status, problem: { code: "connection", message } });
  });

  it("loads the stored conversation in order, with what can still be undone", () => {
    const messages: ChatMessageView[] = [
      { role: "user", id: MESSAGE_ID, createdAt: "2026-12-07T15:00:00.000Z", text: "gasté 2500" },
      {
        role: "assistant",
        id: OLD_ANSWER_ID,
        createdAt: "2026-12-07T15:00:02.000Z",
        text: "Anotado.",
        status: "complete",
        rates: [],
        undo: "available",
      },
      { role: "user", id: ANSWER_ID, createdAt: "2026-12-07T15:01:00.000Z", text: "borralo" },
      {
        role: "assistant",
        id: "5e2a9f1b-4c5d-4e6f-9a7b-8c9d0e1f2a3b",
        createdAt: "2026-12-07T15:01:02.000Z",
        text: "Listo.",
        status: "complete",
        rates: [],
        undo: "undone",
      },
    ];

    const state = after({ type: "history_asked" }, { type: "history_loaded", messages });

    expect(state.history).toBe("loaded");
    expect(state.items.map((item) => item.text)).toEqual(["gasté 2500", "Anotado.", "borralo", "Listo."]);
    expect(buttons(render(state))).toEqual(["Deshacer"]);
    expect(textOf(render(state))).toContain("Deshecho.");
  });

  it("keeps the answer that is coming when the stored conversation arrives meanwhile", () => {
    const state = after(SENT, ACCEPTED, { type: "history_loaded", messages: [] });

    expect(state.items).toHaveLength(2);
    expect(isAnswering(state)).toBe(true);
  });

  it("drops the suggestion of an older answer once something else is sent", () => {
    const state = after(SENT, ACCEPTED, SAVED, SENT);

    expect(state.items.flatMap((item) => (item.role === "assistant" && item.suggestion ? [item.suggestion] : []))).toEqual([]);
  });

  it("forgets everything when the person signs out", () => {
    expect(after(SENT, ACCEPTED, SAVED, { type: "reset" })).toEqual(INITIAL_CHAT);
  });
});
