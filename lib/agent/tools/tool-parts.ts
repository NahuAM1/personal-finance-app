import { z } from "zod";
import { err } from "@/lib/result";
import type { Failure } from "@/lib/result";
import type { ToolError } from "@/lib/ai/agent-tool";
import { expenseCategories, incomeCategories } from "@/public/constants";

// What the finance tools share: ids, categories and the answers that refuse.

export const recordIdSchema = z.string().max(64);

/** Accents and case do not tell two categories apart: "tecnologia" is "Tecnología". */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase();
}

export function categoriesOf(type: "income" | "expense"): readonly string[] {
  return type === "income" ? incomeCategories : expenseCategories;
}

/** The category of the app that the model named, written as the app writes it. */
export function categoryOf(type: "income" | "expense", said: string): string | null {
  const wanted = plain(said);
  return categoriesOf(type).find((category) => plain(category) === wanted) ?? null;
}

export const categorySchema = z
  .string()
  .max(100)
  .describe(
    `Expenses: ${expenseCategories.join(", ")}. Incomes: ${incomeCategories.join(", ")}. Otros when none fits.`,
  );

export function wrongCategory(type: "income" | "expense"): Failure<ToolError> {
  return err({
    code: "invalid_input",
    message: `Categoría inválida. Las de ${type === "income" ? "ingresos" : "gastos"}: ${categoriesOf(type).join(", ")}.`,
  });
}

/** The storage did not answer: in Spanish, as every message of the tools. */
export function unavailable(): Failure<ToolError> {
  return err({ code: "unavailable", message: "No se pudo leer ni guardar ahora. No cambió nada." });
}

export function notFound(what: string): Failure<ToolError> {
  return err({ code: "not_found", message: `No hay ${what} con ese id. Tomá el id del contexto o de una búsqueda.` });
}
