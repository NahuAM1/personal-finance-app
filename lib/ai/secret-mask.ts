import "server-only";
import { z } from "zod";
import type { JsonValue } from "./chat-message";

/** What the app shows instead of a key. */
const MASK = "[redacted]";
/** What a later cleaning takes out of a text, which would leave the key in one piece. */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/u;
const ALL_INVISIBLE = new RegExp(INVISIBLE.source, "gu");
/** What Unicode normalizes to a character that a key may have. */
const TWINS = /[\u212a\u037e\u1fef]/g;
/** How much may wait for the rest of a key. Beyond, it is something else. */
const MAX_WAITING = 4096;

export interface TextMask {
  /** The part of the text that cannot be the start of the secret. */
  push(text: string): string;
  /** What `push` kept, once no more text comes. */
  end(): string;
}

/** A text without what nobody sees, and where each unit of it starts and ends in the original. */
interface Visible {
  text: string;
  starts: number[];
  ends: number[];
}

function withoutTwins(text: string): string {
  return text.replace(TWINS, (char) => char.normalize("NFC"));
}

function visibleOf(text: string): Visible {
  const visible: Visible = { text: "", starts: [], ends: [] };
  let at = 0;
  for (const char of text) {
    const end = at + char.length;
    if (!INVISIBLE.test(char)) {
      const normal = withoutTwins(char);
      visible.text += normal;
      for (let unit = 0; unit < normal.length; unit += 1) {
        visible.starts.push(at);
        visible.ends.push(end);
      }
    }
    at = end;
  }
  return visible;
}

/** The text until the last secret, which is hidden, and what comes after it. */
function hideAll(text: string, secret: string): { hidden: string; rest: string } {
  // Almost always. The positions take many times the memory of the text.
  const isThere = withoutTwins(text.replace(ALL_INVISIBLE, "")).includes(secret);
  if (secret === "" || !isThere) return { hidden: "", rest: text };

  const visible = visibleOf(text);
  let hidden = "";
  let from = 0;
  let found = visible.text.indexOf(secret);
  while (found >= 0) {
    const last = found + secret.length - 1;
    hidden += text.slice(from, visible.starts[found]) + MASK;
    from = visible.ends[last] ?? text.length;
    found = visible.text.indexOf(secret, last + 1);
  }
  return { hidden, rest: text.slice(from) };
}

/** Where the end of the text may be the start of the secret. */
function possibleStart(text: string, secret: string): number {
  const visible = visibleOf(text);
  const longest = Math.min(visible.text.length, secret.length - 1);
  for (let length = longest; length > 0; length -= 1) {
    if (visible.text.endsWith(secret.slice(0, length))) {
      return visible.starts[visible.text.length - length] ?? text.length;
    }
  }
  return text.length;
}

/**
 * Hides a secret in a text, also when it is written with characters that nobody sees.
 * The server of "Other OpenAI-compatible" knows the key and may write it in its
 * answer, which is cleaned and stored.
 */
export function maskText(text: string, secret: string): string {
  const { hidden, rest } = hideAll(text, secret);
  return hidden + rest;
}

/** The same for a text that arrives in pieces. */
export function createTextMask(secret: string): TextMask {
  let kept = "";
  return {
    push(text): string {
      const { hidden, rest } = hideAll(kept + text, secret);
      const start = possibleStart(rest, secret);
      kept = rest.length - start > MAX_WAITING ? "" : rest.slice(start);
      return hidden + rest.slice(0, rest.length - kept.length);
    },
    end(): string {
      const rest = kept;
      kept = "";
      return rest;
    },
  };
}

function maskValue(value: JsonValue, secret: string): JsonValue {
  if (typeof value === "string") return maskText(value, secret);
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => maskValue(item, secret));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [maskText(key, secret), maskValue(item, secret)]),
  );
}

/** The same JSON without the secret. */
export function maskJson(json: string, secret: string): string {
  return JSON.stringify(maskValue(z.json().parse(JSON.parse(json)), secret));
}
