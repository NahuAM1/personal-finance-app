import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { UserRole } from "@/types/database";
import type { JsonObject } from "../chat-message";
import { encryptApiKey } from "../encryption";
import { APP_AI_CONNECTION, stubAppAiUses } from "../testing/app-ai-uses-stub";
import type { AppAiUsesStub } from "../testing/app-ai-uses-stub";
import { DataApiStub, stubServerClient } from "../testing/data-api-stub";
import { callsTool, failsWith, scriptedLlm, writes } from "../testing/scripted-llm";
import type { ScriptedLlm } from "../testing/scripted-llm";
import { runFeature } from "./feature-ai";
import type { FeatureCall, FeatureDeps } from "./feature-ai";
import { featureDepsOf } from "./feature-deps";

// The choice that every feature makes, as the agent will: the person's own key that works
// first, for every plan; else the app's AI for a premium plan, within its caps; else a refusal.

const PERSON = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const USE = "0d1c2b3a-0000-4000-8000-0a6c4a6f0a02";
const API_KEY = ["sk", "ant", "their", "own", "key", "0123456789"].join("-");
const VALIDATED_AT = "2026-12-01T10:00:00+00:00";

const CREDENTIALS = "GET /rest/v1/user_ai_credentials";
const MARK_KEY = "PATCH /rest/v1/user_ai_credentials";
const USAGE = "POST /rest/v1/ai_usage";

const OWN_CONNECTION = {
  provider: "anthropic",
  model: "claude-haiku-5-5",
  apiKey: API_KEY,
  baseUrl: null,
} as const;

const TOOL = {
  name: "record_amount",
  description: "Records the amount that the person said.",
  schema: z.strictObject({ amount: z.number().min(0) }),
};

function credential(changes: JsonObject = {}): JsonObject {
  return {
    provider: "anthropic",
    model: "claude-haiku-5-5",
    base_url: null,
    key_ciphertext: encryptApiKey(API_KEY, { userId: PERSON, provider: "anthropic" }),
    status: "valid",
    validated_at: VALIDATED_AT,
    ...changes,
  };
}

function callOf(signal = new AbortController().signal): FeatureCall<{ amount: number }> {
  return {
    kind: "dictation",
    useId: USE,
    photos: false,
    system: "Record the amount.",
    messages: [{ role: "user", content: [{ type: "text", text: "cinco mil" }] }],
    tool: TOOL,
    signal,
  };
}

let api: DataApiStub;
let printed: string[];

function depsOf(role: UserRole, scripted: ScriptedLlm, app: AppAiUsesStub = stubAppAiUses()): FeatureDeps {
  return featureDepsOf(stubServerClient(), { userId: PERSON, role }, scripted.llm, () => app.uses);
}

beforeEach(() => {
  vi.stubEnv("AI_KEY_ENCRYPTION_SECRET", randomBytes(32).toString("base64"));
  api = new DataApiStub();
  api.reply(CREDENTIALS, 200, []);
  api.reply(MARK_KEY, 204);
  api.reply(USAGE, 201);
  api.install();
  printed = [];
  for (const method of ["log", "warn", "error", "info"] as const) {
    vi.spyOn(console, method).mockImplementation((...values) => {
      printed.push(JSON.stringify(values));
    });
  }
});

afterEach(() => {
  // Neither a key nor what the person said goes to a log or to the database.
  for (const text of [...printed, JSON.stringify(api.bodiesOf(USAGE))]) {
    expect(text).not.toContain(API_KEY);
    expect(text).not.toContain(APP_AI_CONNECTION.apiKey);
    expect(text).not.toContain("cinco mil");
  }
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the AI of a feature", () => {
  it.each(["free", "premium", "admin"] as const)(
    "is the valid key of a %s plan, and nothing of the app's is claimed",
    async (role) => {
      api.reply(CREDENTIALS, 200, [credential()]);
      const scripted = scriptedLlm(callsTool(TOOL.name, { amount: 5000 }));
      const app = stubAppAiUses();

      expect(await runFeature(depsOf(role, scripted, app), callOf())).toEqual(
        ok({ value: { amount: 5000 }, ownKeyFailure: null }),
      );
      expect(scripted.asked.map(({ connection }) => connection)).toEqual([OWN_CONNECTION]);
      expect(app.journal).toEqual([]);
    },
  );

  it("refuses a free plan without a key, and calls no model", async () => {
    const scripted = scriptedLlm();
    const app = stubAppAiUses();

    expect(await runFeature(depsOf("free", scripted, app), callOf())).toEqual(
      err({ code: "no_key", called: false }),
    );
    expect([scripted.asked, app.journal, api.to(USAGE)]).toEqual([[], [], []]);
  });

  it.each(["premium", "admin"] as const)(
    "is the app's for a %s plan without a key, claimed with the kind of the feature",
    async (role) => {
      const scripted = scriptedLlm(callsTool(TOOL.name, { amount: 5000 }));
      const app = stubAppAiUses();

      expect(await runFeature(depsOf(role, scripted, app), callOf())).toEqual(
        ok({ value: { amount: 5000 }, ownKeyFailure: null }),
      );
      expect(app.journal).toEqual([`claim ${PERSON} ${USE} dictation`, "call", "settle"]);
      expect(scripted.asked.map(({ connection }) => connection)).toEqual([APP_AI_CONNECTION]);
    },
  );

  it.each(["rejected_key", "unreadable_key"] as const)(
    "is the app's for a premium plan whose key failed (%s), and says so",
    async (code) => {
      api.reply(CREDENTIALS, 200, [
        credential(
          code === "rejected_key"
            ? { status: "invalid" }
            : { key_ciphertext: encryptApiKey(API_KEY, { userId: USE, provider: "anthropic" }) },
        ),
      ]);
      const scripted = scriptedLlm(callsTool(TOOL.name, { amount: 5000 }));
      const app = stubAppAiUses();

      expect(await runFeature(depsOf("premium", scripted, app), callOf())).toEqual(
        ok({ value: { amount: 5000 }, ownKeyFailure: { code } }),
      );
      expect(app.journal).toEqual([`claim ${PERSON} ${USE} dictation`, "call", "settle"]);
    },
  );

  it.each(["rejected_key", "unreadable_key"] as const)(
    "refuses a free plan whose key failed (%s)",
    async (code) => {
      api.reply(CREDENTIALS, 200, [
        credential(
          code === "rejected_key"
            ? { status: "invalid" }
            : { key_ciphertext: encryptApiKey(API_KEY, { userId: USE, provider: "anthropic" }) },
        ),
      ]);
      const scripted = scriptedLlm();
      expect(await runFeature(depsOf("free", scripted), callOf())).toEqual(err({ code, called: false }));
      expect(scripted.asked).toEqual([]);
    },
  );

  it.each(["daily_limit", "month_limit", "not_allowed", "unavailable"] as const)(
    "is refused when the app's is refused (%s), and calls no model",
    async (code) => {
      const scripted = scriptedLlm();
      const app = stubAppAiUses(code);
      expect(await runFeature(depsOf("premium", scripted, app), callOf())).toEqual(
        err({ code, called: false }),
      );
      expect(scripted.asked).toEqual([]);
      expect(api.to(USAGE)).toEqual([]);
    },
  );

  it("never stands in when nobody knows whether the person has a key", async () => {
    api.reply(CREDENTIALS, 500, { code: "57014", message: "canceled", details: null, hint: null });
    const scripted = scriptedLlm();
    const app = stubAppAiUses();
    expect(await runFeature(depsOf("premium", scripted, app), callOf())).toEqual(
      err({ code: "unavailable", called: false }),
    );
    expect(app.journal).toEqual([]);
  });
});

describe("what a feature reads of the answer", () => {
  it.each([
    ["only writes", writes("5000")],
    ["calls another tool", callsTool("something_else", { amount: 5000 })],
    ["calls it with what it does not take", callsTool(TOOL.name, { amount: "cinco" })],
    ["calls it with more than it takes", callsTool(TOOL.name, { amount: 5000, note: "x" })],
    ["calls it with less than nothing", callsTool(TOOL.name, { amount: -1 })],
  ])("is a typed error when the model %s, and never a throw", async (_, answer) => {
    api.reply(CREDENTIALS, 200, [credential()]);
    const scripted = scriptedLlm(answer);

    expect(await runFeature(depsOf("premium", scripted), callOf())).toEqual(
      err({ code: "invalid_output", called: true }),
    );
    expect(api.bodiesOf(USAGE)).toEqual([expect.objectContaining({ outcome: "invalid_output" })]);
  });

  it("is a typed error when the answer was cut", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    const cut = callsTool(TOOL.name, { amount: 5000 });
    if (!cut.ok) throw new Error("It is an answer");
    const scripted = scriptedLlm(ok({ ...cut.value, finish: "length" }));
    expect(await runFeature(depsOf("free", scripted), callOf())).toEqual(
      err({ code: "invalid_output", called: true }),
    );
  });

  it("gives the tool its schema, and nothing else", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    const scripted = scriptedLlm(callsTool(TOOL.name, { amount: 1 }));
    await runFeature(depsOf("free", scripted), callOf());
    const [asked] = scripted.asked;
    expect(asked?.request.tools).toEqual([
      { name: TOOL.name, description: TOOL.description, inputSchema: TOOL.schema },
    ]);
    expect(asked?.request.system).toBe("Record the amount.");
  });

  it("makes the model call its tool", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    const scripted = scriptedLlm(callsTool(TOOL.name, { amount: 1 }));
    await runFeature(depsOf("free", scripted), callOf());

    expect(scripted.asked[0]?.request.toolChoice).toEqual({ type: "tool", toolName: TOOL.name });
  });
});

describe("a call that fails", () => {
  it("marks the key that its provider rejects, and tells the person", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    const scripted = scriptedLlm(failsWith("rejected_key", { refused: true }));

    expect(await runFeature(depsOf("premium", scripted), callOf())).toEqual(
      err({ code: "rejected_key", called: true }),
    );
    expect(api.to(MARK_KEY)).toEqual([
      expect.objectContaining({ body: { status: "invalid" }, path: expect.stringContaining(VALIDATED_AT) }),
    ]);
  });

  it.each(["no_credit", "model_unavailable", "invalid_base_url"] as const)(
    "tells the person what their provider said: %s",
    async (code) => {
      api.reply(CREDENTIALS, 200, [credential()]);
      const scripted = scriptedLlm(failsWith(code));
      expect(await runFeature(depsOf("free", scripted), callOf())).toEqual(err({ code, called: true }));
      expect(api.to(MARK_KEY)).toEqual([]);
    },
  );

  it.each(["rejected_key", "no_credit", "model_unavailable", "unavailable"] as const)(
    "of the app's AI is only unavailable to the person (%s), and marks nothing",
    async (code) => {
      const scripted = scriptedLlm(failsWith(code));
      const app = stubAppAiUses();
      expect(await runFeature(depsOf("premium", scripted, app), callOf())).toEqual(
        err({ code: "unavailable", called: true }),
      );
      expect(api.to(MARK_KEY)).toEqual([]);
      expect(app.journal).toEqual([`claim ${PERSON} ${USE} dictation`, "call", "settle"]);
    },
  );

  it("is out of time when it was stopped", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    const scripted = scriptedLlm(failsWith("aborted"));
    expect(await runFeature(depsOf("free", scripted), callOf())).toEqual(
      err({ code: "timed_out", called: true }),
    );
  });
});

describe("what is recorded of each call", () => {
  it("is a row of ai_usage with the feature as its purpose, paid by the person", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    await runFeature(depsOf("premium", scriptedLlm(callsTool(TOOL.name, { amount: 1 }))), callOf());

    expect(api.bodiesOf(USAGE)).toEqual([
      {
        user_id: PERSON,
        provider: "anthropic",
        model: "claude-haiku-5-5",
        purpose: "dictation",
        input_tokens: 1_000,
        output_tokens: 50,
        cached_input_tokens: 0,
        // 1,000 * 0.1 + 50 * 0.5.
        estimated_cost_micros: 125,
        outcome: "ok",
        paid_by: "person",
      },
    ]);
  });

  it("is a row paid by the app, when it was the app's", async () => {
    await runFeature(depsOf("premium", scriptedLlm(callsTool(TOOL.name, { amount: 1 }))), callOf());
    expect(api.bodiesOf(USAGE)).toEqual([
      expect.objectContaining({
        provider: "google",
        model: "gemini-3.5-flash-lite",
        purpose: "dictation",
        // 1,000 * 0.3 + 50 * 2.5.
        estimated_cost_micros: 425,
        outcome: "ok",
        paid_by: "app",
      }),
    ]);
  });

  it("is a row with its outcome when the call failed, estimated from what was sent", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    await runFeature(depsOf("free", scriptedLlm(failsWith("aborted"))), callOf());
    const [row] = api.bodiesOf(USAGE);
    expect(row).toEqual(expect.objectContaining({ outcome: "aborted", paid_by: "person" }));
    expect(row).toEqual(expect.objectContaining({ input_tokens: expect.any(Number) }));
    expect(JSON.stringify(row)).not.toContain('"input_tokens":0');
  });

  it("does not stop the feature when it cannot be recorded", async () => {
    api.reply(CREDENTIALS, 200, [credential()]);
    api.reply(USAGE, 500, { code: "XX000", message: "it broke", details: null, hint: null });
    expect(
      await runFeature(depsOf("free", scriptedLlm(callsTool(TOOL.name, { amount: 1 }))), callOf()),
    ).toEqual(ok({ value: { amount: 1 }, ownKeyFailure: null }));
    expect(printed.join("\n")).toContain("the usage was not recorded");
  });
});
