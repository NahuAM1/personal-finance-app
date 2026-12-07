import { describe, expect, it } from 'vitest';
import { MAX_INTEGER_DIGITS, applyKeypadKey, formatAmountDisplay } from './keypad';

describe('applyKeypadKey', () => {
  it('appends digits to the amount', () => {
    expect(applyKeypadKey('', '1')).toBe('1');
    expect(applyKeypadKey('1', '8')).toBe('18');
    expect(applyKeypadKey('1845', '0')).toBe('18450');
  });

  it('replaces a lone leading zero instead of stacking zeros', () => {
    expect(applyKeypadKey('0', '5')).toBe('5');
    expect(applyKeypadKey('0', '0')).toBe('0');
    expect(applyKeypadKey('', '0')).toBe('0');
  });

  it('stores the comma as the decimal point the app parses', () => {
    expect(applyKeypadKey('18', ',')).toBe('18.');
    expect(applyKeypadKey('18.', '5')).toBe('18.5');
  });

  it('starts with 0 when the comma is the first key', () => {
    expect(applyKeypadKey('', ',')).toBe('0.');
  });

  it('accepts a single comma', () => {
    expect(applyKeypadKey('18.5', ',')).toBe('18.5');
    expect(applyKeypadKey('18.', ',')).toBe('18.');
  });

  it('keeps at most two decimals', () => {
    expect(applyKeypadKey('18.50', '1')).toBe('18.50');
    expect(applyKeypadKey('0.05', '9')).toBe('0.05');
  });

  it('allows zeros after the comma', () => {
    expect(applyKeypadKey('0.', '0')).toBe('0.0');
    expect(applyKeypadKey('0.0', '5')).toBe('0.05');
  });

  it('removes the last character with backspace', () => {
    expect(applyKeypadKey('18.5', 'backspace')).toBe('18.');
    expect(applyKeypadKey('18.', 'backspace')).toBe('18');
    expect(applyKeypadKey('1', 'backspace')).toBe('');
    expect(applyKeypadKey('', 'backspace')).toBe('');
  });

  it(`stops adding integer digits after ${MAX_INTEGER_DIGITS}`, () => {
    const full = '9'.repeat(MAX_INTEGER_DIGITS);
    expect(applyKeypadKey(full, '9')).toBe(full);
    expect(applyKeypadKey(full, ',')).toBe(`${full}.`);
    expect(applyKeypadKey(`${full}.`, '5')).toBe(`${full}.5`);
  });

  it('accepts an amount stored with a comma (filled by voice or pasted)', () => {
    expect(applyKeypadKey('18,5', '0')).toBe('18.50');
  });
});

describe('formatAmountDisplay', () => {
  it('shows the amount the es-AR way: dot for thousands, comma for decimals', () => {
    expect(formatAmountDisplay('18450')).toBe('18.450');
    expect(formatAmountDisplay('18450.5')).toBe('18.450,5');
    expect(formatAmountDisplay('1234567.89')).toBe('1.234.567,89');
  });

  it('keeps a comma that was just typed so the user sees it', () => {
    expect(formatAmountDisplay('18450.')).toBe('18.450,');
    expect(formatAmountDisplay('0.0')).toBe('0,0');
  });

  it('leaves short amounts and an empty amount as they are', () => {
    expect(formatAmountDisplay('950')).toBe('950');
    expect(formatAmountDisplay('')).toBe('');
  });

  it('formats an amount that already uses a comma', () => {
    expect(formatAmountDisplay('1500,25')).toBe('1.500,25');
  });
});
