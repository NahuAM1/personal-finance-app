import { ok } from "@/lib/result";
import type { ChatMessage, JsonObject } from "@/lib/ai/chat-message";
import type { UsageRecord } from "@/lib/ai/features/usage-record";
import type { ChatRequest, LlmConnection, LlmPort } from "@/lib/ai/llm-port";
import type { PersonAi } from "@/lib/ai/person-ai";
import type { KeyFailure, StoredKey } from "@/lib/ai/stored-key";
import { InMemoryAgentSql } from "@/lib/agent/tools/in-memory-agent-sql";
import { InMemoryFinance } from "@/lib/agent/tools/in-memory-finance";
import { InMemoryMemory } from "@/lib/agent/tools/in-memory-memory";
import { instantOf } from "@/lib/agent/tools/local-time";
import { runChatTurn } from "@/lib/agent/turn/chat-turn";
import type { Person } from "@/lib/agent/turn/conversation-ports";
import { InMemoryConversation } from "@/lib/agent/turn/in-memory-conversation";
import { callInput, textOf } from "@/lib/agent/turn/message-parts";
import type { MessagePart } from "@/lib/agent/turn/message-parts";
import { FAKE_MARKET, FAKE_RATES, fakeSearch } from "./fakes";
import { settingsOf } from "./finance-case";
import type { FinanceCase, Seeded } from "./finance-case";
import { scoreCase } from "./score-case";
import type { CaseScore, SeenCall, Snapshot } from "./score-case";

// Ported from AUREN's evals/run-cases.ts. Each case runs the real turn of the agent
// (lib/agent/turn/chat-turn) with the person's own AI, against stores in memory that hold
// only what the case seeds, and with quotes and searches that never leave this process.

/** Invented. The eval never holds data of a real person. */
export const EVAL_USER = "5e0f8a2c-1d3b-4c6e-9a7f-2b8d4e6f0a1c";

const PERSON: Person = { userId: EVAL_USER, role: "free", displayName: "Sofía" };

/** For the scripted models, which call no provider. */
export const STUB_CONNECTION: LlmConnection = {
  provider: "openai_compatible",
  model: "stub",
  apiKey: "no-key",
  baseUrl: null,
};

export type ChatModel = Pick<LlmPort, "streamChat">;

/** The model of one case. A scripted one needs to know which, and the ids of its seeds. */
export type ModelOf = (one: FinanceCase, seeded: Seeded) => ChatModel;

export interface CaseRun {
  score: CaseScore;
  /** Why the turn did not end with an answer. Null: it did. */
  failure: string | null;
  /** One record for the turn, with what all of its calls took. */
  usage: UsageRecord[];
  calls: SeenCall[];
  /** The text of the answer. */
  reply: string;
}

/** Nothing that comes after can work. */
const FATAL: readonly string[] = ["rejected_key", "no_credit", "model_unavailable", "no_tool_support", "invalid_base_url"];

function idOf<T extends { id: string }>(records: readonly T[], nameOf: (record: T) => string): (name: string) => string {
  return (name) => records.find((record) => nameOf(record) === name)?.id ?? `not-seeded-${name}`;
}

function seedWorld(one: FinanceCase, finance: InMemoryFinance): Seeded {
  const settings = settingsOf(one);
  finance.setSettings(EVAL_USER, settings);
  const movements = (one.seed?.movements ?? []).map((seed) => finance.seedMovement(EVAL_USER, seed));
  const cards = (one.seed?.cards ?? []).map((card) => finance.seedCard(EVAL_USER, card));
  const goals = (one.seed?.goals ?? []).map((goal) =>
    finance.seedGoal(EVAL_USER, { ...goal, currency: settings.baseCurrency }),
  );
  return {
    movementId: idOf(movements, ({ description }) => description),
    cardId: idOf(cards, ({ name }) => name),
    goalId: idOf(goals, ({ name }) => name),
  };
}

/** Copies: the store changes some of its records in place. */
async function snapshotOf(finance: InMemoryFinance, memory: InMemoryMemory): Promise<Snapshot> {
  const cards = await finance.cards(EVAL_USER);
  return {
    movements: finance.movementsOf(EVAL_USER),
    purchases: finance.purchasesOf(EVAL_USER).map((purchase) => ({ ...purchase })),
    goals: finance.goalsOf(EVAL_USER).map((goal) => ({ ...goal })),
    facts: memory.factsOf(EVAL_USER).map((fact) => ({ ...fact })),
    cards: cards.ok ? cards.value : [],
  };
}

/** Keeps every request, to know what the model was given. */
function recording(model: ChatModel, asked: ChatRequest[]): ChatModel {
  return {
    streamChat(connection, request, signal, onText) {
      asked.push(request);
      return model.streamChat(connection, request, signal, onText);
    },
  };
}

/** What the person and the tools told the model, never what the model said itself. */
function givenIn(messages: readonly ChatMessage[]): string[] {
  return messages.flatMap((message) => {
    if (message.role === "user") return message.content.map(({ text }) => text);
    if (message.role === "tool") return [JSON.stringify(message.content)];
    return [];
  });
}

/** What the tools answered, by the id of their call. */
function outputsOf(parts: readonly MessagePart[]): Map<string, JsonObject> {
  const outputs = new Map<string, JsonObject>();
  for (const part of parts) if (part.type === "tool-result") outputs.set(part.toolCallId, part.output.value);
  return outputs;
}

function callsOf(parts: readonly MessagePart[]): SeenCall[] {
  const outputs = outputsOf(parts);
  return parts.flatMap((part) =>
    part.type === "tool-call"
      ? [{ name: part.toolName, input: callInput(part.input), ok: outputs.get(part.toolCallId)?.ok === true }]
      : [],
  );
}

async function storeTotalOf(one: FinanceCase, finance: InMemoryFinance): Promise<number | null> {
  const total = one.reply?.total;
  if (!total) return null;
  const { type, category, from, to } = total;
  const totals = await finance.totals(EVAL_USER, { from, to, type, category, text: null });
  if (!totals.ok) return null;
  return totals.value.byType.find((one) => one.type === type)?.total ?? 0;
}

async function runCase(one: FinanceCase, connection: LlmConnection, modelOf: ModelOf): Promise<CaseRun> {
  const [date = "", time = ""] = one.at.split("T");
  const now = instantOf(date, time);
  const clock = { now: (): Date => now };
  const conversation = new InMemoryConversation(clock);
  const finance = new InMemoryFinance();
  const memory = new InMemoryMemory();
  const seeded = seedWorld(one, finance);
  const before = await snapshotOf(finance, memory);
  const asked: ChatRequest[] = [];
  const ai: PersonAi<StoredKey, KeyFailure> = { paidBy: "person", own: { connection, validatedAt: now.toISOString() } };

  const outcome = await runChatTurn(
    {
      llm: recording(modelOf(one, seeded), asked),
      clock,
      messages: conversation,
      usage: conversation,
      finance,
      facts: memory,
      rates: FAKE_RATES,
      sql: new InMemoryAgentSql(finance),
      market: FAKE_MARKET,
      search: fakeSearch,
      findAi: async () => ok(ai),
      markKeyRejected: async () => {},
      newUseId: () => crypto.randomUUID(),
    },
    { person: PERSON, text: one.message, signal: new AbortController().signal, emit: () => {} },
  );

  const answer = conversation.messagesOf(EVAL_USER).findLast(({ role }) => role === "assistant");
  const parts = answer?.parts ?? [];
  const calls = callsOf(parts);
  const reply = textOf(parts);
  // The answers of the tools of a last step that no request carried are in the stored answer.
  const answered = [...outputsOf(parts).values()].map((output) => JSON.stringify(output));
  const given = [...asked.flatMap(({ messages }) => givenIn(messages)), ...answered].join("\n");
  const score = scoreCase(one, {
    before,
    after: await snapshotOf(finance, memory),
    calls,
    reply,
    given,
    storeTotal: await storeTotalOf(one, finance),
  });
  const failure = outcome.ok ? outcome.value.reason : outcome.error.code;
  return { score, failure, usage: conversation.usageOf(EVAL_USER), calls, reply };
}

/** One by one, so that a provider does not slow down the rest. It stops when none can work. */
export async function runCases(
  cases: readonly FinanceCase[],
  connection: LlmConnection,
  modelOf: ModelOf,
): Promise<CaseRun[]> {
  const runs: CaseRun[] = [];
  for (const one of cases) {
    const run = await runCase(one, connection, modelOf);
    runs.push(run);
    if (run.failure !== null && FATAL.includes(run.failure)) break;
  }
  return runs;
}
