import { describe, expect, it } from 'vitest';
import { buildMovementUpdate, canEditMovement, lockForLinks, type MovementChanges } from './movement-edit';

const MONEY = {
  amount: 1500,
  original_amount: 1500,
  currency: 'ARS',
  exchange_rate: 1,
  rate_source: 'auto' as const,
  base_currency: 'ARS',
};

const CHANGES: MovementChanges = {
  type: 'expense',
  category: 'Comida',
  description: 'Almuerzo',
  date: '2026-12-05',
  money: MONEY,
};

describe('canEditMovement', () => {
  it('lets the user edit incomes and expenses', () => {
    expect(canEditMovement({ type: 'income' })).toBe(true);
    expect(canEditMovement({ type: 'expense' })).toBe(true);
  });

  it('keeps card installment payments out: they are undone from Cuotas', () => {
    expect(canEditMovement({ type: 'credit' })).toBe(false);
  });
});

describe('lockForLinks', () => {
  it('locks nothing for a movement with no links', () => {
    expect(lockForLinks([])).toBeNull();
  });

  it('names the module where the amount must be changed', () => {
    expect(lockForLinks(['loan-payment'])?.reason).toBe(
      'Este movimiento es un pago de préstamo: el monto, la fecha y el tipo se cambian desde Cuotas.'
    );
    expect(lockForLinks(['service'])?.reason).toContain('desde Servicios');
    expect(lockForLinks(['investment'])?.reason).toContain('desde Inversiones');
    expect(lockForLinks(['trip-expense'])?.reason).toContain('desde Viajes');
  });
});

describe('buildMovementUpdate', () => {
  it('saves every field of an unlinked movement', () => {
    expect(buildMovementUpdate(CHANGES, null)).toEqual({
      type: 'expense',
      category: 'Comida',
      description: 'Almuerzo',
      date: '2026-12-05',
      ...MONEY,
    });
  });

  it('saves only the category and description of a linked movement', () => {
    expect(buildMovementUpdate(CHANGES, { reason: 'x' })).toEqual({ category: 'Comida', description: 'Almuerzo' });
  });

  it('trims the description and rejects an empty one', () => {
    expect(buildMovementUpdate({ ...CHANGES, description: '  Cena  ' }, null).description).toBe('Cena');
    expect(() => buildMovementUpdate({ ...CHANGES, description: '   ' }, null)).toThrow('Ingresá una descripción.');
  });

  it('rejects an invalid date', () => {
    expect(() => buildMovementUpdate({ ...CHANGES, date: '05/12/2026' }, null)).toThrow('Ingresá una fecha válida.');
  });
});

describe('buildMovementUpdate edge cases', () => {
  it('rejects a calendar date that does not exist', () => {
    expect(() => buildMovementUpdate({ ...CHANGES, date: '2026-02-31' }, null)).toThrow('Ingresá una fecha válida.');
  });

  it('keeps the stored base amount when the original amount, currency and rate did not change', () => {
    const current = { amount: 1499.99, original_amount: 1500, currency: 'ARS', exchange_rate: 1 };
    expect(buildMovementUpdate(CHANGES, null, current).amount).toBe(1499.99);
  });

  it('uses the new base amount when the money changed', () => {
    const current = { amount: 1000, original_amount: 1000, currency: 'ARS', exchange_rate: 1 };
    expect(buildMovementUpdate(CHANGES, null, current).amount).toBe(1500);
  });
});
