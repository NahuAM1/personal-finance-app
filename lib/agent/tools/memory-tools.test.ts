import { describe, expect, it } from "vitest";
import type { JsonObject, JsonValue } from "@/lib/ai/chat-message";
import type { ToolSession } from "@/lib/ai/agent-tool";
import { InMemoryMemory, MAX_FACTS } from "./in-memory-memory";
import { APP_TIME_ZONE } from "@/lib/dates/local-time";
import { createMemoryTools } from "./memory-tools";

// What the agent remembers of a person from one conversation to the next: lasting facts that
// they said, never data that opens their accounts.

const ME = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const OTHER = "1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

function sessionOf(userId: string): ToolSession {
  return { userId, timeZone: APP_TIME_ZONE, now: new Date("2026-12-07T15:00:00Z"), messageId: "m-1", heightCm: null };
}

function setup(): { memory: InMemoryMemory; remember: (input: JsonValue, userId?: string) => Promise<JsonObject> } {
  const memory = new InMemoryMemory();
  const [tool] = createMemoryTools(memory);
  const remember = async (input: JsonValue, userId = ME): Promise<JsonObject> => {
    if (tool?.name !== "remember_fact") throw new Error("No remember_fact");
    return tool.run(input, sessionOf(userId));
  };
  return { memory, remember };
}

describe("remember_fact", () => {
  it("keeps a fact of the person who said it", async () => {
    const { memory, remember } = setup();

    const output = await remember({ kind: "income", content: "Cobra el sueldo el 5 de cada mes" });

    expect(output).toEqual({ ok: true, fact: { kind: "income", content: "Cobra el sueldo el 5 de cada mes" } });
    expect(memory.factsOf(ME)).toEqual([{ id: expect.any(String), kind: "income", content: "Cobra el sueldo el 5 de cada mes" }]);
    expect(memory.factsOf(OTHER)).toEqual([]);
  });

  it("does not keep the same fact twice, whatever its accents, case or punctuation", async () => {
    const { memory, remember } = setup();
    await remember({ kind: "spending", content: "Paga el alquiler a principio de mes" });

    const output = await remember({ kind: "other", content: "paga el ALQUILER a príncipio de mes." });

    expect(output).toEqual({
      ok: true,
      fact: { kind: "spending", content: "Paga el alquiler a principio de mes" },
      already_known: true,
    });
    expect(memory.factsOf(ME)).toHaveLength(1);
  });

  it("refuses runs of twelve digits or more: card numbers, accounts, CBU", async () => {
    const { memory, remember } = setup();

    const card = await remember({ kind: "other", content: "Su tarjeta es 4509 9535 6623 3704" });
    const cbu = await remember({ kind: "other", content: "CBU 0170099220000067797370" });
    const amount = await remember({ kind: "income", content: "Cobra $1.500.000 y paga $300.000 de alquiler" });

    expect(card).toMatchObject({ ok: false, error: "invalid_input" });
    expect(cbu).toMatchObject({ ok: false, error: "invalid_input" });
    expect(amount).toMatchObject({ ok: true });
    expect(memory.factsOf(ME).map(({ content }) => content)).toEqual(["Cobra $1.500.000 y paga $300.000 de alquiler"]);
  });

  it("counts the digits of a number written with dots, dashes, slashes or spaces between them", async () => {
    const { memory, remember } = setup();

    const written = [
      "Tarjeta 4509.9535.6623.3704",
      "Tarjeta 4509-9535-6623-3704",
      "Tarjeta 4509/9535/6623/3704",
      "Tarjeta 4509 - 9535 - 6623 - 3704",
      "Cuenta 017-0099/2200.0006 7797",
    ];
    const outputs = [];
    for (const content of written) outputs.push(await remember({ kind: "other", content }));
    const date = await remember({ kind: "income", content: "Cobra el 05/12/2026, unos $1.500.000" });

    for (const output of outputs) expect(output).toMatchObject({ ok: false, error: "invalid_input" });
    expect(date).toMatchObject({ ok: true });
    expect(memory.factsOf(ME).map(({ content }) => content)).toEqual(["Cobra el 05/12/2026, unos $1.500.000"]);
  });

  it("says that there is no room once the person has as many as they can", async () => {
    const { memory, remember } = setup();
    for (let index = 0; index < MAX_FACTS; index += 1) await memory.addFact(ME, { kind: "other", content: `Dato ${index}` });

    const output = await remember({ kind: "preference", content: "Prefiere respuestas cortas" });

    expect(output).toMatchObject({ ok: false, error: "limit_reached" });
    expect(memory.factsOf(ME)).toHaveLength(MAX_FACTS);
  });

  it("refuses a kind that does not exist, and is unavailable when the storage is", async () => {
    const { memory, remember } = setup();

    expect(await remember({ kind: "password", content: "1234" })).toMatchObject({ ok: false, error: "invalid_input" });
    memory.breakDown();
    expect(await remember({ kind: "income", content: "Cobra el 5" })).toMatchObject({ ok: false, error: "unavailable" });
  });
});
