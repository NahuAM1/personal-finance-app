import { randomBytes } from "node:crypto";
import { zodSchema } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { err, ok } from "@/lib/result";
import type { NeedPrediction } from "@/lib/shopping-predictions";
import type { UserRole } from "@/types/database";
import { MOST_REQUEST_BYTES, requestBytesOf } from "../app-ai-use";
import type { JsonObject } from "../chat-message";
import { encryptApiKey } from "../encryption";
import { APP_AI_CONNECTION, stubAppAiUses } from "../testing/app-ai-uses-stub";
import type { AppAiUsesStub } from "../testing/app-ai-uses-stub";
import { DataApiStub, stubServerClient } from "../testing/data-api-stub";
import { callsTool, failsWith, scriptedLlm, writes } from "../testing/scripted-llm";
import type { ScriptedAnswer, ScriptedLlm } from "../testing/scripted-llm";
import { requestOf } from "./feature-ai";
import { featureDepsOf } from "./feature-deps";
import { fallbackNotice, standInNotice } from "./notices";
import {
  MAX_PRODUCTS_FOR_MODEL,
  SHOPPING_TOOL,
  fallbackReasonOf,
  recommendShopping,
  shoppingCallOf,
} from "./shopping-recommendations";
import type { ShoppingInput } from "./shopping-recommendations";

const PERSON = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const USE = "0d1c2b3a-0000-4000-8000-0a6c4a6f0a02";
const API_KEY = ["sk", "their", "own", "key", "0123456789"].join("-");
const NOTE = "Tenés 5 tickets en los últimos 90 días.";

const CREDENTIALS = "GET /rest/v1/user_ai_credentials";
const USAGE = "POST /rest/v1/ai_usage";

function prediction(name: string, changes: Partial<NeedPrediction> = {}): NeedPrediction {
  return {
    product: {
      name,
      display_name: `${name[0]?.toUpperCase() ?? ""}${name.slice(1)} 1kg`,
      category: "Almacén",
      purchases_90d: 3,
      last_purchase: "2026-11-01",
      days_since_last: 36,
      avg_gap_days: 30,
      typical_price_ars: 1500,
      typical_quantity: 2,
      stores: ["Coto"],
      ticket_ids: [`ticket-${name}-1`, `ticket-${name}-2`],
    },
    urgency: "overdue",
    confidence: "high",
    expected_quantity: 2,
    expected_unit_price: 1500,
    estimated_total: 3000,
    days_until_expected: -6,
    rationale_key: "overdue_6d",
    ...changes,
  };
}

const PREDICTIONS = [prediction("yerba"), prediction("arroz", { expected_unit_price: 900, expected_quantity: 1 })];

const WRITTEN = {
  reasons: [
    { id: "p1", reason: "Hace 36 días que no comprás yerba y tu ciclo es de 30." },
    { id: "p1", reason: "Otra vez la yerba." },
    { id: "p99", reason: "No está en la lista." },
    { id: "yerba", reason: "No es un id." },
  ],
  insights: "Comprás almacén cada mes.",
  data_note: "",
};

let api: DataApiStub;

function credential(): JsonObject {
  return {
    provider: "google",
    model: "gemini-4-hydrogen",
    base_url: null,
    key_ciphertext: encryptApiKey(API_KEY, { userId: PERSON, provider: "google" }),
    status: "valid",
    validated_at: "2026-12-01T10:00:00+00:00",
  };
}

function inputOf(predictions = PREDICTIONS): ShoppingInput {
  return {
    useId: USE,
    predictions,
    dataQuality: "ok",
    dataNote: NOTE,
    signal: new AbortController().signal,
  };
}

function recommend(
  role: UserRole,
  scripted: ScriptedLlm,
  app: AppAiUsesStub = stubAppAiUses(),
): ReturnType<typeof recommendShopping> {
  const deps = featureDepsOf(stubServerClient(), { userId: PERSON, role }, scripted.llm, () => app.uses);
  return recommendShopping(deps, inputOf());
}

beforeEach(() => {
  vi.stubEnv("AI_KEY_ENCRYPTION_SECRET", randomBytes(32).toString("base64"));
  api = new DataApiStub();
  api.reply(CREDENTIALS, 200, []);
  api.reply(USAGE, 201);
  api.install();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("shopping recommendations", () => {
  it("are every product that the app chose, with its numbers, and the reasons that the model wrote", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    const recommended = await recommend("free", scriptedLlm(callsTool(SHOPPING_TOOL.name, WRITTEN)));

    expect(recommended).toEqual(
      ok({
        recommendations: [
          {
            product_name: "Yerba 1kg",
            suggested_quantity: 2,
            estimated_price: 1500,
            frequency: "Mensual",
            reason: "Hace 36 días que no comprás yerba y tu ciclo es de 30.",
            evidence_ticket_ids: ["ticket-yerba-1", "ticket-yerba-2"],
            confidence: "high",
            urgency: "overdue",
            days_until_expected: -6,
            category: "Almacén",
          },
          expect.objectContaining({
            product_name: "Arroz 1kg",
            suggested_quantity: 1,
            estimated_price: 900,
            // The model wrote none for it.
            reason: fallbackReasonOf(PREDICTIONS[1] ?? prediction("x")),
          }),
        ],
        insights: "Comprás almacén cada mes.",
        // The model wrote none.
        data_note: NOTE,
        total_estimated: 2 * 1500 + 900,
      }),
    );
  });

  it("cannot have the model change a number: it only writes text", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    const withNumbers = {
      ...WRITTEN,
      reasons: [{ id: "p1", reason: "x", estimated_price: 1, suggested_quantity: 99 }],
    };
    const recommended = await recommend("free", scriptedLlm(callsTool(SHOPPING_TOOL.name, withNumbers)));
    if (!recommended.ok) throw new Error(recommended.error.code);
    expect(recommended.value.recommendations.map((one) => [one.estimated_price, one.suggested_quantity])).toEqual([
      [1500, 2],
      [900, 1],
    ]);
    expect(recommended.value.total_estimated).toBe(3900);
  });

  it.each<[string, ScriptedAnswer]>([
    ["writes no tool call", writes("{}")],
    ["is out of time", failsWith("aborted")],
    ["is unavailable", failsWith("unavailable")],
  ])("are the app's own when the model %s", async (_, answer) => {
    api.reply(CREDENTIALS, 200, [credential()]);
    api.reply("PATCH /rest/v1/user_ai_credentials", 204);
    const recommended = await recommend("free", scriptedLlm(answer));

    expect(recommended).toEqual(
      ok({
        recommendations: PREDICTIONS.map((one) => expect.objectContaining({ reason: fallbackReasonOf(one) })),
        insights: "",
        data_note: NOTE,
        total_estimated: 3900,
      }),
    );
  });

  it("are the app's own, with a notice of why, when the provider refuses their key", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    api.reply("PATCH /rest/v1/user_ai_credentials", 204);
    const recommended = await recommend("free", scriptedLlm(failsWith("rejected_key")));

    expect(recommended).toEqual(
      ok({
        recommendations: PREDICTIONS.map((one) => expect.objectContaining({ reason: fallbackReasonOf(one) })),
        insights: "",
        data_note: NOTE,
        total_estimated: 3900,
        notice: fallbackNotice({ code: "rejected_key", called: true }),
      }),
    );
  });

  it("tells a premium plan whose key cannot be read that the app's AI wrote them", async () => {
    api.reply(CREDENTIALS, 200, [{ ...credential(), key_ciphertext: "not a ciphertext" }]);
    const recommended = await recommend("premium", scriptedLlm(callsTool(SHOPPING_TOOL.name, WRITTEN)));

    expect(recommended.ok && recommended.value.notice).toBe(standInNotice({ code: "unreadable_key" }));
  });

  it("has no notice when their own AI wrote them", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    const recommended = await recommend("premium", scriptedLlm(callsTool(SHOPPING_TOOL.name, WRITTEN)));

    expect(recommended.ok && "notice" in recommended.value).toBe(false);
  });

  it("refuses a free plan without a key, and calls nothing", async () => {
    const scripted = scriptedLlm();
    expect(await recommend("free", scripted)).toEqual(err({ code: "no_key", called: false }));
    expect(scripted.asked).toEqual([]);
  });

  it("refuses a premium plan over its daily cap", async () => {
    expect(await recommend("premium", scriptedLlm(), stubAppAiUses("daily_limit"))).toEqual(
      err({ code: "daily_limit", called: false }),
    );
  });

  it("is the app's for a premium plan without a key, claimed and recorded as shopping recommendations", async () => {
    const app = stubAppAiUses();
    expect((await recommend("premium", scriptedLlm(callsTool(SHOPPING_TOOL.name, WRITTEN)), app)).ok).toBe(true);
    expect(app.journal).toEqual([`claim ${PERSON} ${USE} shopping_recommendations`, "call", "settle"]);
    expect(api.bodiesOf(USAGE)).toEqual([
      expect.objectContaining({ purpose: "shopping_recommendations", paid_by: "app", outcome: "ok" }),
    ]);
  });

  it("gives the providers a JSON schema of its tool", async () => {
    expect(await zodSchema(SHOPPING_TOOL.schema).jsonSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["reasons", "insights", "data_note"],
    });
  });

  it("sends the model the first products only, and fits in what the app's AI reserves for it", () => {
    const longName = "producto de almacén con ñandú ".repeat(10);
    const many = Array.from({ length: MAX_PRODUCTS_FOR_MODEL + 20 }, (_, n) => prediction(`${longName}${n}`));
    const request = requestOf(shoppingCallOf(inputOf(many)));
    const sent = JSON.stringify(request.messages);

    expect(sent).toContain(`"p${MAX_PRODUCTS_FOR_MODEL}\\`);
    expect(sent).not.toContain(`"p${MAX_PRODUCTS_FOR_MODEL + 1}\\`);
    // Nor what the model does not need: the tickets and the prices.
    expect(sent).not.toContain("ticket-");
    expect(sent).not.toContain("1500");
    expect(requestBytesOf(APP_AI_CONNECTION, request) ?? Infinity).toBeLessThan(
      MOST_REQUEST_BYTES.shopping_recommendations,
    );
  });
});
