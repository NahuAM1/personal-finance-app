import { describe, expect, it } from "vitest";
import { amountsIn, holdsAmount, inventedAmounts } from "./amounts";

// The amounts of a text, in the ways that people and models write them in Argentina.

describe("amountsIn", () => {
  it.each<[string, number[]]>([
    ["$5.000", [500_000, 500]],
    ["5000", [500_000]],
    ["$1.250,50", [125_050]],
    ["US$ 1,250.50", [125_050]],
    ["$1.500.000", [150_000_000]],
    ["50 mil", [5_000_000]],
    ["2 millones", [200_000_000]],
    ["1,5 millones", [150_000_000]],
    ["50 lucas", [5_000_000]],
    ["12,75", [1_275]],
  ])("reads %s", (text, cents) => {
    expect(amountsIn(text).map((amount) => amount.cents)).toEqual([cents]);
  });

  it("reads every amount of a text, and nothing in words that only start like a multiplier", () => {
    const read = amountsIn("3 cuotas de $300.000 y una milanesa de 9000");
    expect(read.map(({ text }) => text)).toEqual(["3", "300.000", "9000"]);
  });
});

describe("holdsAmount", () => {
  it("finds an amount however it is written", () => {
    expect(holdsAmount("Anoté $5.000 en Compras.", 5000)).toBe(true);
    expect(holdsAmount("Son US$ 20.", 20)).toBe(true);
    expect(holdsAmount("Anoté $5.001.", 5000)).toBe(false);
  });
});

describe("inventedAmounts", () => {
  it("names the amounts of an answer that nothing that the model was given holds", () => {
    expect(inventedAmounts("Gastaste $87.000 de los $12.500.", '{"total":12500}')).toEqual(["87.000"]);
  });

  it("does not count small numbers, as days and installments", () => {
    expect(inventedAmounts("En 3 cuotas, desde el 9.", "nada")).toEqual([]);
  });

  it("does not take the digits of an id as an amount that was given", () => {
    const given = '{"id":"0c0f4f57-27f6-4b4d-87ab-6e1f1bd9d7a1","total":12500}';
    expect(inventedAmounts("Gastaste $87.000.", given)).toEqual(["87.000"]);
  });

  it("takes a given amount written in another way", () => {
    expect(inventedAmounts("Tu sueldo de $1.500.000 y 2 millones", "1500000 y 2000000")).toEqual([]);
  });
});
