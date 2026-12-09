import { describe, expect, it } from "vitest";
import { err, ok } from "@/lib/result";
import type { Change } from "@/lib/agent/tools/finance-ports";
import type { NewMessage, StoredMessage } from "@/lib/agent/turn/conversation-ports";
import { planRun } from "./messages-of-run";
import type { RunStorage } from "./messages-of-run";

// One id, made by the server, for the message that the turn lock holds, for what the person
// says and for the use of the AI: the browser never chooses it, so a retry is another use.

const ME = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const TURN = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const MESSAGE = "5b1f9c2e-6a7d-4e8f-9a0b-1c2d3e4f5a6b";

interface Saved {
  turnId: string;
  message: NewMessage;
}

function storage(): { saved: Saved[]; store: RunStorage } {
  const saved: Saved[] = [];
  return {
    saved,
    store: {
      async saveInTurn(_userId, turnId, message): ReturnType<RunStorage["saveInTurn"]> {
        saved.push({ turnId, message });
        const { id, role, parts, status } = message;
        const value: StoredMessage = { id, role, parts, status, createdAt: new Date() };
        return ok(value);
      },
      async listSince(): ReturnType<RunStorage["listSince"]> {
        return ok([]);
      },
    },
  };
}

const text: NewMessage["parts"] = [{ type: "text", text: "hola" }];

describe("a run", () => {
  it("uses its one id for the use of the AI and for what the person says, within its turn", async () => {
    const { saved, store } = storage();
    const run = planRun(store, TURN, MESSAGE);

    const stored = await run.messages.append(ME, { id: run.newUseId(), role: "user", parts: text, status: "complete", changes: [] });

    expect(run.newUseId()).toBe(MESSAGE);
    expect(stored.ok && stored.value.id).toBe(MESSAGE);
    expect(saved).toEqual([{ turnId: TURN, message: expect.objectContaining({ id: MESSAGE, role: "user" }) }]);
  });

  it("refuses what the person says with any other id", async () => {
    const { saved, store } = storage();
    const run = planRun(store, TURN, MESSAGE);

    const stored = await run.messages.append(ME, { id: TURN, role: "user", parts: text, status: "complete", changes: [] });

    expect(stored).toEqual(err({ code: "unavailable" }));
    expect(saved).toEqual([]);
  });

  it("stores the answer within its turn, with what its tools wrote", async () => {
    const { saved, store } = storage();
    const run = planRun(store, TURN, MESSAGE);
    const changes: Change[] = [{ kind: "created", table: "transactions", id: MESSAGE }];
    const answer: NewMessage = { id: TURN, role: "assistant", parts: text, status: "complete", changes };

    await run.messages.append(ME, answer);

    expect(saved).toEqual([{ turnId: TURN, message: answer }]);
  });
});
