import { describe, expect, it } from 'vitest';
import { normalizeNumericInput } from './numeric-input';

describe('normalizeNumericInput', () => {
  it('turns the comma from the Spanish mobile keyboard into the decimal point the app expects', () => {
    expect(normalizeNumericInput('108,8')).toBe('108.8');
  });

  it('keeps a value that already uses a decimal point', () => {
    expect(normalizeNumericInput('108.8')).toBe('108.8');
  });

  it('only lets numbers through', () => {
    expect(normalizeNumericInput('12a3')).toBe('123');
    expect(normalizeNumericInput('$ 1 000')).toBe('1000');
    expect(normalizeNumericInput('-50')).toBe('50');
  });

  it('ignores a second decimal separator typed after the first one', () => {
    expect(normalizeNumericInput('108.8,')).toBe('108.8');
    expect(normalizeNumericInput('108,8.')).toBe('108.8');
  });

  it('reads the last separator as the decimal one when a formatted amount is pasted', () => {
    expect(normalizeNumericInput('1.254,50')).toBe('1254.50');
    expect(normalizeNumericInput('1,254.50')).toBe('1254.50');
  });

  it('adds a leading zero when the value starts with the separator', () => {
    expect(normalizeNumericInput(',5')).toBe('0.5');
  });

  it('returns an empty string for an empty value', () => {
    expect(normalizeNumericInput('')).toBe('');
  });

  it('drops every separator for whole-number fields', () => {
    expect(normalizeNumericInput('12,5', { decimals: false })).toBe('125');
  });

  it('keeps a leading minus sign only when negatives are allowed', () => {
    expect(normalizeNumericInput('-12,5', { allowNegative: true })).toBe('-12.5');
  });
});
