import { describe, expect, it } from 'vitest';
import { describeDue, formatRelativeDay, formatShortDate, periodShortLabel } from '@/lib/dashboard/dates';

const REF = new Date(2026, 11, 7, 15, 30); // 7 December 2026, afternoon

describe('formatShortDate', () => {
  it('formats a date of the reference year as day and short month', () => {
    expect(formatShortDate('2026-12-05', REF)).toBe('5 dic');
    expect(formatShortDate('2026-09-18', REF)).toBe('18 sep');
  });

  it('adds the year when the date belongs to another year', () => {
    expect(formatShortDate('2025-01-31', REF)).toBe('31 ene 2025');
  });

  it('accepts full ISO timestamps by reading only the calendar date', () => {
    expect(formatShortDate('2026-03-02T23:59:00Z', REF)).toBe('2 mar');
  });
});

describe('formatRelativeDay', () => {
  it('says "Hoy" for the reference day', () => {
    expect(formatRelativeDay('2026-12-07', REF)).toBe('Hoy');
  });

  it('says "Ayer" for the day before, also across a month boundary', () => {
    expect(formatRelativeDay('2026-12-06', REF)).toBe('Ayer');
    expect(formatRelativeDay('2026-11-30', new Date(2026, 11, 1))).toBe('Ayer');
  });

  it('falls back to the short date for older days', () => {
    expect(formatRelativeDay('2026-12-05', REF)).toBe('5 dic');
  });
});

describe('describeDue', () => {
  it('marks a due date before today as overdue', () => {
    expect(describeDue('2026-11-29', REF)).toEqual({ text: 'Venció 29 nov', tone: 'overdue' });
  });

  it('says "Vence hoy" when the due date is today', () => {
    expect(describeDue('2026-12-07', REF)).toEqual({ text: 'Vence hoy', tone: 'soon' });
  });

  it('flags the next three days as soon', () => {
    expect(describeDue('2026-12-10', REF)).toEqual({ text: 'Vence 10 dic', tone: 'soon' });
  });

  it('keeps later due dates neutral', () => {
    expect(describeDue('2026-12-11', REF)).toEqual({ text: 'Vence 11 dic', tone: 'normal' });
  });
});

describe('periodShortLabel', () => {
  it('shows only the capitalized short month for the reference year', () => {
    expect(periodShortLabel(11, 2026, REF)).toBe('Dic');
  });

  it('adds the year for other years', () => {
    expect(periodShortLabel(0, 2025, REF)).toBe('Ene 2025');
  });
});
