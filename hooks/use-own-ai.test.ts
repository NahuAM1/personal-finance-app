import { describe, expect, it, vi } from "vitest";
import type { OwnAiLoad, PanelView } from "@/components/ai-settings/ai-settings-panel";
import type { OwnAi, RequestFailure } from "@/lib/ai/settings/ai-form";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import { ownAiSession } from "./use-own-ai";
import type { ReadOwnAi } from "./use-own-ai";

// What the window "Tu IA" did before the hook was taken out of it, and what the AI step of the
// onboarding does now: read on opening, only the last reading, and read again after a change.

type Reading = Result<OwnAi | null, RequestFailure>;

const KEY: OwnAi = {
  provider: "anthropic",
  model: "claude-haiku-5-5",
  baseUrl: null,
  last4: "abcd",
  status: "valid",
};

/** Lets every reading that already has an answer show it. */
function flush(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

interface Pending {
  read: ReadOwnAi;
  answer: (index: number, reading: Reading) => Promise<void>;
}

/** Readings that answer when the test says, in any order. */
function pendingReadings(): Pending {
  const answers: ((reading: Reading) => void)[] = [];
  return {
    read: () => new Promise<Reading>((resolve) => answers.push(resolve)),
    answer: async (index, reading) => {
      answers[index]?.(reading);
      await flush();
    },
  };
}

interface Seen {
  loads: OwnAiLoad[];
  views: PanelView[];
  said: string[];
}

function session(read: ReadOwnAi): { seen: Seen; open: () => void; reload: () => void; finish: (said: string) => void } {
  const seen: Seen = { loads: [], views: [], said: [] };
  const own = ownAiSession({
    read,
    showLoad: (load) => seen.loads.push(load),
    showView: (view) => seen.views.push(view),
    notify: (said) => seen.said.push(said),
  });
  return { seen, ...own };
}

describe("the own AI of the window and of the onboarding", () => {
  it("shows what is connected, read again, each time it opens", async () => {
    const readings = pendingReadings();
    const { seen, open } = session(readings.read);

    open();
    expect(seen.views).toEqual(["summary"]);
    expect(seen.loads).toEqual([{ state: "loading" }]);

    await readings.answer(0, ok(KEY));
    expect(seen.loads).toEqual([{ state: "loading" }, { state: "ready", ownAi: KEY }]);
  });

  it("shows that nothing is connected", async () => {
    const readings = pendingReadings();
    const { seen, open } = session(readings.read);

    open();
    await readings.answer(0, ok(null));
    expect(seen.loads.at(-1)).toEqual({ state: "ready", ownAi: null });
  });

  it("says that it could not be read when the request failed", async () => {
    const readings = pendingReadings();
    const { seen, open } = session(readings.read);

    open();
    await readings.answer(0, err({ code: "connection" }));
    expect(seen.loads.at(-1)).toEqual({ state: "unavailable" });
  });

  it("shows only the last reading, also when an earlier one arrives later", async () => {
    const readings = pendingReadings();
    const { seen, open, reload } = session(readings.read);

    open();
    reload();
    await readings.answer(1, ok(KEY));
    await readings.answer(0, ok(null));

    expect(seen.loads).toEqual([{ state: "loading" }, { state: "loading" }, { state: "ready", ownAi: KEY }]);
  });

  it("after a change, says it, goes back to what is connected and reads again", async () => {
    const read = vi.fn<ReadOwnAi>(async () => ok(KEY));
    const { seen, open, finish } = session(read);

    open();
    await flush();
    finish("Eliminamos tu clave.");
    await flush();

    expect(seen.said).toEqual(["Eliminamos tu clave."]);
    expect(seen.views).toEqual(["summary", "summary"]);
    expect(read).toHaveBeenCalledTimes(2);
    expect(seen.loads.at(-1)).toEqual({ state: "ready", ownAi: KEY });
  });
});
