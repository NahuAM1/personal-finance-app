import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { err, ok } from "@/lib/result";
import type { LlmConnection, LlmFailureCode, LlmPort } from "./llm-port";
import { AI_PROVIDERS, listModels } from "./model-registry";
import { VALIDATION_BUDGET_MS, validateKey } from "./validate-key";
import type { RecordKeyCheck } from "./validate-key";

const CONNECTION: LlmConnection = {
  provider: "anthropic",
  model: "claude-haiku-5-5",
  apiKey: "sk-test-0123456789",
  baseUrl: null,
};

const COMPATIBLE: LlmConnection = {
  ...CONNECTION,
  provider: "openai_compatible",
  model: "acme/llm",
  baseUrl: "https://api.example.com/v1",
};

const probeToolCall = vi.fn<LlmPort["probeToolCall"]>();
const port: Pick<LlmPort, "probeToolCall"> = { probeToolCall };
const record = vi.fn<RecordKeyCheck>();

const USAGE = { inputTokens: 90, outputTokens: 12, cachedInputTokens: 0 };
const NO_USAGE = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };

beforeEach(() => {
  vi.useFakeTimers();
  probeToolCall.mockReset().mockResolvedValue(ok("tool_called"));
  record.mockReset().mockResolvedValue();
});
afterEach(() => vi.useRealTimers());

describe("validateKey", () => {
  it.each(AI_PROVIDERS.flatMap((provider) => listModels(provider)))(
    "accepts a key that calls the tool with $id",
    async ({ provider, id }) => {
      const connection: LlmConnection = { ...CONNECTION, provider, model: id };

      expect(await validateKey(connection, record, port)).toEqual(ok("valid"));
      expect(probeToolCall).toHaveBeenCalledExactlyOnceWith(
        connection,
        expect.any(AbortSignal),
        expect.any(Function),
      );
    },
  );

  it("accepts any model of another compatible provider", async () => {
    expect(await validateKey(COMPATIBLE, record, port)).toEqual(ok("valid"));
    expect(probeToolCall).toHaveBeenCalledTimes(1);
  });

  it.each<LlmFailureCode>([
    "rejected_key",
    "no_credit",
    "model_unavailable",
    "no_tool_support",
    "unavailable",
    "invalid_base_url",
  ])("answers %s when the port does", async (code) => {
    probeToolCall.mockResolvedValue(err({ code }));

    expect(await validateKey(CONNECTION, record, port)).toEqual(err({ code }));
    expect(probeToolCall).toHaveBeenCalledTimes(1);
  });

  it.each<[LlmFailureCode, string, LlmConnection]>([
    ["rejected_key", "an empty key", { ...CONNECTION, apiKey: "" }],
    // Its last four characters, which the app shows, would be most of it.
    ["rejected_key", "a key that is too short", { ...CONNECTION, apiKey: "sk-test" }],
    ["rejected_key", "a key with a space", { ...CONNECTION, apiKey: "sk test 0123" }],
    ["rejected_key", "a key with a line break", { ...CONNECTION, apiKey: "sk-test\nx-other: 1" }],
    ["rejected_key", "a key with letters that no header takes", { ...CONNECTION, apiKey: "sk-ñandú-0123" }],
    ["rejected_key", "a key that is too long", { ...CONNECTION, apiKey: "k".repeat(513) }],
    ["model_unavailable", "a model that is not in the registry", { ...CONNECTION, model: "claude-2" }],
    ["model_unavailable", "a model of another provider", { ...CONNECTION, model: "gpt-6-luna" }],
    ["model_unavailable", "a path instead of a model", { ...CONNECTION, provider: "google", model: "../x" }],
    ["model_unavailable", "no model", { ...COMPATIBLE, model: " " }],
    ["model_unavailable", "a model that is too long", { ...COMPATIBLE, model: "m".repeat(201) }],
    ["invalid_base_url", "a missing base URL", { ...COMPATIBLE, baseUrl: null }],
    ["invalid_base_url", "a base URL where it has no use", { ...CONNECTION, baseUrl: "https://api.example.com" }],
  ])("answers %s to %s without any request", async (code, _, connection) => {
    expect(await validateKey(connection, record, port)).toEqual(err({ code }));
    expect(probeToolCall).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it("stops waiting, and cancels the request, when the time is over", async () => {
    probeToolCall.mockReturnValue(new Promise(() => {}));
    const settled = vi.fn();
    const outcome = validateKey(CONNECTION, record, port);
    void outcome.then(settled);

    await vi.advanceTimersByTimeAsync(VALIDATION_BUDGET_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    expect(probeToolCall.mock.calls[0]?.[1].aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toEqual(err({ code: "unavailable" }));
    expect(probeToolCall.mock.calls[0]?.[1].aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timer behind", async () => {
    await validateKey(CONNECTION, record, port);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never throws what a broken port throws", async () => {
    probeToolCall.mockRejectedValue(new Error(`${CONNECTION.apiKey} failed`));
    expect(await validateKey(CONNECTION, record, port)).toEqual(err({ code: "unavailable" }));

    // Also when it fails after nobody waits for it.
    probeToolCall.mockImplementation(
      (_, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error(CONNECTION.apiKey)));
        }),
    );
    const outcome = validateKey(CONNECTION, record, port);
    await vi.advanceTimersByTimeAsync(VALIDATION_BUDGET_MS);
    expect(await outcome).toEqual(err({ code: "unavailable" }));
  });
});

describe("what a check took", () => {
  it("is recorded, with what the provider says", async () => {
    probeToolCall.mockImplementation(async (_connection, _signal, onUsage) => {
      onUsage(USAGE);
      return ok("tool_called");
    });
    await validateKey(CONNECTION, record, port);

    expect(record).toHaveBeenCalledExactlyOnceWith({ usage: USAGE, outcome: "ok" });
  });

  it.each<LlmFailureCode>(["rejected_key", "no_tool_support", "unavailable"])(
    "is recorded when the check says %s",
    async (code) => {
      probeToolCall.mockResolvedValue(err({ code }));
      await validateKey(CONNECTION, record, port);

      expect(record).toHaveBeenCalledExactlyOnceWith({ usage: NO_USAGE, outcome: code });
    },
  );

  it("is recorded when the time is over, and when the port breaks", async () => {
    probeToolCall.mockReturnValueOnce(new Promise(() => {}));
    const late = validateKey(CONNECTION, record, port);
    await vi.advanceTimersByTimeAsync(VALIDATION_BUDGET_MS);
    await late;
    probeToolCall.mockRejectedValueOnce(new Error("broken"));
    await validateKey(CONNECTION, record, port);

    expect(record.mock.calls).toEqual([
      [{ usage: NO_USAGE, outcome: "unavailable" }],
      [{ usage: NO_USAGE, outcome: "unavailable" }],
    ]);
  });

  it("does not change the answer when it cannot be recorded", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    record.mockRejectedValue(new Error(CONNECTION.apiKey));

    expect(await validateKey(CONNECTION, record, port)).toEqual(ok("valid"));
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain(CONNECTION.apiKey);
    log.mockRestore();
  });
});
