import { describe, expect, it } from "vitest";
import { scannedReceiptMessage } from "./scanned-receipt";
import type { ScannedReceipt } from "./scanned-receipt";

// What the drawer asks the agent when a receipt was scanned: to record it as the old drawer did
// (contexts/agent-context.tsx at 5f2f294), an expense in Compras described by the store and the
// notes of the ticket, on its date. The agent records it on the server, with "Deshacer".

const RECEIPT: ScannedReceipt = {
  storeName: "Carrefour",
  totalAmount: 12_345.67,
  ticketDate: "2026-12-05",
  notes: "Leche y pan",
};

describe("the message of a scanned receipt", () => {
  it("says every field of the expense, the description with the notes of the ticket", () => {
    expect(scannedReceiptMessage(RECEIPT, "ARS")).toBe(
      [
        "Registrá como gasto el ticket que escaneé, con estos datos exactos:",
        "Monto: 12345.67 ARS",
        "Categoría: Compras",
        "Descripción: Carrefour: Leche y pan",
        "Fecha: 2026-12-05",
      ].join("\n"),
    );
  });

  it.each([
    ["no notes", null],
    ["blank notes", "  \n "],
  ])("describes it as a purchase in the store when the ticket has %s", (_, notes) => {
    expect(scannedReceiptMessage({ ...RECEIPT, notes }, "ARS")).toContain("\nDescripción: Compra en Carrefour\n");
  });

  it.each([
    [12_345.67, "12345.67"],
    [1_500, "1500.00"],
    [999.999, "1000.00"],
    [1_234_567.5, "1234567.50"],
  ])("says the amount %s as a plain decimal number, not as es-AR writes it", (totalAmount, said) => {
    expect(scannedReceiptMessage({ ...RECEIPT, totalAmount }, "ARS")).toContain(`\nMonto: ${said} ARS\n`);
  });

  it("says the amount in the currency of the person, which the movement takes", () => {
    expect(scannedReceiptMessage(RECEIPT, "USD")).toContain("\nMonto: 12345.67 USD\n");
  });

  it("keeps the description in one line, as long as the tool takes it", () => {
    const notes = `Leche\ny pan\t${"x".repeat(300)}`;

    const description = scannedReceiptMessage({ ...RECEIPT, notes }, "ARS")
      .split("\n")
      .find((line) => line.startsWith("Descripción: "))
      ?.slice("Descripción: ".length);

    expect(description).toBe(`Carrefour: Leche y pan ${"x".repeat(300)}`.slice(0, 200));
  });
});
