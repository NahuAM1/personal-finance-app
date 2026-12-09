import { describe, expect, it, vi } from "vitest";
import { err, ok } from "@/lib/result";
import { completeOnboarding, readOnboarding } from "./onboarding-client";

// What the onboarding asks /api/onboarding and /api/onboarding/complete. Each answer is a
// result; whatever else comes back is a failure of the request.

function replying(status: number, body: string): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>(
    async () => new Response(body, { status, headers: { "Content-Type": "application/json" } }),
  );
}

function unreachable(): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>(async () => {
    throw new TypeError("Failed to fetch");
  });
}

describe("reading the onboarding", () => {
  it("reads whether it is completed and whether the plan includes the app's AI", async () => {
    const network = replying(200, JSON.stringify(ok({ completed: false, aiIncluded: true })));

    expect(await readOnboarding(network)).toEqual(ok({ completed: false, aiIncluded: true }));
    expect(network).toHaveBeenCalledExactlyOnceWith("/api/onboarding", {
      method: "GET",
      cache: "no-store",
      signal: null,
    });
  });

  it("stops waiting when it is told to", async () => {
    const controller = new AbortController();
    const network = replying(200, JSON.stringify(ok({ completed: true, aiIncluded: false })));

    expect(await readOnboarding(network, controller.signal)).toEqual(
      ok({ completed: true, aiIncluded: false }),
    );
    expect(network.mock.calls[0]?.[1]).toMatchObject({ signal: controller.signal });
  });

  it.each([
    [401, "unauthorized", JSON.stringify({ error: "Unauthorized" })],
    [500, "unavailable", JSON.stringify(err({ code: "unexpected", message: "Algo falló." }))],
    [503, "unavailable", "<html>Service Unavailable</html>"],
    [404, "unexpected", "<html>Not Found</html>"],
  ] as const)("reads an answer %i as %s", async (status, code, body) => {
    expect(await readOnboarding(replying(status, body))).toEqual(err({ code }));
  });

  it.each([
    ["an answer that is not JSON", "<html>Gateway Timeout</html>"],
    ["a value of another shape", JSON.stringify(ok({ completed: "no", aiIncluded: false }))],
    ["a value without the plan", JSON.stringify(ok({ completed: true }))],
    ["a failure with a 200", JSON.stringify(err({ code: "unavailable" }))],
  ])("says that something went wrong with %s", async (_, body) => {
    expect(await readOnboarding(replying(200, body))).toEqual(err({ code: "unexpected" }));
  });

  it("says that the server could not be reached", async () => {
    expect(await readOnboarding(unreachable())).toEqual(err({ code: "connection" }));
  });
});

describe("completing the onboarding", () => {
  it("completes it with a POST and nothing else", async () => {
    const network = replying(200, JSON.stringify(ok({ completed: true })));

    expect(await completeOnboarding(network)).toEqual(ok("completed"));
    expect(network).toHaveBeenCalledExactlyOnceWith("/api/onboarding/complete", {
      method: "POST",
      cache: "no-store",
    });
  });

  it("reads that an AI is still required, with what the server says to the person", async () => {
    const said = "Para terminar, conectá tu propia IA: tu plan no incluye la IA de la app.";
    const refused = JSON.stringify(err({ code: "ai_required", message: said }));

    expect(await completeOnboarding(replying(409, refused))).toEqual(
      err({ code: "ai_required", message: said }),
    );
  });

  it.each([
    [400, "unexpected", JSON.stringify(err({ code: "invalid_input", message: "Sin campos." }))],
    [401, "unauthorized", JSON.stringify({ error: "Unauthorized" })],
    [500, "unavailable", JSON.stringify(err({ code: "unexpected", message: "Algo falló." }))],
    [409, "unexpected", JSON.stringify(err({ code: "something_else", message: "Otra cosa." }))],
    [409, "unexpected", JSON.stringify(err({ code: "ai_required" }))],
    [409, "unexpected", JSON.stringify({ ok: false, error: "ai_required" })],
    [200, "unexpected", JSON.stringify(ok({ completed: false }))],
    [200, "unexpected", "<html>OK</html>"],
  ] as const)("reads an answer %i of this shape as %s", async (status, code, body) => {
    expect(await completeOnboarding(replying(status, body))).toEqual(err({ code }));
  });

  it("says that the server could not be reached", async () => {
    expect(await completeOnboarding(unreachable())).toEqual(err({ code: "connection" }));
  });
});
