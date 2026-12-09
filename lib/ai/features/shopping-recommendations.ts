import "server-only";
import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { NeedPrediction, PredictionConfidence, Urgency } from "@/lib/shopping-predictions";
import type { DataQuality } from "@/lib/shopping-stats";
import { dataBlock } from "../data-block";
import { runFeature } from "./feature-ai";
import type { FeatureCall, FeatureDeps, FeatureFailure, FeatureTool } from "./feature-ai";
import { fallbackNotice, standInNotice } from "./notices";

// The shopping recommendations: the app chooses the products and their numbers from the
// person's receipts (lib/shopping-predictions.ts); the model only writes why, in one tool
// whose arguments zod checks. Without an answer of the model, the app writes the reasons.

/** The model writes the reasons of these many at most: the rest get the app's. */
export const MAX_PRODUCTS_FOR_MODEL = 40;
/** Of a name, what the model reads. */
const MAX_NAME_LENGTH = 120;
/** What the old Gemini gateway gave it, within the 60 s of its route. */
const TIME_BUDGET_MS = 40_000;
const FREQUENCY = "Mensual";

export interface ShoppingRecommendation {
  product_name: string;
  suggested_quantity: number;
  estimated_price: number;
  frequency: string;
  reason: string;
  evidence_ticket_ids: string[];
  confidence: PredictionConfidence;
  urgency: Urgency;
  days_until_expected: number | null;
  category: string;
}

/** As components/smartpocket/shopping-recommendations.tsx reads it. */
export interface ShoppingResponse {
  recommendations: ShoppingRecommendation[];
  insights: string;
  data_note: string;
  message?: string;
  total_estimated: number;
  /** Why their own AI did not write the reasons, when it could not: see ./notices. */
  notice?: string;
}

const writtenSchema = z.strictObject({
  reasons: z
    .array(
      z.strictObject({
        id: z.string().max(10).describe("The id of the product, as the list gives it."),
        reason: z.string().min(1).max(400),
      }),
    )
    .max(MAX_PRODUCTS_FOR_MODEL),
  insights: z.string().max(600),
  data_note: z.string().max(600),
});

export type WrittenReasons = z.infer<typeof writtenSchema>;

export const SHOPPING_TOOL: FeatureTool<WrittenReasons> = {
  name: "write_reasons",
  description: "Writes why each product of the list is recommended.",
  schema: writtenSchema,
};

const SYSTEM = `Sos un asistente de compras de una app de finanzas personales de Argentina. El sistema ya eligió, con el historial real de la persona, los productos que le conviene comprar este mes: vienen en <products>, cada uno con su id. Tu único trabajo es escribir por qué. Llamá a la herramienta ${SHOPPING_TOOL.name} una sola vez. No escribas texto.

- reasons: para cada producto, su id tal como viene y una razón específica y humana, en español rioplatense, que cite sus métricas: los días desde la última compra (days_since_last), cada cuántos días lo compra (avg_gap_days), cuándo le toca (days_until_expected; negativo es que está atrasado), las compras de los últimos 90 días y la confianza. No copies rationale_key: decilo en lenguaje natural. Por ejemplo: "Hace 45 días que no lo comprás y tu ciclo es cada 30. Estás atrasado 15 días, te toca reponer." o "Compraste este producto una vez hace 60 días. No hay un patrón claro todavía." Nada de frases genéricas sin números, como "Es un producto esencial".
- No agregues productos ni ids. Las cantidades y los precios los pone el sistema: no los escribas.
- insights: dos o tres oraciones sobre patrones que se ven en la lista.
- data_note: una nota honesta sobre los datos, según la calidad y la nota que vienen en <data>.

Usá solo los números que vienen en los datos: no inventes ninguno.`;

export interface ShoppingInput {
  /** One for each request. */
  useId: string;
  /** What the app chose, in its order. */
  predictions: readonly NeedPrediction[];
  dataQuality: DataQuality;
  dataNote: string;
  signal: AbortSignal;
}

/** The id that the model reads and writes of the product in that place. */
function idOf(index: number): string {
  return `p${index + 1}`;
}

export function shoppingCallOf({
  useId,
  predictions,
  dataQuality,
  dataNote,
  signal,
}: ShoppingInput): FeatureCall<WrittenReasons> {
  const products = predictions.slice(0, MAX_PRODUCTS_FOR_MODEL).map(({ product, ...need }, index) => ({
    id: idOf(index),
    name: product.display_name.slice(0, MAX_NAME_LENGTH),
    category: product.category,
    purchases_90d: product.purchases_90d,
    days_since_last: product.days_since_last,
    avg_gap_days: product.avg_gap_days,
    urgency: need.urgency,
    days_until_expected: need.days_until_expected,
    confidence: need.confidence,
    rationale_key: need.rationale_key,
  }));
  const text = dataBlock("data", { quality: dataQuality, note: dataNote }) + dataBlock("products", products);
  return {
    kind: "shopping_recommendations",
    useId,
    photos: false,
    system: SYSTEM,
    messages: [{ role: "user", content: [{ type: "text", text }] }],
    tool: SHOPPING_TOOL,
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIME_BUDGET_MS)]),
  };
}

/** What the app says of a product when the model said nothing of it. */
export function fallbackReasonOf({ product, urgency, days_until_expected, confidence }: NeedPrediction): string {
  const gap = product.avg_gap_days ?? "?";
  if (urgency === "overdue" && days_until_expected !== null) {
    return `Hace ${product.days_since_last} días que no lo comprás y tu ciclo es cada ${gap}. Estás atrasado ${Math.abs(days_until_expected)} días, te toca reponer.`;
  }
  if (urgency === "due_soon" && days_until_expected !== null) {
    return `Comprás cada ${gap} días. Ya pasaron ${product.days_since_last}, te toca en ${days_until_expected}.`;
  }
  if (urgency === "scheduled" && days_until_expected !== null) {
    return `Tu próximo ciclo de compra es en ${days_until_expected} días. Te lo incluyo igual por si querés anticipar.`;
  }
  return `Compraste este producto una vez hace ${product.days_since_last} días. No hay patrón claro todavía${
    confidence === "low" ? ", te lo sugiero con baja confianza" : ""
  }.`;
}

/**
 * Every product that the app chose, with its numbers and its tickets, and the reason that the
 * model wrote of it, or the app's. Nothing of the model is a number.
 */
export function recommendationsOf(
  predictions: readonly NeedPrediction[],
  written: WrittenReasons | null,
  dataNote: string,
): ShoppingResponse {
  const reasons = new Map<string, string>();
  for (const { id, reason } of written?.reasons ?? []) {
    const text = reason.trim();
    if (text !== "" && !reasons.has(id)) reasons.set(id, text);
  }
  const recommendations = predictions.map(
    (prediction, index): ShoppingRecommendation => ({
      product_name: prediction.product.display_name,
      suggested_quantity: prediction.expected_quantity,
      estimated_price: prediction.expected_unit_price,
      frequency: FREQUENCY,
      reason: reasons.get(idOf(index)) ?? fallbackReasonOf(prediction),
      evidence_ticket_ids: prediction.product.ticket_ids,
      confidence: prediction.confidence,
      urgency: prediction.urgency,
      days_until_expected: prediction.days_until_expected,
      category: prediction.product.category,
    }),
  );
  const note = written?.data_note.trim() ?? "";
  return {
    recommendations,
    insights: written?.insights.trim() ?? "",
    data_note: note !== "" ? note : dataNote,
    total_estimated: recommendations.reduce(
      (sum, { estimated_price, suggested_quantity }) => sum + estimated_price * suggested_quantity,
      0,
    ),
  };
}

/**
 * Refused only when the person may not use an AI. When the model was called and did not
 * answer as asked, the reasons are the app's, as before.
 */
function withNotice(response: ShoppingResponse, notice: string | null): ShoppingResponse {
  return notice === null ? response : { ...response, notice };
}

export async function recommendShopping(
  deps: FeatureDeps,
  input: ShoppingInput,
): Promise<Result<ShoppingResponse, FeatureFailure>> {
  const done = await runFeature(deps, shoppingCallOf(input));
  if (done.ok) {
    const written = recommendationsOf(input.predictions, done.value.value, input.dataNote);
    return ok(withNotice(written, standInNotice(done.value.ownKeyFailure)));
  }
  if (done.error.called) {
    return ok(withNotice(recommendationsOf(input.predictions, null, input.dataNote), fallbackNotice(done.error)));
  }
  return err(done.error);
}
