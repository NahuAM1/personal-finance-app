// What the drawer asks the agent when a receipt was scanned: the expense that the old drawer
// recorded (contexts/agent-context.tsx at 5f2f294), with every field said as the tool takes it,
// so the model copies it instead of reading it. Its add_movement records it, with "Deshacer".

export interface ScannedReceipt {
  storeName: string;
  totalAmount: number;
  /** YYYY-MM-DD. */
  ticketDate: string;
  notes: string | null;
}

/** The category of a purchase with a ticket, as the old drawer recorded it. */
const CATEGORY = "Compras";
/** As long as add_movement takes a description. */
const MAX_DESCRIPTION_LENGTH = 200;

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function descriptionOf({ storeName, notes }: ScannedReceipt): string {
  const store = oneLine(storeName);
  const said = oneLine(notes ?? "");
  const description = said === "" ? `Compra en ${store}` : `${store}: ${said}`;
  return description.slice(0, MAX_DESCRIPTION_LENGTH);
}

/** The message that records a scanned receipt as an expense, in `currency` (the person's base). */
export function scannedReceiptMessage(receipt: ScannedReceipt, currency: string): string {
  return [
    "Registrá como gasto el ticket que escaneé, con estos datos exactos:",
    // A plain decimal number: 12345.67, never 12.345,67.
    `Monto: ${receipt.totalAmount.toFixed(2)} ${currency}`,
    `Categoría: ${CATEGORY}`,
    `Descripción: ${descriptionOf(receipt)}`,
    `Fecha: ${receipt.ticketDate.trim()}`,
  ].join("\n");
}
