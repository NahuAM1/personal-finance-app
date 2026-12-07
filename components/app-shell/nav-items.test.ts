import { describe, expect, it } from 'vitest';
import { bottomNavOwner, parentTab, resolveStoredTab } from './nav-items';

describe('bottomNavOwner', () => {
  it('highlights "Más" for the modules opened from it', () => {
    expect(bottomNavOwner('growth')).toBe('more');
    expect(bottomNavOwner('servicios')).toBe('more');
    expect(bottomNavOwner('trips')).toBe('more');
  });

  it('highlights "Movimientos" while adding a movement', () => {
    expect(bottomNavOwner('expenses')).toBe('history');
  });

  it('highlights the tab itself for the four bottom destinations', () => {
    expect(bottomNavOwner('dashboard')).toBe('dashboard');
    expect(bottomNavOwner('installments')).toBe('installments');
  });
});

describe('parentTab', () => {
  it('goes back to "Más" from its modules and has no parent for top destinations', () => {
    expect(parentTab('trips')).toBe('more');
    expect(parentTab('dashboard')).toBeNull();
  });
});

describe('resolveStoredTab', () => {
  it('keeps a valid stored tab, including the new "more" screen', () => {
    expect(resolveStoredTab('history')).toBe('history');
    expect(resolveStoredTab('more')).toBe('more');
  });

  it('migrates tab names saved by older versions', () => {
    expect(resolveStoredTab('credit')).toBe('installments');
    expect(resolveStoredTab('investments')).toBe('growth');
  });

  it('falls back to Inicio for missing or unknown values', () => {
    expect(resolveStoredTab(null)).toBe('dashboard');
    expect(resolveStoredTab('nope')).toBe('dashboard');
  });
});
