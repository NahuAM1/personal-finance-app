import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { AgentTool, ToolSession } from "@/lib/ai/agent-tool";
import type { AppAiRefusal, AppAiUse } from "@/lib/ai/app-ai-use";
import { assistantPartSchema } from "@/lib/ai/chat-message";
import type {
  AssistantMessage,
  AssistantPart,
  ChatMessage,
  JsonObject,
  ToolCallPart,
  ToolMessage,
  ToolResultPart,
} from "@/lib/ai/chat-message";
import { sumUsageRecords, usageRecordOf } from "@/lib/ai/features/usage-record";
import type { UsageRecord } from "@/lib/ai/features/usage-record";
import type {
  ChatRequest,
  ChatStep,
  ChatStepFailure,
  LlmConnection,
  LlmFailureCode,
  LlmPort,
} from "@/lib/ai/llm-port";
import { withAi } from "@/lib/ai/person-ai";
import type { PersonAi } from "@/lib/ai/person-ai";
import { maskJson, maskText } from "@/lib/ai/secret-mask";
import type { KeyFailure, StoredKey } from "@/lib/ai/stored-key";
import { ChangeLog } from "@/lib/agent/tools/change-log";
import type { ClientAction } from "@/lib/agent/tools/change-log";
import type { Change, StorageFailure, Stored } from "@/lib/agent/tools/finance-ports";
import { APP_TIME_ZONE, addDays, localDateTimeOf, monthOf } from "@/lib/agent/tools/local-time";
import { assembleContext, conversationStart } from "./context";
import type { ContextInput } from "./context";
import type { Clock, MessageStatus, MessageStore, NewMessage, Person, UsageStore } from "./conversation-ports";
import { fitAnswer, wrote } from "./chat-turn-parts";
import { callInput, createCallIds, textOf } from "./message-parts";
import type { MessagePart } from "./message-parts";
import {
  APP_REQUEST_TOKENS,
  REQUEST_TOKENS,
  estimateTokens,
  fitResults,
  tokensOfMessages,
  tokensOfTools,
} from "./token-budget";
import { createTools } from "./tool-set";
import type { ToolStores } from "./tool-set";

// Ported from AUREN's src/modules/conversation/chat-turn.ts, without the photos. The AI is
// chosen here (lib/ai/person-ai): the person's own key first, else the app's within its caps.
// The tools write on the server in the same turn, and the turn says what they wrote so that
// the person can undo it: the answer is stored with it. One row of ai_usage for each turn.

export interface TurnDeps extends ToolStores {
  llm: Pick<LlmPort, "streamChat">;
  clock: Clock;
  messages: MessageStore;
  usage: UsageStore;
  /** The person's AI, as `findPersonAi` chooses it. */
  findAi(): Promise<Result<PersonAi<StoredKey, KeyFailure>, KeyFailure>>;
  /** The provider of the person's own AI does not take their key any more. */
  markKeyRejected(own: StoredKey): Promise<void>;
  /**
   * The id of the use of a turn, made by the server: of what the app's AI claims, and of what
   * the person says, which is stored with it.
   */
  newUseId(): string;
}

export type TurnEvent =
  /** The message is stored. */
  | { type: "accepted"; messageId: string }
  /** A piece of the answer. The text of another step is another paragraph. */
  | { type: "text"; step: number; text: string }
  /** A tool ran. Its output is what the model gets. */
  | { type: "tool"; step: number; toolCallId: string; toolName: string; output: JsonObject };

export interface TurnInput {
  person: Person;
  text: string;
  /** The person stops the answer. */
  signal: AbortSignal;
  /** Whoever shows the answer, if anybody still does. */
  emit: (event: TurnEvent) => void;
}

export type TurnReason = LlmFailureCode | "aborted" | "step_limit" | "length" | "filtered" | null;

export interface TurnOutcome {
  status: MessageStatus;
  /** Why it is not complete. Null when it is. */
  reason: TurnReason;
  userMessageId: string;
  assistantMessageId: string;
  /** Of what the app's AI claimed, and of the row of ai_usage. */
  useId: string;
  paidBy: "person" | "app";
  /** Why their own AI did not answer, when the app's did. Null: it did, or they have none. */
  ownKeyFailure: KeyFailure | null;
  /** Every record that its tools created or changed, in order, with what undoes it. */
  changes: Change[];
  /** What the app opens for the person. */
  actions: ClientAction[];
}

export interface TurnFailure {
  code:
    | "empty_message"
    | "message_too_long"
    | "storage_unavailable"
    /**
     * Its answer was undone while it was being written: it stopped. What its tools wrote
     * after that is in `changes` only.
     */
    | "answer_undone"
    | KeyFailure["code"]
    | AppAiRefusal["code"];
  /** What its tools wrote before it failed: it can still be undone. */
  changes: Change[];
}

/** Calls to the model in one turn. */
export const MAX_STEPS = 8;
export const MAX_MESSAGE_LENGTH = 4000;
/** For everything: under the time that a function may run. */
export const TURN_BUDGET_MS = 240_000;

/** For each question to the storage, and for each tool. */
const STORE_MS = 10_000;
const TOOL_MS = 20_000;

const MAX_CALLS_PER_STEP = 12;
/** Searches are paid with the app's key: a few per step, and a day's of each person. */
const MAX_SEARCHES_PER_STEP = 4;
const MAX_HISTORY_MESSAGES = 200;
/** The movements of the context: the last ones of these days. */
const RECENT_DAYS = 60;
const RECENT_MOVEMENTS = 30;

interface StepsOutcome {
  parts: MessagePart[];
  status: MessageStatus;
  reason: TurnReason;
}

const partsSchema = z.array(assistantPartSchema);

/** What people read of an answer, whatever the database takes of the rest. */
function readable(parts: readonly MessagePart[]): string {
  return textOf(parts)
    .replace(/(?![\n\t])\p{Cc}/gu, "")
    .toWellFormed();
}

/** A provider refuses a conversation with other names. */
function safeToolName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) || "unknown";
}

/** What every provider takes as the id of a call. */
const SAFE_CALL_ID = /^[a-zA-Z0-9_-]{1,64}$/;

/** Gives the calls of a turn names and ids that can go back to any provider, without the key. */
function createCallCleaner(secret: string): (parts: AssistantPart[]) => AssistantPart[] {
  const used = new Set<string>();
  const ids = createCallIds(used);

  return (parts) => {
    const hidden = partsSchema.parse(JSON.parse(maskJson(JSON.stringify(parts), secret)));
    return hidden.map((part) => {
      if (part.type !== "tool-call") return part;
      const { toolCallId: id } = part;
      const toolCallId = SAFE_CALL_ID.test(id) && !used.has(id) ? id : ids(id);
      used.add(toolCallId);
      // Cleaning a name may write the key.
      const toolName = safeToolName(maskText(safeToolName(part.toolName), secret));
      return { ...part, toolCallId, toolName };
    });
  };
}

function refusal(error: string, message: string): JsonObject {
  return { ok: false, error, message };
}

/** The error may hold data of the person. */
function nameOf(error: Error | null): string {
  return error?.name ?? "unknown";
}

/** What it answers, or `late` when it takes too long. */
async function inTime<T>(ask: () => Promise<T>, late: T, ms: number): Promise<T> {
  const { promise, resolve } = Promise.withResolvers<T>();
  const timer = setTimeout(() => resolve(late), ms);
  try {
    return await Promise.race([ask(), promise]);
  } finally {
    clearTimeout(timer);
  }
}

/** A storage that throws, or that never answers, is one that is not available. */
async function asking<T, E = StorageFailure>(
  ask: () => Promise<Result<T, E | StorageFailure>>,
): Promise<Result<T, E | StorageFailure>> {
  const unavailable: Result<T, StorageFailure> = err({ code: "unavailable" });
  try {
    return await inTime(ask, unavailable, STORE_MS);
  } catch (error) {
    const reason = nameOf(error instanceof Error ? error : null);
    console.error("Conversation: the storage broke", { reason });
    return unavailable;
  }
}

/** Of the person's own key, or of the app's AI. */
function connectionOf(chosen: StoredKey | AppAiUse["connection"]): LlmConnection {
  return "validatedAt" in chosen ? chosen.connection : chosen;
}

/** One turn in progress. */
class Turn {
  private readonly deps: TurnDeps;
  private readonly input: TurnInput;
  private readonly connection: LlmConnection;
  private readonly signal: AbortSignal;
  private readonly tools: AgentTool[];
  /** One for each call to the model, recorded together at the end. */
  private readonly calls: UsageRecord[] = [];
  /** What the model wrote and what its tools answered, until now. */
  private readonly parts: MessagePart[] = [];
  /** What its tools wrote. */
  private readonly log: ChangeLog;
  /** Of the answer: the same while it is kept and when it ends. */
  readonly answerId: string;
  /** Stops it when its answer was undone meanwhile. */
  private readonly halt = new AbortController();

  constructor(deps: TurnDeps, input: TurnInput, connection: LlmConnection, log: ChangeLog, signal: AbortSignal) {
    this.deps = deps;
    this.input = input;
    this.connection = connection;
    this.signal = AbortSignal.any([signal, this.halt.signal]);
    this.log = log;
    this.answerId = crypto.randomUUID();
    this.tools = createTools(deps, log);
  }

  /** Somebody undid its answer while it was being written: it writes nothing more. */
  get undone(): boolean {
    return this.halt.signal.aborted;
  }

  emit(event: TurnEvent): void {
    try {
      this.input.emit(event);
    } catch {
      // Whoever shows it may be gone. The turn goes on: it is stored at the end.
    }
  }

  /** It never throws: what breaks is a turn that failed. Null: something could not be read. */
  async answer(now: Date, messageId: string): Promise<StepsOutcome | null> {
    const { userId } = this.input.person;
    try {
      const context = await this.readContext(now, messageId);
      if (!context) return null;
      const session: ToolSession = { userId, timeZone: APP_TIME_ZONE, now, messageId, heightCm: null };
      return await this.run(assembleContext(context), session);
    } catch (error) {
      const reason = nameOf(error instanceof Error ? error : null);
      console.error("Conversation: a turn broke", { reason });
      return { parts: this.parts, status: "failed", reason: "unavailable" };
    }
  }

  /** As the database takes it. The key is hidden after the cleaning, which may put it together. */
  storable(parts: MessagePart[]): MessagePart[] {
    const { apiKey } = this.connection;
    try {
      return fitAnswer(parts, (json) => maskJson(json, apiKey));
    } catch {
      return [];
    }
  }

  /** How it ended, with what is stored of it. Without all of its words, it is not complete. */
  stored({ parts, status, reason }: StepsOutcome): StepsOutcome {
    const kept = this.storable(parts);
    const whole = maskText(readable(parts), this.connection.apiKey);
    const isCut = status === "complete" && readable(kept).length < whole.length;
    return isCut
      ? { parts: kept, status: "interrupted", reason: "length" }
      : { parts: kept, status, reason };
  }

  /** What all of its calls took, in one row of ai_usage. It never fails. */
  async recordUsage(): Promise<void> {
    const record = sumUsageRecords(this.calls);
    if (!record) return;
    const { userId } = this.input.person;
    const stored = await asking(() => this.deps.usage.record(userId, record));
    if (stored.ok) return;
    const { provider, outcome } = record;
    console.error("Conversation: the usage was not recorded", { provider, outcome });
  }

  /** Null: some of it could not be read. */
  private async readContext(now: Date, messageId: string): Promise<ContextInput | null> {
    const { finance, facts, messages } = this.deps;
    const { person, text } = this.input;
    const { userId } = person;
    const today = localDateTimeOf(now).date;
    const month = monthOf(today);
    const recent = { from: addDays(today, -RECENT_DAYS), to: today, type: null, category: null, text: null };

    const [settings, cards, goals, totals, movements, said, known] = await Promise.all([
      asking(() => finance.settings(userId)),
      asking(() => finance.cards(userId)),
      asking(() => finance.savingsGoals(userId)),
      asking(() => finance.totals(userId, { ...month, type: null, category: null, text: null })),
      asking(() => finance.movements(userId, { ...recent, limit: RECENT_MOVEMENTS })),
      asking(() => messages.listSince(userId, conversationStart(now), MAX_HISTORY_MESSAGES)),
      asking(() => facts.listFacts(userId)),
    ]);
    if (!settings.ok || !cards.ok || !goals.ok || !totals.ok || !movements.ok || !said.ok || !known.ok) {
      return null;
    }

    return {
      person,
      settings: settings.value,
      cards: cards.value,
      goals: goals.value,
      facts: known.value,
      month: totals.value,
      recent: movements.value,
      history: said.value.filter(({ id }) => id !== messageId),
      text,
      now,
      tools: this.tools,
    };
  }

  /** Calls the model and runs its tools until it has nothing else to do. */
  private async run(
    context: Pick<ChatRequest, "system" | "messages">,
    session: ToolSession,
  ): Promise<StepsOutcome> {
    const { parts } = this;
    const clean = createCallCleaner(this.connection.apiKey);
    const messages: ChatMessage[] = [...context.messages];
    let size =
      estimateTokens(context.system) + tokensOfTools(this.tools) + tokensOfMessages(messages);
    const isOurs = this.connection.paidBy === "app";
    const limit = isOurs ? APP_REQUEST_TOKENS : REQUEST_TOKENS;
    const ended = (status: MessageStatus, reason: StepsOutcome["reason"]): StepsOutcome => ({
      parts,
      status,
      reason,
    });

    // What the next ones add is cut to fit.
    if (isOurs && size > limit) return ended("interrupted", "step_limit");

    for (let step = 1; step <= MAX_STEPS; step += 1) {
      if (this.signal.aborted) return ended(...this.stopped());

      const request = { system: context.system, tools: this.tools, messages: [...messages] };
      const outcome = await this.call(request, step);
      this.record(request, outcome);
      if (!outcome.ok) {
        // The reasoning of an answer that was cut is of no use to anybody.
        parts.push(...outcome.error.parts.filter(({ type }) => type === "text"));
        const { code } = outcome.error;
        return code === "aborted" ? ended(...this.stopped()) : ended("failed", code);
      }

      const cleaned = clean(outcome.value.parts);
      const written = cleaned.map((part) =>
        part.type === "tool-call" ? { ...part, input: callInput(part.input) } : part,
      );
      parts.push(...written);
      const { finish } = outcome.value;
      if (finish !== "complete") return ended("interrupted", finish);

      const calls = cleaned.flatMap((part) => (part.type === "tool-call" ? [part] : []));
      if (calls.length === 0) {
        return parts.length > 0 ? ended("complete", null) : ended("failed", "unavailable");
      }
      const answered: AssistantMessage = { role: "assistant", content: written };
      size += tokensOfMessages([answered]);
      const results = await this.runCalls(calls, session, step);
      const fitted = fitResults(results, limit - size);
      parts.push(...(fitted ?? results));
      // The next request would be too long.
      if (!fitted) return ended("interrupted", "step_limit");

      const told: ToolMessage = { role: "tool", content: fitted };
      size += tokensOfMessages([told]);
      messages.push(answered, told);
    }
    return this.signal.aborted ? ended(...this.stopped()) : ended("interrupted", "step_limit");
  }

  /** The person stopped it, or it took too long. */
  private stopped(): [MessageStatus, StepsOutcome["reason"]] {
    return this.input.signal.aborted ? ["interrupted", "aborted"] : ["failed", "unavailable"];
  }

  private async call(
    request: ChatRequest,
    step: number,
  ): Promise<Result<ChatStep, ChatStepFailure>> {
    const say = (text: string): void => this.emit({ type: "text", step, text });
    try {
      return await this.deps.llm.streamChat(this.connection, request, this.signal, say);
    } catch {
      // The port does not throw. If it did, the error could hold anything.
      return err({ code: "unavailable", parts: [], usage: null });
    }
  }

  /** One by one: a call may change what another one wrote. */
  private async runCalls(
    calls: ToolCallPart[],
    session: ToolSession,
    step: number,
  ): Promise<ToolResultPart[]> {
    const results: ToolResultPart[] = [];
    let searches = 0;
    for (const [index, { toolCallId, toolName, input }] of calls.entries()) {
      const isSearch = toolName === "search_web";
      if (isSearch) searches += 1;
      const output =
        isSearch && searches > MAX_SEARCHES_PER_STEP
          ? refusal("limit_reached", `Como mucho ${MAX_SEARCHES_PER_STEP} búsquedas en la web por vez. Usá lo que encontraste.`)
          : await this.runCall(toolName, input, session, index);
      results.push({
        type: "tool-result",
        toolCallId,
        toolName,
        output: { type: "json", value: output },
      });
      if (wrote(toolName, output)) await this.keep(results);
      this.emit({ type: "tool", step, toolCallId, toolName, output });
    }
    return results;
  }

  /**
   * Keeps what there is of the answer, with what its tools wrote, each time that a tool
   * writes: if this server dies, what it did is known and can be undone once its turn is over.
   * The message that ends the turn takes its place. If it cannot be kept, the end of the turn
   * stores it. If it was undone meanwhile, the turn stops.
   */
  private async keep(results: readonly ToolResultPart[]): Promise<void> {
    const { userId } = this.input.person;
    const parts = this.storable([...this.parts, ...results]);
    const answer: NewMessage = { id: this.answerId, role: "assistant", parts, status: "writing", changes: this.log.changes() };
    const kept = await asking(() => this.deps.messages.append(userId, answer));
    if (!kept.ok && kept.error.code === "undone") this.halt.abort();
  }

  private async runCall(
    name: string,
    input: ToolCallPart["input"],
    session: ToolSession,
    index: number,
  ): Promise<JsonObject> {
    if (this.signal.aborted) {
      return refusal("unavailable", "Se detuvo antes de correr. No cambió nada.");
    }
    if (index >= MAX_CALLS_PER_STEP) {
      return refusal("limit_reached", `Como mucho ${MAX_CALLS_PER_STEP} llamadas por vez. Llamalo de nuevo.`);
    }
    const tool = this.tools.find((one) => one.name === name);
    if (!tool) return refusal("invalid_input", "No hay ninguna herramienta con ese nombre.");
    const late = refusal("unavailable", "Tardó demasiado: puede que se haya guardado o no.");
    return inTime(() => tool.run(input, session), late, TOOL_MS);
  }

  private record(request: ChatRequest, outcome: Result<ChatStep, ChatStepFailure>): void {
    const code = outcome.ok ? "ok" : outcome.error.code;
    this.calls.push(usageRecordOf("chat", this.connection, request, outcome, code));
  }
}

/** Without what the database cannot store. */
function cleanMessage(text: string): string {
  return text.replaceAll("\u0000", "").toWellFormed().trim();
}

type Answered = Omit<TurnOutcome, "useId" | "paidBy" | "ownKeyFailure" | "changes" | "actions">;

/**
 * The message is stored before the model is called and the answer at the end, also when it
 * is cut. The answer of a turn that fails is still a turn: only the storage makes it an
 * error. It always ends, and never throws.
 */
async function answerWith(
  deps: TurnDeps,
  input: TurnInput,
  connection: LlmConnection,
  log: ChangeLog,
  useId: string,
): Promise<Result<Answered, "storage_unavailable" | "answer_undone">> {
  const { userId } = input.person;
  const now = deps.clock.now();
  const said = await asking(() =>
    deps.messages.append(userId, {
      id: useId,
      role: "user",
      parts: [{ type: "text", text: input.text }],
      status: "complete",
      changes: [],
    }),
  );
  if (!said.ok) return err("storage_unavailable");

  const budget = new AbortController();
  const timer = setTimeout(() => budget.abort(), TURN_BUDGET_MS);
  try {
    const signal = AbortSignal.any([input.signal, budget.signal]);
    const turn = new Turn(deps, input, connection, log, signal);
    const messageId = said.value.id;
    turn.emit({ type: "accepted", messageId });

    const ended = await turn.answer(now, messageId);
    const outcome = ended && turn.stored(ended);
    const answered = turn.undone
      ? err({ code: "undone" })
      : await asking(() =>
          deps.messages.append(userId, {
            id: turn.answerId,
            role: "assistant",
            parts: outcome?.parts ?? [],
            status: outcome?.status ?? "failed",
            changes: log.changes(),
          }),
        );
    await turn.recordUsage();
    if (!answered.ok && answered.error.code === "undone") return err("answer_undone");
    if (!outcome || !answered.ok) return err("storage_unavailable");

    return ok({
      status: outcome.status,
      reason: outcome.reason,
      userMessageId: messageId,
      assistantMessageId: answered.value.id,
    });
  } finally {
    clearTimeout(timer);
  }
}

/** What a provider says of the app's own account is the app's to fix: to the person, unavailable. */
function reasonFor(reason: TurnReason, paidBy: "person" | "app"): TurnReason {
  const isProvider = reason !== null && reason !== "aborted" && reason !== "step_limit";
  const isAnswer = reason === "length" || reason === "filtered";
  return paidBy === "app" && isProvider && !isAnswer ? "unavailable" : reason;
}

/** The person's AI, or why there is none. A broken finder is an unknown one. */
async function findAi(deps: TurnDeps): Promise<Result<PersonAi<StoredKey, KeyFailure>, KeyFailure>> {
  try {
    return await deps.findAi();
  } catch (error) {
    console.error("Conversation: the AI of the person could not be read", {
      reason: nameOf(error instanceof Error ? error : null),
    });
    return err({ code: "unavailable" });
  }
}

/**
 * One message of a person and its answer, with their own AI or the app's. A person without
 * one, or without app's AI left today, is refused before anything is stored. It never throws.
 */
export async function runChatTurn(
  deps: TurnDeps,
  input: TurnInput,
): Promise<Result<TurnOutcome, TurnFailure>> {
  const text = cleanMessage(input.text);
  if (text === "") return err({ code: "empty_message", changes: [] });
  if (text.length > MAX_MESSAGE_LENGTH) return err({ code: "message_too_long", changes: [] });

  const found = await findAi(deps);
  if (!found.ok) return err({ code: found.error.code, changes: [] });
  const ai = found.value;

  const useId = deps.newUseId();
  const log = new ChangeLog();
  const use = { userId: input.person.userId, useId, kind: "chat" } as const;
  const ran = await withAi(ai, use, deps.llm, (chosen, llm) =>
    answerWith({ ...deps, llm }, { ...input, text }, connectionOf(chosen), log, useId),
  );
  if (!ran.ok) return err({ code: ran.error.code, changes: [] });

  const answered = ran.value.value;
  const changes = log.changes();
  if (!answered.ok) return err({ code: answered.error, changes });
  if (ai.paidBy === "person" && answered.value.reason === "rejected_key") await deps.markKeyRejected(ai.own);

  return ok({
    ...answered.value,
    reason: reasonFor(answered.value.reason, ai.paidBy),
    useId,
    paidBy: ai.paidBy,
    ownKeyFailure: ai.paidBy === "app" ? ai.ownKeyFailure : null,
    changes,
    actions: log.actions(),
  });
}
