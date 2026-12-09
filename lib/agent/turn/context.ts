import type { ChatMessage, JsonObject, UserMessage, UserText } from "@/lib/ai/chat-message";
import { dataBlock } from "@/lib/ai/data-block";
import type { ChatRequest, ChatTool } from "@/lib/ai/llm-port";
import { describeCard, describeGoal, describeMovement, describeTotals } from "@/lib/agent/tools/describe";
import type {
  Card,
  FinanceSettings,
  Movement,
  PeriodTotals,
  SavingsGoal,
} from "@/lib/agent/tools/finance-ports";
import { APP_TIME_ZONE, instantOf, localDateTimeOf } from "@/lib/agent/tools/local-time";
import { FACT_KINDS } from "@/lib/agent/tools/memory-ports";
import type { Fact } from "@/lib/agent/tools/memory-ports";
import type { Person, StoredMessage } from "./conversation-ports";
import { createCallIds, textOf, toChatMessages } from "./message-parts";
import { SYSTEM_PROMPT } from "./system-prompt";
import { CONTEXT_TOKENS, estimateTokens, tokensOfMessages, tokensOfTools } from "./token-budget";

// Ported from AUREN's src/modules/conversation/context.ts, with the data of a person's money
// instead of their days: the totals of the month (added up by the store), their last
// movements with ids, their cards and goals, what they said about themselves (facts), and the
// date and time of Argentina.

export interface ContextInput {
  person: Person;
  settings: FinanceSettings;
  cards: Card[];
  goals: SavingsGoal[];
  /** What the person said about themselves, in earlier conversations. */
  facts: Fact[];
  /** Of the month of today, in Argentina. */
  month: PeriodTotals;
  /** The last ones, newest first. */
  recent: Movement[];
  /** The messages since `conversationStart`, oldest first, without the new one. */
  history: StoredMessage[];
  text: string;
  now: Date;
  tools: readonly ChatTool[];
}

const MOVEMENTS_TOKENS = 4000;
const GOALS_TOKENS = 2000;
const FACTS_TOKENS = 4000;
/** So that midnight does not cut a conversation in two. */
const MIN_CONVERSATION_MS = 6 * 60 * 60_000;

/** Since when the messages are part of the conversation: today, or at least a few hours. */
export function conversationStart(now: Date): Date {
  const midnight = instantOf(localDateTimeOf(now).date, "00:00");
  return new Date(Math.min(midnight.getTime(), now.getTime() - MIN_CONVERSATION_MS));
}

/** The names of the blocks, also with characters that nobody sees inside. */
const BLOCK_NAMES = ["person_profile", "month", "recent_movements", "savings_goals", "now"]
  .map((name) => [...name].join("\\p{Cf}*"))
  .join("|");
/** What opens or closes a block: `<`, or the characters that look like it, before its name. */
const BLOCK_STARTS = new RegExp(
  `[<\\uff1c\\ufe64](?=[\\s/\\p{Cc}\\p{Cf}]*(?:${BLOCK_NAMES})(?![\\p{L}\\p{N}_]))`,
  "giu",
);

/** What somebody says cannot pass for a block of the app. */
function withoutBlocks(text: string): string {
  return text.replace(BLOCK_STARTS, "[");
}

/** The same in every process, whatever its language. */
function byText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** The ones that fit, in the order given. */
function fitting(described: JsonObject[], tokens: number): JsonObject[] {
  const kept: JsonObject[] = [];
  let total = 0;
  for (const one of described) {
    total += estimateTokens(JSON.stringify(one));
    if (total > tokens) break;
    kept.push(one);
  }
  return kept;
}

/** By kind and then by what they say, in an order that does not depend on the storage. */
function sortFacts(facts: Fact[]): Fact[] {
  return FACT_KINDS.flatMap((kind) =>
    facts.filter((fact) => fact.kind === kind).sort((a, b) => byText(a.content, b.content) || byText(a.id, b.id)),
  );
}

/** Those that fit. */
function describeFacts(facts: Fact[]): JsonObject {
  const shown = fitting(sortFacts(facts).map(({ kind, content }) => ({ kind, content })), FACTS_TOKENS);
  return { facts: shown, ...(shown.length < facts.length ? { more_facts_hidden: facts.length - shown.length } : {}) };
}

function describeProfile({ displayName }: Person, settings: FinanceSettings, cards: Card[], facts: Fact[]): JsonObject {
  const sorted = cards.toSorted((a, b) => byText(a.name, b.name) || byText(a.id, b.id));
  return {
    ...(displayName === null ? {} : { name: displayName }),
    base_currency: settings.baseCurrency,
    ars_rate_type: settings.rateType,
    cards: sorted.map(describeCard),
    ...describeFacts(facts),
  };
}

/** The newest that fit, newest first, in an order that does not depend on the storage. */
function describeRecent(recent: Movement[], baseCurrency: string): JsonObject {
  const sorted = recent.toSorted((a, b) => byText(b.date, a.date));
  const shown = fitting(
    sorted.map((movement) => describeMovement(movement, baseCurrency)),
    MOVEMENTS_TOKENS,
  );
  return { movements: shown, ...(shown.length < recent.length ? { older_not_shown: recent.length - shown.length } : {}) };
}

function describeGoals(goals: SavingsGoal[]): JsonObject {
  const sorted = goals.toSorted((a, b) => byText(a.deadline, b.deadline) || byText(a.id, b.id));
  const shown = fitting(sorted.map(describeGoal), GOALS_TOKENS);
  return { goals: shown, ...(shown.length < goals.length ? { more_not_shown: goals.length - shown.length } : {}) };
}

function describeMonth(month: PeriodTotals): JsonObject {
  return { month: month.from.slice(0, 7), ...describeTotals(month, false) };
}

function describeNow(now: Date): JsonObject {
  const { date, weekday, time } = localDateTimeOf(now);
  return { date, weekday, time, time_zone: APP_TIME_ZONE };
}

/** What a person said and what was answered. It stays or goes whole. */
interface Turn {
  said: string[];
  answers: ChatMessage[];
}

/** Turns that were not answered join the next one: some models want the roles to alternate. */
function turnsOf(history: StoredMessage[]): Turn[] {
  const turns: Turn[] = [];
  const ids = createCallIds();
  for (const { id, role, parts } of history) {
    const last = turns.at(-1);
    if (role === "user") {
      const text = withoutBlocks(textOf(parts));
      if (last && last.answers.length === 0) last.said.push(text);
      else turns.push({ said: [text], answers: [] });
    }
    if (role === "assistant" && last) {
      const safe = parts.map((part) =>
        part.type === "text" ? { ...part, text: withoutBlocks(part.text) } : part,
      );
      // With the message: a provider may number the calls of each answer from zero.
      last.answers.push(...toChatMessages(safe, (call) => ids(`${id}\n${call}`)));
    }
  }
  return turns;
}

/** With a separation: some providers join the texts of a message as they are. */
function userTexts(said: string[]): UserText[] {
  return said.map((text, index) => ({
    type: "text",
    text: index < said.length - 1 ? `${text}\n\n` : text,
  }));
}

function messagesOf(turns: Turn[]): ChatMessage[] {
  return turns.flatMap(({ said, answers }): ChatMessage[] => {
    const user: UserMessage = { role: "user", content: userTexts(said) };
    return [user, ...answers];
  });
}

function sizeOf(turn: Turn): number {
  return tokensOfMessages(messagesOf([turn]));
}

/** The oldest turns go until the rest fits. */
function cutTurns(turns: Turn[], tokens: number): Turn[] {
  const sizes = turns.map(sizeOf);
  let start = 0;
  let total = sizes.reduce((sum, size) => sum + size, 0);
  while (start < turns.length - 1 && total > tokens) {
    total -= sizes[start] ?? 0;
    start += 1;
  }
  return turns.slice(start).map((turn) => (total > tokens ? cutUnanswered(turn, tokens) : turn));
}

/** Alone, the last turn loses the oldest messages that nobody answered. The new one always stays. */
function cutUnanswered(turn: Turn, tokens: number): Turn {
  let { said } = turn;
  while (said.length > 1 && sizeOf({ ...turn, said }) > tokens) said = said.slice(1);
  return { ...turn, said };
}

/**
 * The request of a turn, from what never changes to what always does, so that the
 * provider can cache the start: the system prompt and the tools, the profile with the
 * cards and the facts, and then the month, the movements, the goals, the hour and the conversation.
 *
 * The system prompt is a constant. Everything about the person travels as data of the
 * first message.
 */
export function assembleContext(input: ContextInput): Pick<ChatRequest, "system" | "messages"> {
  const { person, settings, now } = input;

  const profile = dataBlock("person_profile", describeProfile(person, settings, input.cards, input.facts));
  const volatile =
    dataBlock("month", describeMonth(input.month)) +
    dataBlock("recent_movements", describeRecent(input.recent, settings.baseCurrency)) +
    dataBlock("savings_goals", describeGoals(input.goals)) +
    dataBlock("now", describeNow(now));

  const fixedTokens = estimateTokens(SYSTEM_PROMPT + profile + volatile) + tokensOfTools(input.tools);
  const turns = turnsOf(input.history);
  const last = turns.at(-1);
  const text = withoutBlocks(input.text);
  if (last && last.answers.length === 0) last.said.push(text);
  else turns.push({ said: [text], answers: [] });

  const [first, ...rest] = messagesOf(cutTurns(turns, CONTEXT_TOKENS - fixedTokens));
  const content: UserText[] = [
    { type: "text", text: profile, endsStablePrefix: true },
    { type: "text", text: volatile },
    ...(first?.role === "user" ? first.content : []),
  ];
  return { system: SYSTEM_PROMPT, messages: [{ role: "user", content }, ...rest] };
}
