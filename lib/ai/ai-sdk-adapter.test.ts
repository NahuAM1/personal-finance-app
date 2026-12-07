import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createAiSdkAdapter } from "./ai-sdk-adapter";
import { checkBaseUrl, createPinnedFetch } from "./base-url-guard";
import type { ResolveHost } from "./base-url-guard";
import type { LlmConnection, LlmFailure, LlmUsage } from "./llm-port";
import type { Result } from "@/lib/result";

const KEY = "sk-test-0123456789-secret-cdef";
/** Every answer holds it, so a leak of the provider's text shows up. */
const PROVIDER_TEXT = "text-written-by-the-provider";
const TOOL = "confirm_connection";

type Outcome = Result<"tool_called", LlmFailure>;
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

interface Provider {
  connection: LlmConnection;
  url: string;
  keyHeader: [name: string, value: string];
  /** Where the request names the tool that the model must call. */
  forcedTool: Json;
  answerWithTool: (name: string, input: string) => Json;
  answerWithText: (reason: "stop" | "length" | "filter") => Json;
}

function connectTo(
  provider: LlmConnection["provider"],
  model: string,
  baseUrl: string | null = null,
): LlmConnection {
  return { provider, model, apiKey: KEY, baseUrl };
}

const anthropicAnswer = (content: Json, stop_reason: string): Json => ({
  type: "message",
  id: "msg_1",
  model: "claude",
  role: "assistant",
  content: [content],
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 4, output_tokens: 4 },
});

const openAiAnswer = (item: Json, reason: string | null): Json => ({
  id: "resp_1",
  created_at: 1,
  model: "gpt",
  output: [item],
  incomplete_details: reason ? { reason } : null,
  usage: { input_tokens: 4, output_tokens: 4 },
});

const googleAnswer = (part: Json, finishReason: string): Json => ({
  candidates: [{ content: { role: "model", parts: [part] }, finishReason }],
  usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 4, totalTokenCount: 8 },
});

const chatAnswer = (message: { [key: string]: Json }, finish_reason: string): Json => ({
  id: "chat_1",
  created: 1,
  model: "m",
  choices: [{ index: 0, message: { role: "assistant", ...message }, finish_reason }],
  usage: { prompt_tokens: 4, completion_tokens: 4, total_tokens: 8 },
});

const chatToolAnswer = (name: string, input: string): Json =>
  chatAnswer(
    { content: null, tool_calls: [{ id: "call_1", type: "function", function: { name, arguments: input } }] },
    "tool_calls",
  );

const chatTextAnswer = (reason: "stop" | "length" | "filter"): Json =>
  chatAnswer(
    { content: PROVIDER_TEXT },
    { stop: "stop", length: "length", filter: "content_filter" }[reason],
  );

const PROVIDERS: Provider[] = [
  {
    connection: connectTo("anthropic", "claude-haiku-5-5"),
    url: "https://api.anthropic.com/v1/messages",
    keyHeader: ["x-api-key", KEY],
    forcedTool: { tool_choice: { type: "tool", name: TOOL } },
    answerWithTool: (name, input) =>
      anthropicAnswer({ type: "tool_use", id: "toolu_1", name, input: JSON.parse(input) }, "tool_use"),
    answerWithText: (reason) =>
      anthropicAnswer(
        { type: "text", text: PROVIDER_TEXT },
        { stop: "end_turn", length: "max_tokens", filter: "refusal" }[reason],
      ),
  },
  {
    connection: connectTo("openai", "gpt-6.2-sol"),
    url: "https://api.openai.com/v1/responses",
    keyHeader: ["authorization", `Bearer ${KEY}`],
    forcedTool: { tool_choice: { type: "function", name: TOOL } },
    answerWithTool: (name, input) =>
      openAiAnswer({ type: "function_call", id: "fc_1", call_id: "call_1", name, arguments: input }, null),
    answerWithText: (reason) =>
      openAiAnswer(
        {
          type: "message",
          id: "msg_1",
          role: "assistant",
          content: [{ type: "output_text", text: PROVIDER_TEXT, annotations: [] }],
        },
        { stop: null, length: "max_output_tokens", filter: "content_filter" }[reason],
      ),
  },
  {
    connection: connectTo("google", "gemini-4-hydrogen"),
    url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent",
    keyHeader: ["x-goog-api-key", KEY],
    forcedTool: {
      toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [TOOL] } },
    },
    answerWithTool: (name, input) =>
      googleAnswer({ functionCall: { name, args: JSON.parse(input) } }, "STOP"),
    answerWithText: (reason) =>
      googleAnswer(
        { text: PROVIDER_TEXT },
        { stop: "STOP", length: "MAX_TOKENS", filter: "SAFETY" }[reason],
      ),
  },
  {
    connection: connectTo("deepseek", "deepseek-flash"),
    url: "https://api.deepseek.com/chat/completions",
    keyHeader: ["authorization", `Bearer ${KEY}`],
    forcedTool: { tool_choice: { type: "function", function: { name: TOOL } } },
    answerWithTool: chatToolAnswer,
    answerWithText: chatTextAnswer,
  },
  {
    connection: connectTo("openai_compatible", "acme/llm", "https://API.example.com./openai/v1/"),
    url: "https://api.example.com/openai/v1/chat/completions",
    keyHeader: ["authorization", `Bearer ${KEY}`],
    forcedTool: { tool_choice: { type: "function", function: { name: TOOL } } },
    answerWithTool: chatToolAnswer,
    answerWithText: chatTextAnswer,
  },
];

const requestBodySchema = z.object({ model: z.string().optional() }).loose();
const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;

const network = vi.fn<typeof fetch>();
const publicHost = vi.fn<ResolveHost>(async () => [{ address: "203.0.114.7", family: 4 }]);
const neverAborted = new AbortController().signal;
let printed: string[] = [];
let usages: LlmUsage[] = [];
const onUsage = (usage: LlmUsage): void => {
  usages.push(usage);
};

/** The adapter with the guard, but nothing that reaches the network. */
const adapter = createAiSdkAdapter({
  checkBaseUrl: (value) => checkBaseUrl(value, publicHost),
  createPinnedFetch: () => network,
});

function answer(status: number, body: Json, headers: { [name: string]: string } = {}): void {
  network.mockImplementation(async () =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      statusText: PROVIDER_TEXT,
      headers: { "content-type": "application/json", "x-request-id": PROVIDER_TEXT, ...headers },
    }),
  );
}

/** Probes, and fails if the key or the provider's text got out in any way. */
async function probe(connection: LlmConnection, signal = neverAborted): Promise<Outcome> {
  const outcome = await adapter.probeToolCall(connection, signal, onUsage);

  for (const text of [JSON.stringify(outcome), JSON.stringify(usages), ...printed]) {
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(KEY.slice(-4));
    expect(text).not.toContain(PROVIDER_TEXT);
  }
  return outcome;
}

function failure(code: LlmFailure["code"]): Outcome {
  return { ok: false, error: { code } };
}

beforeEach(() => {
  printed = [];
  usages = [];
  network.mockReset();
  publicHost.mockClear();
  vi.stubGlobal("fetch", network);
  const print = (...values: object[]): void => {
    printed.push(values.map((value) => JSON.stringify(value) + String(value)).join(" "));
  };
  for (const method of CONSOLE_METHODS) vi.spyOn(console, method).mockImplementation(print);
  vi.spyOn(process, "emitWarning").mockImplementation((warning) => {
    printed.push(String(warning));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(PROVIDERS)("$connection.provider", (provider) => {
  const { connection, url, keyHeader, forcedTool, answerWithTool, answerWithText } = provider;

  it("makes one request that forces the tool call", async () => {
    answer(200, answerWithTool(TOOL, '{"ready":true}'));

    expect(await probe(connection)).toEqual({ ok: true, value: "tool_called" });
    expect(network).toHaveBeenCalledTimes(1);

    const [input, init] = network.mock.calls[0] ?? [];
    const body = requestBodySchema.parse(JSON.parse(String(init?.body)));
    expect(String(input)).toBe(url);
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get(keyHeader[0])).toBe(keyHeader[1]);
    expect(body).toMatchObject(z.record(z.string(), z.json()).parse(forcedTool));
    // Google names the model in the URL.
    if (connection.provider !== "google") expect(body.model).toBe(connection.model);
    expect(String(init?.body)).toContain(`"${TOOL}"`);
    expect(String(init?.body)).toMatch(/"(max_tokens|max_output_tokens|maxOutputTokens)":1024/);
  });

  it("says what the probe took, once", async () => {
    answer(200, answerWithTool(TOOL, '{"ready":true}'));
    await probe(connection);

    expect(usages).toEqual([
      { inputTokens: 4, outputTokens: 4, cachedInputTokens: 0 },
    ]);
  });

  it("says nothing of what it took when nothing came back", async () => {
    answer(500, PROVIDER_TEXT);
    await probe(connection);

    expect(usages).toEqual([]);
  });

  it("sends the key nowhere but in its header", async () => {
    answer(200, answerWithTool(TOOL, '{"ready":true}'));
    await probe(connection);

    const [input, init] = network.mock.calls[0] ?? [];
    const others = [...new Headers(init?.headers)].filter(([name]) => name !== keyHeader[0]);
    expect(String(input)).not.toContain(KEY);
    expect(String(init?.body)).not.toContain(KEY);
    expect(JSON.stringify(others)).not.toContain(KEY);
  });

  it.each<[string, () => Json, Outcome]>([
    ["text", (): Json => answerWithText("stop"), failure("no_tool_support")],
    ["another tool", (): Json => answerWithTool("other_tool", '{"ready":true}'), failure("no_tool_support")],
    ["wrong arguments", (): Json => answerWithTool(TOOL, '{"ready":"yes"}'), failure("no_tool_support")],
    ["no arguments", (): Json => answerWithTool(TOOL, "{}"), failure("no_tool_support")],
    // These say nothing about the model.
    ["text cut by the limit", (): Json => answerWithText("length"), failure("unavailable")],
    ["a refusal", (): Json => answerWithText("filter"), failure("unavailable")],
  ])("judges an answer with %s", async (_, body, expected) => {
    answer(200, body());
    expect(await probe(connection)).toEqual(expected);
  });

  it.each<[string, Json]>([
    ["empty", ""],
    ["HTML", `<html>${PROVIDER_TEXT} ${KEY}</html>`],
    ["cut", `{"${PROVIDER_TEXT}`],
    ["null", null],
    ["a list", []],
    ["an empty object", {}],
    ["another shape", { choices: [], output: [], content: [], candidates: [], echo: [KEY, PROVIDER_TEXT] }],
  ])("does not blame the key for a malformed answer: %s", async (_, body) => {
    answer(200, body);
    expect(await probe(connection)).toEqual(failure("unavailable"));
  });

  it.each<[number, string, LlmFailure["code"]]>([
    [400, "invalid_request_error", "unavailable"],
    [401, "authentication_error", "rejected_key"],
    [402, "payment_required", "no_credit"],
    [403, "permission_error", "rejected_key"],
    [404, "model_not_found", "model_unavailable"],
    [408, "timeout", "unavailable"],
    [422, "invalid_request_error", "unavailable"],
    [429, "rate_limit_exceeded", "unavailable"],
    [429, "insufficient_quota", "no_credit"],
    [500, "server_error", "unavailable"],
    [502, "server_error", "unavailable"],
    [503, "overloaded", "unavailable"],
    [529, "overloaded_error", "unavailable"],
  ])("reads a %i with %s as %s, without trying again", async (status, code, expected) => {
    // Some providers repeat part of the key.
    const message = `${PROVIDER_TEXT} (${KEY}, ****${KEY.slice(-4)})`;
    answer(status, { type: "error", error: { code, type: code, status: code, message } }, {
      "retry-after": "1",
    });

    expect(await probe(connection)).toEqual(failure(expected));
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("does not blame the key when the network fails", async () => {
    network.mockRejectedValue(
      new TypeError("fetch failed", { cause: new Error(`${PROVIDER_TEXT} ${KEY}`) }),
    );

    expect(await probe(connection)).toEqual(failure("unavailable"));
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("gives up when the caller does", async () => {
    const caller = new AbortController();
    network.mockImplementation(
      (_, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const outcome = probe(connection, caller.signal);
    await vi.waitFor(() => expect(network).toHaveBeenCalled());
    caller.abort();

    expect(await outcome).toEqual(failure("unavailable"));
  });

  it("sends nothing for a caller that already gave up", async () => {
    answer(200, answerWithTool(TOOL, '{"ready":true}'));

    expect(await probe(connection, AbortSignal.abort())).toEqual(failure("unavailable"));
    expect(network).not.toHaveBeenCalled();
  });

  it("prints what identifies a failure that nobody can act on, and nothing else", async () => {
    answer(500, { error: { code: KEY, type: PROVIDER_TEXT, message: PROVIDER_TEXT } });
    await probe(connection);

    expect(printed).toHaveLength(1);
    expect(printed[0]).toContain(`"provider":"${connection.provider}"`);
    expect(printed[0]).toContain('"status":500');
  });

  it.each([
    ["a valid key", 200],
    ["a rejected key", 401],
  ])("prints nothing for %s", async (_, status) => {
    answer(status, answerWithTool(TOOL, '{"ready":true}'));
    await probe(connection);

    expect(printed).toEqual([]);
  });
});

describe("the official providers", () => {
  const official = PROVIDERS.filter(({ connection }) => connection.provider !== "openai_compatible");

  // `fetch` would repeat `x-api-key` and `x-goog-api-key` at the new address.
  it.each(official)("do not follow redirects: $connection.provider", async (provider) => {
    answer(200, provider.answerWithTool(TOOL, '{"ready":true}'));
    await probe(provider.connection);

    expect(network.mock.calls[0]?.[1]?.redirect).toBe("error");
  });

  it.each(official)("ignore the environment: $connection.provider", async (provider) => {
    for (const name of ["ANTHROPIC", "OPENAI", "GOOGLE_GENERATIVE_AI", "DEEPSEEK"]) {
      vi.stubEnv(`${name}_BASE_URL`, "https://elsewhere.example/v1");
      vi.stubEnv(`${name}_API_KEY`, "another-key");
      vi.stubEnv(`${name}_AUTH_TOKEN`, "another-key");
    }
    answer(200, provider.answerWithTool(TOOL, '{"ready":true}'));
    await probe(provider.connection);

    const [input, init] = network.mock.calls[0] ?? [];
    expect(String(input)).toBe(provider.url);
    expect(JSON.stringify([...new Headers(init?.headers)])).not.toContain("another-key");
  });

  // These Claude models refuse a forced tool call: they get one tool and the order to call it.
  it.each(["claude-sonnet-5-5", "claude-opus-5-5"])("ask %s for the tool", async (model) => {
    answer(200, anthropicAnswer({ type: "tool_use", id: "t", name: TOOL, input: { ready: true } }, "tool_use"));

    expect(await probe(connectTo("anthropic", model))).toEqual({ ok: true, value: "tool_called" });
    const body = z
      .object({
        tool_choice: z.object({ type: z.string() }),
        tools: z.array(z.object({ name: z.string() })),
        messages: z.array(z.object({ content: z.array(z.object({ text: z.string() })) })),
      })
      .parse(JSON.parse(String(network.mock.calls[0]?.[1]?.body)));

    expect(body.tool_choice.type).toBe("auto");
    expect(body.tools.map(({ name }) => name)).toEqual([TOOL]);
    expect(body.messages[0]?.content[0]?.text).toContain(TOOL);
  });

  // A summary of the reasoning needs a verified organization.
  it("do not ask OpenAI for a summary", async () => {
    answer(200, openAiAnswer({ type: "function_call", id: "f", call_id: "c", name: TOOL, arguments: '{"ready":true}' }, null));
    await probe(connectTo("openai", "gpt-6.2-sol"));

    expect(String(network.mock.calls[0]?.[1]?.body)).not.toContain("summary");
  });
});

describe("the other compatible providers", () => {
  it.each([
    null,
    "",
    "http://api.example.com/v1",
    "https://localhost/v1",
    "https://169.254.169.254/v1",
    "https://user:x@api.example.com/v1",
    "https://api.example.com:8443/v1",
  ])("are not called at %j", async (baseUrl) => {
    const connection = connectTo("openai_compatible", "acme/llm", baseUrl);

    expect(await probe(connection)).toEqual(failure("invalid_base_url"));
    expect(network).not.toHaveBeenCalled();
  });

  it("are not called when one of the addresses is private", async () => {
    publicHost.mockResolvedValueOnce([
      { address: "203.0.114.7", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ]);
    const connection = connectTo("openai_compatible", "acme/llm", "https://api.example.com/v1");

    expect(await probe(connection)).toEqual(failure("invalid_base_url"));
    expect(network).not.toHaveBeenCalled();
  });

  it("are not asked to change how much they reason", async () => {
    answer(200, chatToolAnswer(TOOL, '{"ready":true}'));
    await probe(connectTo("openai_compatible", "acme/llm", "https://api.example.com/v1"));

    expect(String(network.mock.calls[0]?.[1]?.body)).not.toContain("reasoning");
  });

  it("are reached only at the checked address, and redirects are refused", async () => {
    const privateHit = vi.fn();
    const server = createServer((request, response) => {
      if (request.url !== "/v1/chat/completions") privateHit();
      response.writeHead(307, { location: "/private" }).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address: AddressInfo | string | null = server.address();
    const port = address !== null && typeof address === "object" ? address.port : 0;

    // DNS answers with a public address for the check and a private one later.
    const rebinding = vi
      .fn<ResolveHost>()
      .mockResolvedValueOnce([{ address: "203.0.114.7", family: 4 }])
      .mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
    const pinned = vi.fn();
    const guarded = createAiSdkAdapter({
      checkBaseUrl: (value) => checkBaseUrl(value, rebinding),
      createPinnedFetch: (target) =>
        createPinnedFetch(target, (url, options, onResponse) => {
          pinned(url.href, target.addresses);
          return httpRequest(
            new URL(`http://127.0.0.1:${port}${url.pathname}`),
            { method: "POST", headers: options.headers ?? {} },
            onResponse,
          );
        }),
    });
    const outcome = await guarded.probeToolCall(
      connectTo("openai_compatible", "acme/llm", "https://rebind.example/v1"),
      neverAborted,
      onUsage,
    );
    await new Promise((resolve) => server.close(resolve));

    expect(outcome).toEqual(failure("invalid_base_url"));
    expect(privateHit).not.toHaveBeenCalled();
    expect(rebinding).toHaveBeenCalledTimes(1);
    expect(pinned.mock.calls).toEqual([
      ["https://rebind.example/v1/chat/completions", [{ address: "203.0.114.7", family: 4 }]],
    ]);
  });
});
