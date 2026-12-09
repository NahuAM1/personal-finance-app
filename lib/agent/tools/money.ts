import { z } from "zod";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { ToolError } from "@/lib/ai/agent-tool";
import { SUPPORTED_CURRENCIES } from "@/lib/currency/currencies";
import type { ArsRateTypeValue } from "@/lib/currency/currencies";
import { buildMoneyFields } from "@/lib/currency/money";
import type { MoneyFields } from "@/lib/currency/money";
import type { FinanceSettings } from "./finance-ports";

// The money of what the agent writes, as the forms write it: an amount in another currency is
// converted at the rate of its date (lib/currency/resolve-money), and nothing is saved without
// a rate.

export interface RateFailure {
  code: "unavailable";
}

/** Units of `to` for one of `from` on a date, as `lib/exchange-rates/service` gives them. */
export interface RateSource {
  rate(from: string, to: string, date: string, type: ArsRateTypeValue): Promise<Result<number, RateFailure>>;
}

/** The most that one movement may be, in any currency: more is a mistake. */
const MAX_AMOUNT = 1e12;

export const amountSchema = z
  .number()
  .positive()
  .max(MAX_AMOUNT)
  .describe("As the person said it, in its currency. The app converts it.");

export const currencySchema = z
  .enum(SUPPORTED_CURRENCIES)
  .describe("ISO code. Leave it out for the base currency of the person.");

export interface MoneyInput {
  amount: number;
  currency: string | null;
  date: string;
}

/** The money fields of an amount, in the base currency of the person at the rate of its date. */
export async function moneyOf(
  rates: RateSource,
  { baseCurrency, rateType }: FinanceSettings,
  { amount, currency, date }: MoneyInput,
): Promise<Result<MoneyFields, ToolError>> {
  const from = currency ?? baseCurrency;
  if (from === baseCurrency) {
    return ok(buildMoneyFields({ originalAmount: amount, currency: from, base: baseCurrency, rate: 1 }));
  }
  try {
    const rate = await rates.rate(from, baseCurrency, date, rateType);
    if (!rate.ok) {
      return err({ code: "unavailable", message: `No hay cotización de ${from} para el ${date}. No se guardó nada.` });
    }
    return ok(buildMoneyFields({ originalAmount: amount, currency: from, base: baseCurrency, rate: rate.value }));
  } catch {
    return err({ code: "unavailable", message: `No hay cotización de ${from} para el ${date}. No se guardó nada.` });
  }
}
