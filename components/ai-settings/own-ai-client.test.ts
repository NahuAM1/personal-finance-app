import { describe, expect, it, vi } from "vitest";
import { err, ok } from "@/lib/result";
import { changeModel, deleteKey, readOwnAi, saveKey } from "./own-ai-client";
import { MODEL_ERRORS, REQUEST_ERRORS } from "./texts";

function replying(status: number, body: string): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>(
    async () => new Response(body, { status, headers: { "Content-Type": "application/json" } }),
  );
}

function form(...fields: [string, string][]): FormData {
  const data = new FormData();
  for (const [name, value] of fields) data.set(name, value);
  return data;
}

describe("the requests of the settings of the AI", () => {
  it("read what is connected, as the route answers it", async () => {
    const own = { provider: "anthropic", model: "claude-haiku-5-5", baseUrl: null, last4: "abcd", status: "valid" };
    const network = replying(200, JSON.stringify(ok(own)));

    expect(await readOwnAi(network)).toEqual(ok(own));
    expect(network).toHaveBeenCalledExactlyOnceWith("/api/ai-key", {
      method: "GET",
      cache: "no-store",
      body: null,
    });
  });

  it("send each form with its method, as it is", async () => {
    const fields = form(["provider", "openai"], ["model", "gpt-6-luna"], ["apiKey", "sk-proj-example"]);
    const network = replying(200, JSON.stringify(ok({ provider: "openai", model: "gpt-6-luna" })));

    expect(await saveKey(fields, network)).toEqual(ok({ provider: "openai", model: "gpt-6-luna" }));
    expect(network.mock.calls[0]?.[1]).toMatchObject({ method: "PUT", body: fields });

    const model = replying(422, JSON.stringify(err({ code: "invalid_input", fields: { model: "model_required" } })));
    expect(await changeModel(form(["provider", "openai"]), model)).toEqual(
      err({ code: "invalid_input", fields: { model: "model_required" } }),
    );
    expect(model.mock.calls[0]?.[1]).toMatchObject({ method: "PATCH" });

    const gone = replying(200, JSON.stringify(ok("deleted")));
    expect(await deleteKey(form(["provider", "openai"], ["last4", "wxyz"]), gone)).toEqual(ok("deleted"));
    expect(gone.mock.calls[0]?.[1]).toMatchObject({ method: "DELETE" });
  });

  it("reads that too many keys were tried, and says it in Spanish", async () => {
    const refused = JSON.stringify(err({ code: "rate_limited" }));

    expect(await saveKey(form(), replying(429, refused))).toEqual(err({ code: "rate_limited" }));
    expect(await changeModel(form(), replying(429, refused))).toEqual(err({ code: "rate_limited" }));
    for (const said of [REQUEST_ERRORS.rate_limited, MODEL_ERRORS.rate_limited]) {
      expect(said).toBe("Probaste muchas claves seguidas. Esperá unos minutos y volvé a intentarlo.");
    }
  });

  it("says that the server could not be reached", async () => {
    const network = vi.fn<typeof fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });

    expect(await saveKey(form(), network)).toEqual(err({ code: "connection" }));
  });

  it.each([
    ["an answer that is not JSON", 504, "<html>Gateway Timeout</html>"],
    ["an answer of another shape", 401, JSON.stringify({ error: "Unauthorized" })],
    ["a code that the client does not know", 500, JSON.stringify(err({ code: "rate_limited" }))],
  ])("says that something went wrong with %s", async (_, status, body) => {
    expect(await readOwnAi(replying(status, body))).toEqual(err({ code: "unexpected" }));
  });
});
