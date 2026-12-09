import { z } from "zod";
import type { FinanceTable } from "@/lib/agent/tools/finance-ports";

// After AUREN's src/modules/chat/chat-view.ts: what the browser gets of the agent, and nothing
// else. Not what the model reasoned, nor the input of its tools, nor what undoes a change. The
// browser imports it: nothing here may import a module of the server.

/** Of what a person writes (MAX_MESSAGE_LENGTH of lib/agent/turn/chat-turn.ts). */
export const MAX_TEXT_LENGTH = 4000;
/** Of an answer on the screen: as long as one that can be stored. */
export const MAX_ANSWER_LENGTH = 64 * 1024;
/** The last messages that the drawer shows when it opens. */
export const HISTORY_SIZE = 50;

const ANSWER_STATUSES = ["complete", "interrupted", "failed"] as const;
const CLIENT_ACTIONS = ["open_receipt_scanner"] as const;
const CHANGE_KINDS = ["created", "movement_updated", "movement_deleted", "goal_deposited"] as const;
const CHANGE_TABLES = [
  "transactions",
  "credit_purchases",
  "expense_plans",
  "investments",
] as const satisfies readonly FinanceTable[];

/** A quote of the dollar, as get_dollar_rates answers it. */
export const rateViewSchema = z.object({
  name: z.string(),
  buy: z.number().nullable(),
  sell: z.number().nullable(),
});

/** What a tool of the answer wrote: which kind of record, never what it holds. */
export const changeViewSchema = z.object({
  kind: z.enum(CHANGE_KINDS),
  table: z.enum(CHANGE_TABLES),
});

/** Why something did not happen: a code that the browser may act on, and what to tell. */
export const problemViewSchema = z.object({
  code: z.string(),
  message: z.string(),
});

/** One line of the answer to a message: `done` or `failed` is the last one. */
export const chatEventSchema = z.discriminatedUnion("type", [
  /** The message is stored. */
  z.object({ type: z.literal("accepted"), messageId: z.uuid() }),
  /** A piece of the answer. The text of another step is another paragraph. */
  z.object({ type: z.literal("text"), step: z.int(), text: z.string() }),
  /** The quotes of the dollar that a tool read. */
  z.object({ type: z.literal("rates"), rates: z.array(rateViewSchema) }),
  /** The answer is stored, with what its tools wrote, which "Deshacer" undoes. */
  z.object({
    type: z.literal("done"),
    answerId: z.uuid(),
    status: z.enum(ANSWER_STATUSES),
    /** Why it is not complete. */
    problem: problemViewSchema.nullable(),
    changes: z.array(changeViewSchema),
    /** What the app opens for the person. */
    actions: z.array(z.enum(CLIENT_ACTIONS)),
    /** Why their own AI did not answer, when the app's did. */
    ownKeyFailure: z.enum(["rejected_key", "unreadable_key"]).nullable(),
    notice: z.string().nullable(),
  }),
  /** The answer could not be stored. What its tools wrote, if anything, stays saved. */
  z.object({
    type: z.literal("failed"),
    problem: problemViewSchema,
    changes: z.array(changeViewSchema),
  }),
]);

/** A stored message, as the conversation shows it. */
export const chatMessageViewSchema = z.discriminatedUnion("role", [
  z.object({ role: z.literal("user"), id: z.uuid(), createdAt: z.string(), text: z.string() }),
  z.object({
    role: z.literal("assistant"),
    id: z.uuid(),
    createdAt: z.string(),
    text: z.string(),
    status: z.enum(ANSWER_STATUSES),
    rates: z.array(rateViewSchema),
    /** `available`: its tools wrote something that "Deshacer" can undo. */
    undo: z.enum(["available", "undone", "none"]),
  }),
]);

/** What GET /api/agent answers: the last messages, oldest first. */
export const chatHistorySchema = z.object({ messages: z.array(chatMessageViewSchema) });

/** What POST /api/agent/undo answers when it undid the answer. */
export const undoneViewSchema = z.object({
  message: z.string(),
  reverted: z.int(),
  /** Changed after the answer, or gone: kept as they are. */
  refused: z.int(),
});

export type RateView = z.infer<typeof rateViewSchema>;
export type ChangeView = z.infer<typeof changeViewSchema>;
export type ProblemView = z.infer<typeof problemViewSchema>;
export type ChatEvent = z.infer<typeof chatEventSchema>;
export type ChatMessageView = z.infer<typeof chatMessageViewSchema>;
export type ChatHistory = z.infer<typeof chatHistorySchema>;
export type UndoneView = z.infer<typeof undoneViewSchema>;
export type AnswerStatus = (typeof ANSWER_STATUSES)[number];
export type ClientActionView = (typeof CLIENT_ACTIONS)[number];
