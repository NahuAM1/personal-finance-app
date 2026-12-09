import type { JsonObject } from "@/lib/ai/chat-message";
import { fitParts, textOf } from "./message-parts";
import type { MessagePart } from "./message-parts";
import { fitResults } from "./token-budget";
import { WRITING_TOOLS } from "./tool-set";

// Ported from AUREN's src/modules/conversation/chat-turn-parts.ts.

type ToolPart = Extract<MessagePart, { toolCallId: string }>;
type ToolResult = Extract<MessagePart, { type: "tool-result" }>;

/** Of the results of the tools, when there is no room for them and the words. */
const RESULTS_TOKENS = 8_000;
/** Words that are kept with them: as many as there is room for. */
const LENGTHS = [20_000, 10_000, 5_000, 0];

export function wrote(toolName: string, output: JsonObject): boolean {
  return WRITING_TOOLS.has(toolName) && output.ok === true;
}

export function isToolPart(part: MessagePart): part is ToolPart {
  return part.type === "tool-call" || part.type === "tool-result";
}

/** What the tools wrote, as short as it takes to know it. */
function writtenBy(parts: readonly MessagePart[]): MessagePart[] {
  const results = parts.flatMap((part): ToolResult[] =>
    part.type === "tool-result" && wrote(part.toolName, part.output.value) ? [part] : [],
  );
  const short = fitResults(results, RESULTS_TOKENS) ?? results;
  return short.flatMap((result): MessagePart[] => {
    const { toolCallId, toolName } = result;
    return [{ type: "tool-call", toolCallId, toolName, input: {} }, result];
  });
}

/**
 * What the database takes of an answer, as `fitParts`, but what its tools wrote stays when
 * it is too long: without it, another run of its message would write it again.
 */
export function fitAnswer(
  parts: MessagePart[],
  hide?: Parameters<typeof fitParts>[1],
): MessagePart[] {
  const fitted = fitParts(parts, hide);
  const written = fitted.some(isToolPart) ? [] : writtenBy(parts);
  if (written.length === 0) return fitted;

  const words = textOf(fitted);
  for (const length of LENGTHS) {
    const text = words.slice(0, length);
    const said: MessagePart[] = text === "" ? [] : [{ type: "text", text }];
    const shorter = fitParts([...written, ...said], hide);
    if (shorter.some(isToolPart)) return shorter;
  }
  return fitted;
}
