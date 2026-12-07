import { describe, expect, it } from 'vitest';
import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';
import { otherCurrencies, quickCurrencies, selectCurrency } from './currency-options';
import type { MoneyInputState } from '@/lib/currency/money-input';

describe('quickCurrencies', () => {
  it('offers the base currency first and then USD', () => {
    expect(quickCurrencies('ARS')).toEqual(['ARS', 'USD']);
    expect(quickCurrencies('EUR')).toEqual(['EUR', 'USD']);
  });

  it('offers ARS next to USD when USD is the base currency', () => {
    expect(quickCurrencies('USD')).toEqual(['USD', 'ARS']);
  });
});

describe('otherCurrencies', () => {
  it('lists every other supported currency for "Otra"', () => {
    const others = otherCurrencies('ARS');
    expect(others).not.toContain('ARS');
    expect(others).not.toContain('USD');
    expect(others).toHaveLength(SUPPORTED_CURRENCIES.length - 2);
    expect(others).toEqual(expect.arrayContaining(['EUR', 'BRL', 'CNY']));
  });
});

describe('selectCurrency', () => {
  const filled: MoneyInputState = { amount: '100', currency: 'USD', rate: '1200', rateSource: 'manual' };

  it('stores the base currency as null and clears the rate', () => {
    expect(selectCurrency(filled, 'ARS', 'ARS')).toEqual({
      amount: '100',
      currency: null,
      rate: '',
      rateSource: 'auto',
    });
  });

  it('keeps a foreign currency and asks for a fresh automatic rate', () => {
    expect(selectCurrency({ ...filled, currency: null }, 'EUR', 'ARS')).toEqual({
      amount: '100',
      currency: 'EUR',
      rate: '',
      rateSource: 'auto',
    });
  });
});
