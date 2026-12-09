import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Database } from "@/types/database";
import { CACHE_WRITE_SURCHARGE, MAX_OUTPUT_TOKENS } from "./ai-sdk-chat";
import { readAppAi } from "./app-ai";
import type { AppAi } from "./app-ai";
import type {
  ChatRequest,
  ChatStep,
  ChatStepFailure,
  LlmConnection,
  LlmPort,
  LlmUsage,
} from "./llm-port";
import { photosOf } from "./chat-message";
import { PHOTO_TOKENS, findModel } from "./model-registry";

// Ported from AUREN's src/modules/ai/auren-use.ts. A use of the app's AI: claimed before
// its first call to a model, and settled after the last one. The database decides who
// may, and counts.

type Server = SupabaseClient<Database>;

/**
 * AUREN also has summaries, reviews and focus. This app has the chat and three features
 * that each make one call: the receipt scan, the dictation of a movement and the shopping
 * recommendations.
 */
export type AppAiUseKind = "chat" | "receipt_scan" | "dictation" | "shopping_recommendations";

/** How many times each use calls the model, at most. */
export const MOST_CALLS: Readonly<Record<AppAiUseKind, number>> = {
  chat: 8,
  receipt_scan: 1,
  dictation: 1,
  shopping_recommendations: 1,
};

/**
 * No request is longer, photos included. A token is at least a byte, so with what the
 * providers add none has 100,000: beyond them some models are more expensive than the
 * registry says. A photo takes the place of as many bytes as tokens it may cost, so that a
 * turn with photos costs no more than one without them, and what is reserved is the same.
 */
export const MAX_APP_AI_REQUEST_BYTES = 92_000;
/**
 * The longest request of each use, in bytes, photos included as below. What a use reserves
 * comes from it: a feature does not reserve a turn of the chat. Each feature writes requests
 * shorter than its own (lib/ai/features); a longer one is not sent.
 */
export const MOST_REQUEST_BYTES: Readonly<Record<AppAiUseKind, number>> = {
  chat: MAX_APP_AI_REQUEST_BYTES,
  // Its instructions, its tool and one photo.
  receipt_scan: 16_000,
  // Its instructions, its tool and what the person said, escaped twice at worst.
  dictation: 24_000,
  // Its instructions, its tool and the products that the app chose.
  shopping_recommendations: 32_000,
};
/** Room for what the providers add to a request with tools. */
const ADDED_TOKENS = 8_000;
/** How long a request to the database may take. */
const STORAGE_BUDGET_MS = 8_000;

export interface AppAiUseRequest {
  userId: string;
  /**
   * In the chat, the one of a message with its text: the same when it is sent again. Of
   * another feature, one for each request.
   */
  useId: string;
  kind: AppAiUseKind;
}

export interface AppAiRefusal {
  code:
    /** The plan does not include it, or the account is disabled or gone. */
    | "not_allowed"
    /** Of the messages of the person. */
    | "daily_limit"
    /** Of what the app pays for everybody. */
    | "month_limit"
    /** Nobody knows whether it may be used, so it is not. */
    | "unavailable";
}

type PricedModel = Pick<LlmConnection, "provider" | "model">;

/** What was granted. Whoever has it settles it, however it ends. */
export interface AppAiUse {
  connection: LlmConnection & { paidBy: "app" };
  /** Through it, what the calls cost is counted, and is never more than what was reserved. */
  through(llm: Pick<LlmPort, "streamChat">): Pick<LlmPort, "streamChat">;
  /**
   * After the last call. It never fails: what is not settled, because this server died or
   * the database does not answer, stays counted as what was reserved.
   *
   * Whether it was settled at 0: nothing could be charged, and the month counts nothing.
   */
  settle(): Promise<boolean>;
}

/** The app's AI, for who has it. */
export interface AppAiUses {
  /** What answers, which says whether it may be shown a photo. */
  readonly model: PricedModel;
  claim(use: AppAiUseRequest): Promise<Result<AppAiUse, AppAiRefusal>>;
}

/**
 * What the app counts that a call cost, in whole millionths of a dollar. All of the input
 * as if it were written in the cache, where that costs more: never less than the bill.
 */
function costMicros(
  { provider, model }: PricedModel,
  { inputTokens, outputTokens }: Pick<LlmUsage, "inputTokens" | "outputTokens">,
): number {
  const prices = findModel(provider, model);
  // `readAppAi` takes only models with a price.
  if (!prices) throw new Error("The price of the model of the app is not known");
  const inputPrice = prices.inputPrice * (1 + (CACHE_WRITE_SURCHARGE[provider] ?? 0));
  return Math.ceil(inputTokens * inputPrice + outputTokens * prices.outputPrice);
}

/** What a call with so many bytes costs at most, whatever becomes of it. */
function mostMicros(model: PricedModel, bytes: number): number {
  return costMicros(model, { inputTokens: bytes + ADDED_TOKENS, outputTokens: MAX_OUTPUT_TOKENS });
}

/**
 * What a use costs at most, in millionths of a dollar: every call at its longest.
 *
 * With Gemini 3.5 Flash-Lite (0.3 and 2.5 per token) a call of the chat is at most
 * 100,000 * 0.3 + 8,192 * 2.5 = 50,480. A turn of the chat makes 8: 403,840, which is
 * forty cents of a dollar. A usual one costs about a hundredth of that: the rest is given
 * back when it is settled. A dictation makes one of at most 32,000 tokens of input:
 * 32,000 * 0.3 + 8,192 * 2.5 = 30,080.
 */
export function reservationMicros(model: PricedModel, kind: AppAiUseKind): number {
  return MOST_CALLS[kind] * mostMicros(model, MOST_REQUEST_BYTES[kind]);
}

/** What the photos of a request take, in the place of bytes. Null: nobody knows it. */
function sizeOfPhotos({ provider }: PricedModel, { messages }: ChatRequest): number | null {
  const photos = photosOf(messages);
  if (photos === 0) return 0;
  const tokens = PHOTO_TOKENS[provider]?.most ?? null;
  return tokens === null ? null : photos * tokens;
}

const encoder = new TextEncoder();

/** The photos are not there: `PhotoPart` writes only what it is. */
export function textBytesOf({ system, tools, messages }: ChatRequest): number {
  const described = tools.map(({ name, description, inputSchema }) => ({
    name,
    description,
    schema: z.toJSONSchema(inputSchema, { io: "input" }),
  }));
  return encoder.encode(system + JSON.stringify(described) + JSON.stringify(messages)).length;
}

/**
 * How long a request is for the app's AI, in bytes: its photos take the place of as many
 * bytes as tokens they may cost. Null: what its photos cost is not known.
 */
export function requestBytesOf(model: PricedModel, request: ChatRequest): number | null {
  const photos = sizeOfPhotos(model, request);
  return photos === null ? null : textBytesOf(request) + photos;
}

type Answer = Result<ChatStep, ChatStepFailure>;

/** Keeps the calls of a use within what was reserved, and counts what they cost. */
class Meter {
  private readonly kind: AppAiUseKind;
  private readonly model: PricedModel;
  /** Of each call what it cost or, when nobody knows it, the most that it can. */
  private spent = 0;
  private isOver = false;

  constructor(kind: AppAiUseKind, model: PricedModel) {
    this.kind = kind;
    this.model = model;
  }

  /** What the use cost, which is not more. No other call is made. */
  end(): number {
    this.isOver = true;
    return Math.ceil(this.spent);
  }

  async call(
    llm: Pick<LlmPort, "streamChat">,
    ...[connection, request, signal, onText]: Parameters<LlmPort["streamChat"]>
  ): Promise<Answer> {
    if (signal.aborted) return err({ code: "aborted", parts: [], usage: null });
    const bytes = requestBytesOf(this.model, request);
    const most = mostMicros(this.model, bytes ?? textBytesOf(request));
    const tooLong = bytes === null || bytes > MOST_REQUEST_BYTES[this.kind];
    const tooMuch = this.spent + most > reservationMicros(this.model, this.kind);
    if (this.isOver || tooLong || tooMuch) {
      console.error("AI of the app: a call was not made", { kind: this.kind, tooLong, tooMuch });
      return err({ code: "unavailable", parts: [], usage: null });
    }

    // Until it is known: it may be cut, or never end.
    this.spent += most;
    const answer = await llm.streamChat(connection, request, signal, onText);
    this.spent += (costOf(this.model, answer) ?? most) - most;
    if (!answer.ok && answer.error.code !== "aborted") {
      console.error("AI of the app: a call failed", { kind: this.kind, code: answer.error.code });
    }
    return answer;
  }
}

/** Null: nobody knows it, as of an answer that was cut, whatever was said of it until then. */
function costOf(model: PricedModel, answer: Answer): number | null {
  if (answer.ok) return answer.value.usage && costMicros(model, answer.value.usage);
  const { usage, ended, refused } = answer.error;
  if (usage) return ended ? costMicros(model, usage) : null;
  return refused ? 0 : null;
}

const claimSchema = z.union([
  z.object({ answer: z.literal("granted"), token: z.uuid() }),
  z.object({ answer: z.enum(["not_allowed", "daily_limit", "month_limit"]), token: z.null() }),
]);

/** Only what identifies the failure: the details of an error can hold the whole row. */
function notDone(operation: string, kind: AppAiUseKind, code: string | null): void {
  console.error("AI of the app: the database did not do it", { operation, kind, code });
}

function budget(): AbortSignal {
  return AbortSignal.timeout(STORAGE_BUDGET_MS);
}

/** Whether the database says that it did it. */
async function settle(
  server: Server,
  token: string,
  kind: AppAiUseKind,
  cost: number,
): Promise<boolean> {
  const { data, error } = await server
    .rpc("settle_app_ai", { claim: token, cost_micros: cost })
    .abortSignal(budget());
  const isSettled = data === true;
  if (!isSettled) notDone("settle a use", kind, error?.code ?? null);
  return isSettled;
}

export function createAppAiUses(server: Server, app: AppAi): AppAiUses {
  const { provider, model } = app.connection;
  return {
    model: { provider, model },

    async claim({ userId, useId, kind }): ReturnType<AppAiUses["claim"]> {
      const { data, error } = await server
        .rpc("claim_app_ai", {
          person: userId,
          use_id: useId,
          use_kind: kind,
          // Also for an admin, who has no limit: that is the database's to know.
          messages_per_day: app.dailyMessages,
          month_limit_micros: app.monthlyLimitMicros,
          reserve_micros: reservationMicros(app.connection, kind),
        })
        .abortSignal(budget())
        .maybeSingle();
      const claim = claimSchema.safeParse(data);
      if (!claim.success) {
        notDone("claim a use", kind, error?.code ?? null);
        return err({ code: "unavailable" });
      }
      const { answer, token } = claim.data;
      if (answer === "month_limit") console.error("AI of the app: the month is over", { kind });
      if (answer !== "granted") return err({ code: answer });

      const meter = new Meter(kind, app.connection);
      const settleOnce = async (): Promise<boolean> => {
        const cost = meter.end();
        const isSettled = await settle(server, token, kind, cost);
        return isSettled && cost === 0;
      };
      let settling: Promise<boolean> | null = null;
      return ok({
        connection: { ...app.connection, paidBy: "app" },
        through: (llm) => ({ streamChat: (...asked) => meter.call(llm, ...asked) }),
        settle(): Promise<boolean> {
          settling ??= settleOnce();
          return settling;
        },
      });
    },
  };
}

/** Null: this deployment has none. */
export function appAiUsesOf(server: Server): AppAiUses | null {
  const app = readAppAi();
  return app && createAppAiUses(server, app);
}
