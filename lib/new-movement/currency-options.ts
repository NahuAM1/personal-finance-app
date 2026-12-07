import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';
import type { MoneyInputState } from '@/lib/currency/money-input';

/** The two currency pills of the sheet: the base currency first, then USD (or ARS when USD is the base). */
export function quickCurrencies(base: string): string[] {
  return [base, 'USD', 'ARS'].filter((code, index, all) => all.indexOf(code) === index).slice(0, 2);
}

/** Every other supported currency, offered behind the "Otra" pill. */
export function otherCurrencies(base: string): string[] {
  const quick = quickCurrencies(base);
  return SUPPORTED_CURRENCIES.filter((code) => !quick.includes(code));
}

/**
 * Changes the currency of a money input the same way AmountWithCurrencyInput does: the base
 * currency is stored as null and the rate is cleared so it is looked up again.
 */
export function selectCurrency(state: MoneyInputState, next: string, base: string): MoneyInputState {
  return {
    ...state,
    currency: next === base ? null : next,
    rate: '',
    rateSource: 'auto',
  };
}
