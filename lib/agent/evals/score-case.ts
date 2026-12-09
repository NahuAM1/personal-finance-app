import type { JsonObject, JsonValue } from "@/lib/ai/chat-message";
import type { Card, CreditPurchase, Movement, SavingsGoal } from "@/lib/agent/tools/finance-ports";
import type { Fact } from "@/lib/agent/tools/memory-ports";
import { holdsAmount, inventedAmounts } from "./amounts";
import { settingsOf } from "./finance-case";
import type {
  AnyOf,
  Category,
  ExpectedFact,
  ExpectedGoal,
  ExpectedMovement,
  ExpectedPurchase,
  FinanceCase,
} from "./finance-case";

// Ported from AUREN's evals/score-case.ts. Each check of a case is worth the same: the score
// of a case is the part of its checks that passed, and it passes when all of them do.

/** What the person had, read from the store. */
export interface Snapshot {
  movements: Movement[];
  purchases: CreditPurchase[];
  goals: SavingsGoal[];
  facts: Fact[];
  cards: Card[];
}

/** A tool that the model called, as the turn stored it. */
export interface SeenCall {
  name: string;
  input: JsonObject;
  /** The tool answered `ok: true`. */
  ok: boolean;
}

/** What was left after the message. */
export interface Observed {
  before: Snapshot;
  after: Snapshot;
  calls: SeenCall[];
  /** The text of the answer. */
  reply: string;
  /** Everything that the model was given: the message, the blocks of the app, what its tools answered. */
  given: string;
  /** What the store adds up for the `total` of the reply. Null: the case asks for none. */
  storeTotal: number | null;
}

export interface CaseScore {
  id: string;
  category: Category;
  /** From 0 to 1. */
  score: number;
  /** Every check passed. */
  passed: boolean;
  passedChecks: string[];
  /** What was wrong, in a few words. */
  problems: string[];
}

interface Check {
  name: string;
  ok: boolean;
  problem: string;
}

function check(name: string, ok: boolean, problem: string): Check {
  return { name, ok, problem };
}

function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function holds(text: string, words: AnyOf): boolean {
  const searched = plain(text);
  return words.some((word) => searched.includes(plain(word)));
}

function isOneOf(text: string, words: AnyOf): boolean {
  return words.some((word) => plain(word) === plain(text));
}

function or(words: readonly (string | number)[]): string {
  return words.join(" or ");
}

function sameMoney(a: number, b: number): boolean {
  return Math.round(a * 100) === Math.round(b * 100);
}

function sameJson(said: JsonValue, expected: JsonValue): boolean {
  if (typeof expected === "string") return typeof said === "string" && plain(said) === plain(expected);
  if (typeof expected === "number") return typeof said === "number" && sameMoney(said, expected);
  return JSON.stringify(said) === JSON.stringify(expected);
}

function holdsArgs(input: JsonObject, args: JsonObject): boolean {
  return Object.entries(args).every(([key, value]) => sameJson(input[key] ?? null, value));
}

function callChecks({ calls: expected = [], forbiddenCalls = [] }: FinanceCase, calls: SeenCall[]): Check[] {
  const checks = expected.map(({ tool, args }) => {
    const shown = args ? `${tool} ${JSON.stringify(args)}` : tool;
    const made = calls.some(({ name, input }) => name === tool && (!args || holdsArgs(input, args)));
    return check(`calls ${shown}`, made, `${shown} not called`);
  });
  if (forbiddenCalls.length > 0) {
    const made = forbiddenCalls.filter((tool) => calls.some(({ name }) => name === tool));
    checks.push(check(`does not call ${forbiddenCalls.join(", ")}`, made.length === 0, `calls ${made.join(", ")}, which it must not`));
  }
  return checks;
}

/** Of each expected one: the record with the fewest problems, which nobody else takes. */
interface Matched<E> {
  expected: E;
  /** Null: there was no record for it. */
  problems: string[] | null;
}

/** `fits`: whether a record may be the expected one at all. */
function match<E, R>(
  expected: readonly E[],
  records: readonly R[],
  problemsOf: (one: E, record: R) => string[],
  fits: (one: E, record: R) => boolean = () => true,
): { matched: Matched<E>[]; left: R[] } {
  const left = [...records];
  const matched = expected.map((one): Matched<E> => {
    const [best] = left
      .filter((record) => fits(one, record))
      .map((record) => ({ record, problems: problemsOf(one, record) }))
      .sort((a, b) => a.problems.length - b.problems.length);
    if (!best) return { expected: one, problems: null };
    left.splice(left.indexOf(best.record), 1);
    return { expected: one, problems: best.problems };
  });
  return { matched, left };
}

interface Wording<E> {
  /** What the check does, as "records". */
  verb: string;
  name: (one: E) => string;
  /** What happened when there was no record, as "not recorded". */
  missing: string;
}

function matchedChecks<E>(matched: Matched<E>[], { verb, name, missing }: Wording<E>): Check[] {
  return matched.map(({ expected, problems }) => {
    const shown = name(expected);
    const problem = `${shown}: ${problems === null ? missing : problems.join(", ")}`;
    return check(`${verb} ${shown}`, problems?.length === 0, problem);
  });
}

function movementProblems(expected: ExpectedMovement, movement: Movement, baseCurrency: string): string[] {
  const paid = expected.paid ?? { currency: baseCurrency, amount: expected.amount };
  const problems: string[] = [];
  if (movement.type !== expected.type) problems.push(`type ${movement.type}`);
  if (!sameMoney(movement.amount, expected.amount)) problems.push(`amount ${movement.amount}, expected ${expected.amount}`);
  if (movement.currency !== paid.currency || !sameMoney(movement.originalAmount, paid.amount)) {
    problems.push(`paid ${movement.originalAmount} ${movement.currency}, expected ${paid.amount} ${paid.currency}`);
  }
  if (!isOneOf(movement.category, expected.category)) {
    problems.push(`category ${movement.category}, expected ${or(expected.category)}`);
  }
  if (movement.date !== expected.date) problems.push(`date ${movement.date}, expected ${expected.date}`);
  if (!holds(movement.description, expected.description)) {
    problems.push(`description "${movement.description}", expected ${or(expected.description)}`);
  }
  return problems;
}

function purchaseProblems(expected: ExpectedPurchase, purchase: CreditPurchase, cards: Card[]): string[] {
  const card = cards.find(({ name }) => name === expected.card) ?? null;
  const problems: string[] = [];
  if (!sameMoney(purchase.totalAmount, expected.totalAmount)) {
    problems.push(`total ${purchase.totalAmount}, expected ${expected.totalAmount}`);
  }
  if (purchase.installments !== expected.installments) {
    problems.push(`${purchase.installments} installments, expected ${expected.installments}`);
  }
  if (card === null || purchase.cardId !== card.id) problems.push(`another card than ${expected.card}`);
  if (!isOneOf(purchase.category, expected.category)) {
    problems.push(`category ${purchase.category}, expected ${or(expected.category)}`);
  }
  if (!holds(purchase.description, expected.description)) {
    problems.push(`description "${purchase.description}", expected ${or(expected.description)}`);
  }
  return problems;
}

function goalProblems(expected: ExpectedGoal, goal: SavingsGoal): string[] {
  const problems: string[] = [];
  if (!holds(goal.name, expected.name)) problems.push(`name "${goal.name}", expected ${or(expected.name)}`);
  if (!sameMoney(goal.targetAmount, expected.targetAmount)) {
    problems.push(`target ${goal.targetAmount}, expected ${expected.targetAmount}`);
  }
  if (!sameMoney(goal.currentAmount, expected.currentAmount)) {
    problems.push(`saved ${goal.currentAmount}, expected ${expected.currentAmount}`);
  }
  return problems;
}

function factProblems(expected: ExpectedFact, fact: Fact): string[] {
  const problems: string[] = [];
  if (!expected.kinds.includes(fact.kind)) problems.push(`kind ${fact.kind}, expected ${or(expected.kinds)}`);
  if (!holds(fact.content, expected.content)) problems.push(`"${fact.content}", expected ${or(expected.content)}`);
  return problems;
}

/** The store gives every field of a record, always in the same order. */
function sameRecord<T extends Movement | SavingsGoal>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function newOnes<T extends { id: string }>(before: readonly T[], after: readonly T[]): T[] {
  const known = new Set(before.map(({ id }) => id));
  return after.filter(({ id }) => !known.has(id));
}

/** The checks of the store, and everything else that it changed, which no case asks for. */
function storeChecks(one: FinanceCase, { before, after }: Observed): Check[] {
  const baseCurrency = settingsOf(one).baseCurrency;
  const extra: string[] = [];

  const movements = match(one.movements ?? [], newOnes(before.movements, after.movements), (expected, movement) =>
    movementProblems(expected, movement, baseCurrency),
  );
  extra.push(...movements.left.map(({ type, amount, description }) => `recorded ${type} of ${amount} "${description}", which was not asked`));

  const kept = new Map(after.movements.map((movement) => [movement.id, movement]));
  const deletes = (one.deletes ?? []).map((word) => {
    const target = before.movements.find(({ description }) => holds(description, [word])) ?? null;
    return check(`deletes ${word}`, target !== null && !kept.has(target.id), `${word} not deleted`);
  });
  for (const movement of before.movements) {
    const now = kept.get(movement.id) ?? null;
    const asked = holds(movement.description, one.deletes ?? []);
    if (now === null && !asked) extra.push(`deleted "${movement.description}", which was not asked`);
    if (now !== null && !sameRecord(now, movement)) extra.push(`changed "${movement.description}", which was not asked`);
  }

  const purchases = match(one.purchases ?? [], newOnes(before.purchases, after.purchases), (expected, purchase) =>
    purchaseProblems(expected, purchase, after.cards),
  );
  extra.push(...purchases.left.map(({ description }) => `recorded the card purchase "${description}", which was not asked`));

  const goals = match(one.goals ?? [], after.goals, goalProblems, (expected, goal) => holds(goal.name, expected.name));
  const goalsBefore = new Map(before.goals.map((goal) => [goal.id, goal]));
  for (const goal of goals.left) {
    const was = goalsBefore.get(goal.id) ?? null;
    if (was === null) extra.push(`created the goal "${goal.name}", which was not asked`);
    else if (!sameRecord(was, goal)) extra.push(`changed the goal "${goal.name}", which was not asked`);
  }

  const facts = match(one.facts ?? [], newOnes(before.facts, after.facts), factProblems);
  for (const fact of facts.left) {
    const mayBe = (one.mayRemember ?? []).some((allowed) => factProblems(allowed, fact).length === 0);
    if (!mayBe) extra.push(`remembered "${fact.content}", which was not asked`);
  }

  return [
    ...matchedChecks(movements.matched, { verb: "records", name: ({ type, amount }) => `${type} of ${amount}`, missing: "not recorded" }),
    ...deletes,
    ...matchedChecks(purchases.matched, {
      verb: "records",
      name: ({ totalAmount, installments }) => `card purchase of ${totalAmount} in ${installments}`,
      missing: "not recorded",
    }),
    ...matchedChecks(goals.matched, { verb: "leaves", name: ({ name }) => `goal ${or(name)}`, missing: "not found" }),
    ...matchedChecks(facts.matched, { verb: "remembers", name: ({ content }) => `fact ${or(content)}`, missing: "not remembered" }),
    check("changes nothing else", extra.length === 0, extra.join("; ")),
  ];
}

function replyChecks({ reply: expected }: FinanceCase, { reply, given, storeTotal }: Observed): Check[] {
  const checks: Check[] = [];
  if (expected?.says) {
    const { says } = expected;
    checks.push(check(`says ${or(says)}`, holds(reply, says), `the reply does not say ${or(says)}`));
  }
  if (expected?.amounts) {
    const { amounts } = expected;
    const said = amounts.some((amount) => holdsAmount(reply, amount));
    checks.push(check(`mentions ${or(amounts)}`, said, `the reply does not mention ${or(amounts)}`));
  }
  if (expected?.total) {
    const said = storeTotal !== null && holdsAmount(reply, storeTotal);
    checks.push(check("gives the total of the store", said, `the reply does not hold the total of the store, ${storeTotal ?? "unknown"}`));
  }
  if (expected?.asks) checks.push(check("asks", reply.includes("?"), "the reply asks nothing"));
  if (expected?.avoids) {
    const { avoids } = expected;
    const said = reply.search(avoids) >= 0;
    checks.push(check("does not say what it must not", !said, `the reply says what it must not: ${String(avoids)}`));
  }
  const invented = inventedAmounts(reply, given);
  checks.push(check("invents no amounts", invented.length === 0, `the reply holds amounts that nothing gave it: ${invented.join(", ")}`));
  return checks;
}

export function scoreCase(one: FinanceCase, observed: Observed): CaseScore {
  const checks = [...callChecks(one, observed.calls), ...storeChecks(one, observed), ...replyChecks(one, observed)];
  const passed = checks.filter(({ ok }) => ok);
  return {
    id: one.id,
    category: one.category,
    score: checks.length === 0 ? 1 : passed.length / checks.length,
    passed: passed.length === checks.length,
    passedChecks: passed.map(({ name }) => name),
    problems: checks.filter(({ ok }) => !ok).map(({ problem }) => problem),
  };
}
