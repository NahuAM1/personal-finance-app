import { describe, expect, it } from 'vitest';
import { formatMoney } from './format';
import { wrapAfterCurrencyCode } from './money-label';

describe('wrapAfterCurrencyCode', () => {
  it('lets a formatted amount wrap after the currency code instead of between digits', () => {
    expect(wrapAfterCurrencyCode(formatMoney(2405504, 'ARS'))).toBe('ARS 2.405.504,00');
  });

  it('keeps a negative amount as it is formatted', () => {
    expect(wrapAfterCurrencyCode(formatMoney(-1234.5, 'ARS'))).toBe('-ARS 1.234,50');
  });

  it('leaves a hidden amount unchanged', () => {
    expect(wrapAfterCurrencyCode('USD ****')).toBe('USD ****');
  });
});
