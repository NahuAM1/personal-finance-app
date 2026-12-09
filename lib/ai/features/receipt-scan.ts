import "server-only";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import { formatCategories, ticketItemCategories } from "@/public/constants";
import { PhotoPart, isPhotoMediaType } from "../chat-message";
import type { PhotoMediaType } from "../chat-message";
import { dataBlock } from "../data-block";
import { matchCategory } from "./category-match";
import { runFeature } from "./feature-ai";
import type { FeatureCall, FeatureDeps, FeatureDone, FeatureFailure, FeatureTool } from "./feature-ai";
import { isLocalDate, localDateOf } from "@/lib/dates/local-time";

// The receipt scan: the model reads the photo of a receipt and answers with the arguments of
// one tool, which zod checks. It does not invent amounts: what it cannot read, it leaves out.

/** The scanner compresses larger photos in the browser. */
export const MAX_RECEIPT_PHOTO_BYTES = 5 * 1024 * 1024;
/** What the old Gemini gateway gave it, within the 60 s of its route. */
const TIME_BUDGET_MS = 50_000;
const OTHER_CATEGORY = "Otros";

export interface PhotoProblem {
  code: "no_photo" | "photo_too_large" | "unsupported_photo";
}

export interface ReceiptPhoto {
  bytes: Uint8Array;
  mediaType: PhotoMediaType;
}

/** A browser that sends no type sends the JPEG of its camera. */
const UNTYPED_PHOTO: PhotoMediaType = "image/jpeg";

/**
 * The photo of a receipt, as the form brings it, with the type that the browser gave it: one
 * of the types that every provider reads.
 */
export async function readReceiptPhoto(
  image: FormDataEntryValue | null,
): Promise<Result<ReceiptPhoto, PhotoProblem>> {
  if (!(image instanceof Blob) || image.size === 0) return err({ code: "no_photo" });
  if (image.size > MAX_RECEIPT_PHOTO_BYTES) return err({ code: "photo_too_large" });
  const mediaType = image.type || UNTYPED_PHOTO;
  if (!isPhotoMediaType(mediaType)) return err({ code: "unsupported_photo" });
  return ok({ bytes: new Uint8Array(await image.arrayBuffer()), mediaType });
}

const EXTENSIONS: { readonly [type in PhotoMediaType]: string } = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** The extension of its file in the storage of the receipts. */
export function photoExtensionOf(mediaType: PhotoMediaType): string {
  return EXTENSIONS[mediaType];
}

const MOST_MONEY = 1_000_000_000_000;
const money = z.number().min(0).max(MOST_MONEY);
/** A discount takes off: its line has negative amounts. */
const lineMoney = z.number().min(-MOST_MONEY).max(MOST_MONEY);
/** What the scan stored before it had a tool: none, or 0, is one. */
const DEFAULT_QUANTITY = 1;

const itemSchema = z.strictObject({
  product_name: z.string().min(1).max(200).describe("As the receipt writes it."),
  quantity: z.number().min(-100_000).max(100_000).optional(),
  unit_price: lineMoney,
  total_price: lineMoney,
  category: z.string().max(60),
});

const receiptSchema = z.strictObject({
  store_name: z.string().max(200).describe("Empty when it cannot be read."),
  ticket_date: z.string().refine(isLocalDate).describe("YYYY-MM-DD"),
  items: z.array(itemSchema).max(300),
  total: money,
  summary: z.string().max(120),
});

/** What the model wrote. */
type ReadReceipt = z.infer<typeof receiptSchema>;
type ScannedItem = Omit<ReadReceipt["items"][number], "quantity"> & { quantity: number };

export interface ScannedReceipt extends Omit<ReadReceipt, "items"> {
  items: ScannedItem[];
}

export const RECEIPT_TOOL: FeatureTool<ReadReceipt> = {
  name: "record_receipt",
  description: "Records what the receipt in the photo says.",
  schema: receiptSchema,
};

const SYSTEM = `Sos un experto en leer tickets de compra de Argentina. La persona manda la foto de un ticket. Leela y llamá a la herramienta ${RECEIPT_TOOL.name} una sola vez con lo que dice el ticket. No escribas texto.

- store_name: el nombre del comercio. Si no se lee, dejalo vacío.
- ticket_date: la fecha del ticket, en formato YYYY-MM-DD. Si no se lee, usá la fecha de hoy, que viene en <today>.
- items: cada producto con su cantidad, su precio unitario y su precio total, tal como figuran en el ticket. No agregues productos que no estén. Un descuento es una línea más, con importes negativos.
- category: una de ${formatCategories(ticketItemCategories)}. Si ninguna encaja, "${OTHER_CATEGORY}".
- total: el total que figura en el ticket.
- summary: un resumen corto y natural de la compra, sin listar los productos, de 60 caracteres como máximo. Por ejemplo: "Compra semanal de alimentos y limpieza", "Bebidas y snacks".

Los importes son números con punto decimal, sin símbolo de moneda ni separador de miles. No inventes importes: si no se lee el precio de un producto, dejalo afuera.`;

export interface ReceiptScanInput {
  /** The id of the ticket that it becomes: one for each scan. */
  useId: string;
  /** See `readReceiptPhoto`. */
  photo: ReceiptPhoto;
  now: Date;
  signal: AbortSignal;
}

export function receiptCallOf({ useId, photo, now, signal }: ReceiptScanInput): FeatureCall<ReadReceipt> {
  return {
    kind: "receipt_scan",
    useId,
    photos: true,
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [{ type: "text", text: `${dataBlock("today", localDateOf(now))}Esta es la foto del ticket.` }],
        photos: [new PhotoPart(photo.bytes, photo.mediaType)],
      },
    ],
    tool: RECEIPT_TOOL,
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIME_BUDGET_MS)]),
  };
}

/** A category of the app for each item, which the model may not write, and a quantity. */
function withDefaults(receipt: ReadReceipt): ScannedReceipt {
  return {
    ...receipt,
    items: receipt.items.map((item) => ({
      ...item,
      quantity: item.quantity || DEFAULT_QUANTITY,
      category: matchCategory(item.category, ticketItemCategories) ?? OTHER_CATEGORY,
    })),
  };
}

export async function scanReceipt(
  deps: FeatureDeps,
  input: ReceiptScanInput,
): Promise<Result<FeatureDone<ScannedReceipt>, FeatureFailure>> {
  const done = await runFeature(deps, receiptCallOf(input));
  if (!done.ok) return done;
  return ok({ ...done.value, value: withDefaults(done.value.value) });
}
