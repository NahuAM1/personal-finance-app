import { describe, expect, it } from 'vitest';
import { parseVoiceTransaction } from './voice';

describe('parseVoiceTransaction', () => {
  const expense = {
    type: 'expense',
    amount: 1500,
    category: 'Compras',
    description: 'Coto',
  };

  it('reads the JSON the transcription API returns inside a ```json fence', () => {
    const raw = '```json\n' + JSON.stringify(expense) + '\n```';
    expect(parseVoiceTransaction(raw)).toEqual(expense);
  });

  it('reads a plain fence and a bare JSON string', () => {
    expect(parseVoiceTransaction('```' + JSON.stringify(expense) + '```')).toEqual(expense);
    expect(parseVoiceTransaction(JSON.stringify(expense))).toEqual(expense);
  });

  it('keeps the detected currency', () => {
    const income = { type: 'income', amount: 200, category: 'Freelance', description: 'Diseño', currency: 'USD' };
    expect(parseVoiceTransaction(JSON.stringify(income))).toEqual(income);
  });

  it('accepts an already parsed object and a numeric string amount', () => {
    expect(parseVoiceTransaction({ ...expense, amount: '1500' })).toEqual(expense);
  });

  it('returns null for text that is not JSON', () => {
    expect(parseVoiceTransaction('No entendí el mensaje')).toBeNull();
  });

  it('returns null when the type is not income or expense, or the amount is not a number', () => {
    expect(parseVoiceTransaction(JSON.stringify({ ...expense, type: 'credit' }))).toBeNull();
    expect(parseVoiceTransaction(JSON.stringify({ ...expense, amount: 'mucho' }))).toBeNull();
    expect(parseVoiceTransaction(JSON.stringify({ ...expense, category: undefined }))).toBeNull();
  });
});
