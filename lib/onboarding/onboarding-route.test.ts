import type { User } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { err, ok } from "@/lib/result";
import { onboardingHandlers } from "./onboarding-route";
import type { OnboardingSteps } from "./onboarding-route";

// /api/onboarding and /api/onboarding/complete as the browser meets them
// (app/api/onboarding/** only give them their clients): who it is comes from getUser(), the
// plan from app_metadata, and the date is written only after the rule of S4 holds. The steps
// that reach the database are stand-ins that the handlers are given: no module is replaced.

const USER_ID = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const NOW = new Date("2026-12-09T15:00:00.000Z");
const FIRST_DATE = "2026-12-01T10:00:00+00:00";
const ROUTE = "http://localhost/api/onboarding/complete";

function userWith(appMetadata: User["app_metadata"], userMetadata: User["user_metadata"] = {}): User {
  return {
    id: USER_ID,
    app_metadata: appMetadata,
    user_metadata: userMetadata,
    aud: "authenticated",
    created_at: "2026-12-01T10:00:00Z",
  };
}

const FREE = userWith({ role: "free" });
const PREMIUM = userWith({ role: "premium" });
const ADMIN = userWith({ role: "admin" });

interface Fakes {
  user: ReturnType<typeof vi.fn<OnboardingSteps["user"]>>;
  completedAt: ReturnType<typeof vi.fn<OnboardingSteps["completedAt"]>>;
  ownKeyStatus: ReturnType<typeof vi.fn<OnboardingSteps["ownKeyStatus"]>>;
  complete: ReturnType<typeof vi.fn<OnboardingSteps["complete"]>>;
}

/** A person who has not completed it, without an own AI, until a test says otherwise. */
function fakes(user: User | null): Fakes {
  return {
    user: vi.fn<OnboardingSteps["user"]>().mockResolvedValue(user),
    completedAt: vi.fn<OnboardingSteps["completedAt"]>().mockResolvedValue(ok(null)),
    ownKeyStatus: vi.fn<OnboardingSteps["ownKeyStatus"]>().mockResolvedValue(ok(null)),
    complete: vi.fn<OnboardingSteps["complete"]>().mockResolvedValue(ok("completed")),
  };
}

function handlersOf(steps: Fakes): ReturnType<typeof onboardingHandlers> {
  return onboardingHandlers(() => steps, () => NOW);
}

function post(body: BodyInit | null = null, headers: HeadersInit = {}): NextRequest {
  return new NextRequest(ROUTE, { method: "POST", body, headers });
}

interface Reply {
  status: number;
  body: object;
  cache: string | null;
}

async function replyOf(response: Response): Promise<Reply> {
  return {
    status: response.status,
    body: await response.json(),
    cache: response.headers.get("cache-control"),
  };
}

const UNAUTHORIZED = { status: 401, body: { error: "Unauthorized" } };
const COMPLETED = { status: 200, body: { ok: true, value: { completed: true } } };

describe("GET /api/onboarding", () => {
  it("answers 401 without a session, and reads nothing", async () => {
    const steps = fakes(null);

    const reply = await replyOf(await handlersOf(steps).GET());

    expect(reply).toMatchObject(UNAUTHORIZED);
    expect(steps.completedAt).not.toHaveBeenCalled();
  });

  it.each([
    ["free", FREE, false],
    ["premium", PREMIUM, true],
    ["admin", ADMIN, true],
    ["without a role", userWith({}), false],
    ["who wrote premium in their own metadata", userWith({}, { role: "premium" }), false],
  ])("answers whether a person %s has the app's AI and completed it", async (_, user, aiIncluded) => {
    const pending = fakes(user);
    const done = fakes(user);
    done.completedAt.mockResolvedValue(ok(FIRST_DATE));

    const pendingReply = await replyOf(await handlersOf(pending).GET());
    const doneReply = await replyOf(await handlersOf(done).GET());

    expect(pendingReply).toEqual({
      status: 200,
      body: { ok: true, value: { completed: false, aiIncluded } },
      cache: "no-store",
    });
    expect(doneReply).toEqual({
      status: 200,
      body: { ok: true, value: { completed: true, aiIncluded } },
      cache: "no-store",
    });
  });

  it("answers 500 when the status cannot be read", async () => {
    const steps = fakes(FREE);
    steps.completedAt.mockResolvedValue(err({ code: "unexpected" }));

    const reply = await replyOf(await handlersOf(steps).GET());

    expect(reply.status).toBe(500);
    expect(reply.body).toMatchObject({ ok: false, error: { code: "unexpected" } });
  });
});

describe("POST /api/onboarding/complete", () => {
  it("answers 401 without a session, and reads and writes nothing", async () => {
    const steps = fakes(null);

    const reply = await replyOf(await handlersOf(steps).complete(post("{}")));

    expect(reply).toMatchObject(UNAUTHORIZED);
    expect(steps.completedAt).not.toHaveBeenCalled();
    expect(steps.ownKeyStatus).not.toHaveBeenCalled();
    expect(steps.complete).not.toHaveBeenCalled();
  });

  it("answers 409 ai_required to a free person without an own AI, and writes nothing", async () => {
    const steps = fakes(FREE);

    const reply = await replyOf(await handlersOf(steps).complete(post()));

    expect(reply.status).toBe(409);
    expect(reply.body).toEqual({
      ok: false,
      error: { code: "ai_required", message: expect.stringContaining("conectá tu propia IA") },
    });
    expect(reply.cache).toBe("no-store");
    expect(steps.complete).not.toHaveBeenCalled();
  });

  it("answers 409 to a free person whose key the provider rejected", async () => {
    const steps = fakes(FREE);
    steps.ownKeyStatus.mockResolvedValue(ok("invalid"));

    const reply = await replyOf(await handlersOf(steps).complete(post("{}")));

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ ok: false, error: { code: "ai_required" } });
    expect(steps.complete).not.toHaveBeenCalled();
  });

  it("answers 409 to who wrote premium in their own metadata", async () => {
    const steps = fakes(userWith({}, { role: "premium" }));

    const reply = await replyOf(await handlersOf(steps).complete(post()));

    expect(reply.status).toBe(409);
    expect(steps.complete).not.toHaveBeenCalled();
  });

  it("completes it for a free person with a valid key, keyed by who signed in, now", async () => {
    const steps = fakes(FREE);
    steps.ownKeyStatus.mockResolvedValue(ok("valid"));

    const reply = await replyOf(await handlersOf(steps).complete(post("{}")));

    expect(reply).toEqual({ ...COMPLETED, cache: "no-store" });
    expect(steps.complete).toHaveBeenCalledExactlyOnceWith(USER_ID, NOW.toISOString());
  });

  it.each([
    ["premium", PREMIUM],
    ["admin", ADMIN],
  ])("completes it for a %s person without an own AI", async (_, user) => {
    const steps = fakes(user);

    const reply = await replyOf(await handlersOf(steps).complete(post()));

    expect(reply).toMatchObject(COMPLETED);
    expect(steps.ownKeyStatus).not.toHaveBeenCalled();
    expect(steps.complete).toHaveBeenCalledExactlyOnceWith(USER_ID, NOW.toISOString());
  });

  it("keeps the first date on a second completion: it answers the same and writes nothing", async () => {
    const steps = fakes(FREE);
    steps.completedAt.mockResolvedValue(ok(FIRST_DATE));

    const reply = await replyOf(await handlersOf(steps).complete(post("{}")));

    expect(reply).toMatchObject(COMPLETED);
    expect(steps.complete).not.toHaveBeenCalled();
  });

  it.each([
    ['{"completed":true}'],
    ['{"userId":"11111111-27f6-4b4d-9f43-6e1f1bd9d7a1"}'],
    ["[]"],
    ["null"],
    ["true"],
    ["not json"],
    [`{"padding":"${"x".repeat(4096)}"}`],
  ])("answers 400 to the body %s, and reads and writes nothing", async (body) => {
    const steps = fakes(PREMIUM);

    const reply = await replyOf(await handlersOf(steps).complete(post(body)));

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(steps.completedAt).not.toHaveBeenCalled();
    expect(steps.complete).not.toHaveBeenCalled();
  });

  it("answers 400 to a body that says it is too long, without reading it", async () => {
    const steps = fakes(PREMIUM);

    const reply = await replyOf(
      await handlersOf(steps).complete(post("{}", { "content-length": String(64 * 1024) })),
    );

    expect(reply.status).toBe(400);
    expect(steps.complete).not.toHaveBeenCalled();
  });

  it("accepts an empty JSON object sent as JSON", async () => {
    const steps = fakes(PREMIUM);

    const reply = await replyOf(
      await handlersOf(steps).complete(post(" {} ", { "content-type": "application/json" })),
    );

    expect(reply).toMatchObject(COMPLETED);
  });

  it.each([
    ["the status cannot be read", (steps: Fakes): void => {
      steps.completedAt.mockResolvedValue(err({ code: "unexpected" }));
    }],
    ["the own AI cannot be read", (steps: Fakes): void => {
      steps.ownKeyStatus.mockResolvedValue(err({ code: "unexpected" }));
    }],
    ["the date cannot be written", (steps: Fakes): void => {
      steps.complete.mockResolvedValue(err({ code: "unexpected" }));
    }],
  ])("answers 500 when %s", async (_, failing) => {
    const steps = fakes(FREE);
    steps.ownKeyStatus.mockResolvedValue(ok("valid"));
    failing(steps);

    const reply = await replyOf(await handlersOf(steps).complete(post()));

    expect(reply.status).toBe(500);
    expect(reply.body).toMatchObject({ ok: false, error: { code: "unexpected" } });
  });
});
