import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { Database } from "@/types/database";
import type { AppAiRefusal, AppAiUse, AppAiUses } from "./app-ai-use";
import { encryptApiKey } from "./encryption";
import type { LlmConnection, LlmPort } from "./llm-port";
import { findPersonAi, findPersonAiForPhotos, personAi, withAi } from "./person-ai";
import type { OwnAiState } from "./person-ai";
import type { KeyClients } from "./stored-key";
import { stubAppAiUses } from "./testing/app-ai-uses-stub";

// Ported from AUREN's src/modules/ai/person-ai.test.ts. Unlike AUREN, a key that the person
// stored and that does not work gives way to the app's AI for a premium plan, which says so.

const OWN: LlmConnection = {
  provider: "openai",
  model: "gpt-6-luna",
  apiKey: ["some", "key", "of", "somebody"].join("-"),
  baseUrl: null,
};
const OURS = { ...OWN, provider: "google", paidBy: "app" } as const;
const USE = { userId: "user-1", useId: "use-1", kind: "chat" } as const;

interface Failure {
  code: "no_key" | "rejected_key" | "unreadable_key" | "unavailable";
}

const stateOf = ({ code }: Failure): OwnAiState => {
  if (code === "no_key") return "none";
  return code === "unavailable" ? "unknown" : "failed";
};
const llm: Pick<LlmPort, "streamChat"> = { streamChat: vi.fn() };
const metered: Pick<LlmPort, "streamChat"> = { streamChat: vi.fn() };

function appAis(
  answer: "granted" | AppAiRefusal["code"] = "granted",
  settledAtZero = false,
): {
  uses: AppAiUses;
  journal: string[];
} {
  const journal: string[] = [];
  const use: AppAiUse = {
    connection: OURS,
    through: (port) => {
      expect(port).toBe(llm);
      return metered;
    },
    settle: async () => {
      journal.push("settle");
      return settledAtZero;
    },
  };
  const claim: AppAiUses["claim"] = async (asked) => {
    journal.push(`claim ${asked.userId} ${asked.useId} ${asked.kind}`);
    return answer === "granted" ? ok(use) : err({ code: answer });
  };
  return { uses: { model: OURS, claim }, journal };
}

describe("personAi", () => {
  const stored = (failure: Failure["code"]): Result<LlmConnection, Failure> => err({ code: failure });

  it("is the one that the person stored, and nobody asks about the app's", () => {
    const app = vi.fn(() => appAis().uses);
    const found = personAi(ok(OWN), stateOf, app);
    expect(found).toEqual(ok({ paidBy: "person", own: OWN }));
    expect(app).not.toHaveBeenCalled();
  });

  it.each(["rejected_key", "unreadable_key"] as const)(
    "is the app's when their own failed, and says so: %s",
    (code) => {
      const { uses } = appAis();
      expect(personAi(stored(code), stateOf, () => uses)).toEqual(
        ok({ paidBy: "app", appAi: uses, ownKeyFailure: { code } }),
      );
    },
  );

  it("is never the app's when nobody knows whether they have one of their own", () => {
    const app = vi.fn(() => appAis().uses);
    expect(personAi(stored("unavailable"), stateOf, app)).toEqual(err({ code: "unavailable" }));
    expect(app).not.toHaveBeenCalled();
  });

  it("is the app's for who has none", () => {
    const { uses } = appAis();
    expect(personAi(stored("no_key"), stateOf, () => uses)).toEqual(
      ok({ paidBy: "app", appAi: uses, ownKeyFailure: null }),
    );
  });

  it.each(["no_key", "rejected_key", "unreadable_key"] as const)(
    "is none when there is none of the app: %s",
    (code) => {
      expect(personAi(stored(code), stateOf, () => null)).toEqual(err({ code }));
    },
  );
});

describe("withAi", () => {
  it("runs with the AI of the person, and claims nothing", async () => {
    const run = vi.fn(async () => "done");
    expect(await withAi({ paidBy: "person", own: OWN }, USE, llm, run)).toEqual(
      ok({ value: "done", settledAtZero: false }),
    );
    expect(run).toHaveBeenCalledExactlyOnceWith(OWN, llm);
  });

  it("claims the app's first and settles it last", async () => {
    const { uses, journal } = appAis();
    const ai = { paidBy: "app", appAi: uses, ownKeyFailure: null } as const;
    const result = await withAi(ai, USE, llm, async (connection, port) => {
      journal.push("run");
      expect(connection).toBe(OURS);
      expect(port).toBe(metered);
      return "done";
    });
    expect(result).toEqual(ok({ value: "done", settledAtZero: false }));
    expect(journal).toEqual(["claim user-1 use-1 chat", "run", "settle"]);
  });

  it.each([true, false])("says whether the app's was settled at 0: %s", async (settledAtZero) => {
    const { uses } = appAis("granted", settledAtZero);
    const ai = { paidBy: "app", appAi: uses, ownKeyFailure: null } as const;
    const result = await withAi(ai, USE, llm, async () => "done");
    expect(result).toEqual(ok({ value: "done", settledAtZero }));
  });

  it.each(["not_allowed", "daily_limit", "month_limit", "unavailable"] as const)(
    "runs nothing when it is refused: %s",
    async (code) => {
      const { uses, journal } = appAis(code);
      const ai = { paidBy: "app", appAi: uses, ownKeyFailure: null } as const;
      const run = vi.fn(async () => "done");
      expect(await withAi(ai, USE, llm, run)).toEqual(err({ code }));
      expect(run).not.toHaveBeenCalled();
      expect(journal).toEqual(["claim user-1 use-1 chat"]);
    },
  );

  it("settles it also when what runs breaks", async () => {
    const { uses, journal } = appAis();
    const ai = { paidBy: "app", appAi: uses, ownKeyFailure: null } as const;
    const running = withAi(ai, USE, llm, async () => {
      throw new Error("it broke");
    });
    await expect(running).rejects.toThrow("it broke");
    expect(journal).toEqual(["claim user-1 use-1 chat", "settle"]);
  });
});

describe("findPersonAi", () => {
  const PERSON = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
  const SOMEBODY_ELSE = "11111111-27f6-4b4d-9f43-6e1f1bd9d7a1";
  const API_KEY = ["sk", "ant", "a", "key", "of", "their", "own"].join("-");
  const VALIDATED_AT = "2026-12-01T10:00:00+00:00";
  const TURN = { userId: PERSON, useId: "0d1c2b3a-0000-4000-8000-0a6c4a6f0a02", kind: "chat" } as const;
  const network = vi.fn<typeof fetch>();

  /** What the database has of the person's own AI. */
  function storedRows(...rows: object[]): void {
    network.mockImplementation(
      async () =>
        new Response(JSON.stringify(rows), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
  }

  function credential(changes: object = {}): object {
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

  /** The client of the server, with only the network under it fake. */
  function clients(): Pick<KeyClients, "server"> {
    const auth = { persistSession: false, autoRefreshToken: false };
    return { server: createClient<Database>("http://supabase.test", "server-secret-key", { auth }) };
  }

  const OWN_KEY = {
    connection: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: API_KEY, baseUrl: null },
    validatedAt: VALIDATED_AT,
  };

  beforeEach(() => {
    vi.stubEnv("AI_KEY_ENCRYPTION_SECRET", randomBytes(32).toString("base64"));
    vi.stubGlobal("fetch", network);
    network.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("is the key that a premium person stored, and claims nothing of the app's: they may want their own AI", async () => {
    storedRows(credential());
    const { uses, journal } = stubAppAiUses();
    const app = vi.fn(() => uses);

    const found = await findPersonAi(clients(), { userId: PERSON, role: "premium" }, app);
    expect(found).toEqual(ok({ paidBy: "person", own: OWN_KEY }));
    if (!found.ok) throw new Error(found.error.code);

    const run = vi.fn(async () => "done");
    expect(await withAi(found.value, TURN, llm, run)).toEqual(ok({ value: "done", settledAtZero: false }));
    expect(run).toHaveBeenCalledExactlyOnceWith(OWN_KEY, llm);
    // Neither the day of the person nor the month of the app counted anything.
    expect(app).not.toHaveBeenCalled();
    expect(journal).toEqual([]);
  });

  it.each(["free", "admin"] as const)("is the key that the person stored for a %s plan too", async (role) => {
    storedRows(credential());
    const app = vi.fn(() => stubAppAiUses().uses);
    expect(await findPersonAi(clients(), { userId: PERSON, role }, app)).toEqual(
      ok({ paidBy: "person", own: OWN_KEY }),
    );
    expect(app).not.toHaveBeenCalled();
  });

  it.each(["premium", "admin"] as const)("is the app's for a %s plan without a key, within its caps", async (role) => {
    storedRows();
    const { uses, journal } = stubAppAiUses("granted");

    const found = await findPersonAi(clients(), { userId: PERSON, role }, () => uses);
    expect(found).toEqual(ok({ paidBy: "app", appAi: uses, ownKeyFailure: null }));
    if (!found.ok) throw new Error(found.error.code);

    expect(await withAi(found.value, TURN, llm, async () => "done")).toEqual(
      ok({ value: "done", settledAtZero: false }),
    );
    expect(journal).toEqual([`claim ${PERSON} ${TURN.useId} chat`, "settle"]);
  });

  it.each([
    ["its daily cap", "daily_limit"],
    ["the monthly cap of the app", "month_limit"],
  ] as const)("refuses a premium plan over %s, and runs nothing", async (_, code) => {
    storedRows();
    const { uses, journal } = stubAppAiUses(code);

    const found = await findPersonAi(clients(), { userId: PERSON, role: "premium" }, () => uses);
    if (!found.ok) throw new Error(found.error.code);
    const run = vi.fn(async () => "done");

    expect(await withAi(found.value, TURN, llm, run)).toEqual(err({ code }));
    expect(run).not.toHaveBeenCalled();
    expect(journal).toEqual([`claim ${PERSON} ${TURN.useId} chat`]);
  });

  it("refuses a free plan without a key: it has to connect its own", async () => {
    storedRows();
    const app = vi.fn(() => stubAppAiUses().uses);

    expect(await findPersonAi(clients(), { userId: PERSON, role: "free" }, app)).toEqual(
      err({ code: "no_key" }),
    );
    expect(app).not.toHaveBeenCalled();
  });

  it.each(["rejected_key", "unreadable_key"] as const)(
    "gives way to the app's for a premium plan whose key fails (%s), and says so; a free plan is refused",
    async (code) => {
      storedRows(
        credential(
          code === "rejected_key"
            ? { status: "invalid" }
            : // Encrypted for somebody else: it cannot be decrypted as theirs.
              { key_ciphertext: encryptApiKey(API_KEY, { userId: SOMEBODY_ELSE, provider: "anthropic" }) },
        ),
      );
      const { uses, journal } = stubAppAiUses();

      expect(await findPersonAi(clients(), { userId: PERSON, role: "premium" }, () => uses)).toEqual(
        ok({ paidBy: "app", appAi: uses, ownKeyFailure: { code } }),
      );
      expect(await findPersonAi(clients(), { userId: PERSON, role: "free" }, () => uses)).toEqual(
        err({ code }),
      );
      expect(journal).toEqual([]);
    },
  );

  it("never stands in when nobody knows whether the person has a key", async () => {
    network.mockImplementation(
      async () =>
        new Response(JSON.stringify({ code: "57014", message: "canceled", details: null, hint: null }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const app = vi.fn(() => stubAppAiUses().uses);

    expect(await findPersonAi(clients(), { userId: PERSON, role: "premium" }, app)).toEqual(
      err({ code: "unavailable" }),
    );
    expect(app).not.toHaveBeenCalled();
  });

  it("is none for a premium plan without a key when this deployment has no AI of the app", async () => {
    storedRows();
    expect(await findPersonAi(clients(), { userId: PERSON, role: "premium" }, () => null)).toEqual(
      err({ code: "no_key" }),
    );
  });

  describe("for a use with a photo", () => {
    /** DeepSeek V4 Pro reads no photos. */
    const BLIND = { provider: "deepseek", model: "deepseek-v4-pro" } as const;

    function blindCredential(): object {
      return credential({
        ...BLIND,
        key_ciphertext: encryptApiKey(API_KEY, { userId: PERSON, provider: BLIND.provider }),
      });
    }

    it.each(["free", "premium"] as const)("is the key of a %s plan whose model reads photos", async (role) => {
      storedRows(credential());
      const app = vi.fn(() => stubAppAiUses().uses);
      expect(await findPersonAiForPhotos(clients(), { userId: PERSON, role }, app)).toEqual(
        ok({ paidBy: "person", own: OWN_KEY }),
      );
      expect(app).not.toHaveBeenCalled();
    });

    it("is the app's for a premium plan whose model reads none, and says so", async () => {
      storedRows(blindCredential());
      const { uses, journal } = stubAppAiUses();
      expect(await findPersonAiForPhotos(clients(), { userId: PERSON, role: "premium" }, () => uses)).toEqual(
        ok({ paidBy: "app", appAi: uses, ownKeyFailure: { code: "model_without_photos" } }),
      );
      expect(journal).toEqual([]);
    });

    it("refuses a free plan whose model reads none: nothing of the app's stands in", async () => {
      storedRows(blindCredential());
      const app = vi.fn(() => stubAppAiUses().uses);
      expect(await findPersonAiForPhotos(clients(), { userId: PERSON, role: "free" }, app)).toEqual(
        err({ code: "model_without_photos" }),
      );
      expect(app).not.toHaveBeenCalled();
    });

    it("is never an AI of the app that reads no photos", async () => {
      const { uses } = stubAppAiUses();
      const blindApp = { ...uses, model: BLIND };
      storedRows(blindCredential());
      expect(await findPersonAiForPhotos(clients(), { userId: PERSON, role: "premium" }, () => blindApp)).toEqual(
        err({ code: "model_without_photos" }),
      );
      storedRows();
      expect(await findPersonAiForPhotos(clients(), { userId: PERSON, role: "premium" }, () => blindApp)).toEqual(
        err({ code: "no_key" }),
      );
    });

    it("chooses as for any other use otherwise", async () => {
      storedRows();
      const { uses } = stubAppAiUses();
      expect(await findPersonAiForPhotos(clients(), { userId: PERSON, role: "admin" }, () => uses)).toEqual(
        ok({ paidBy: "app", appAi: uses, ownKeyFailure: null }),
      );
      expect(await findPersonAiForPhotos(clients(), { userId: PERSON, role: "free" }, () => uses)).toEqual(
        err({ code: "no_key" }),
      );
      storedRows(credential({ status: "invalid" }));
      expect(await findPersonAiForPhotos(clients(), { userId: PERSON, role: "premium" }, () => uses)).toEqual(
        ok({ paidBy: "app", appAi: uses, ownKeyFailure: { code: "rejected_key" } }),
      );
    });
  });
});
