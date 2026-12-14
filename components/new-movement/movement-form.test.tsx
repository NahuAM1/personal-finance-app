import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MovementForm } from './movement-form';

// The "Nuevo movimiento" form, as the server renders it. The rate field reads the currency
// context; with the base currency it renders nothing, so it is left out here.
vi.mock('@/components/currency/rate-input', () => ({ RateInput: () => null }));

type FormProps = ComponentProps<typeof MovementForm>;

function props(overrides: Partial<FormProps> = {}): FormProps {
  return {
    kind: 'expense',
    money: { amount: '1250.5', currency: null, rate: '', rateSource: 'auto' },
    category: 'Comida',
    description: 'Almuerzo',
    categories: ['Comida', 'Otros'],
    date: { value: '2026-12-13', onChange: vi.fn() },
    baseCurrency: 'ARS',
    onMoneyChange: vi.fn(),
    onCategoryChange: vi.fn(),
    onDescriptionChange: vi.fn(),
    locked: false,
    reconverting: false,
    autoFetchRate: true,
    errors: {},
    submitLabel: 'Guardar',
    submitting: false,
    onSubmit: vi.fn(),
    ...overrides,
  };
}

/** The opening tag of the input with that name. */
function inputTag(html: string, name: string): string {
  const tag = html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`));
  if (!tag) throw new Error(`No input named ${name}`);
  return tag[0];
}

describe('MovementForm amount', () => {
  it('is typed with the phone keyboard: a decimal text field, not read-only, and no keypad on screen', () => {
    const html = renderToStaticMarkup(<MovementForm {...props()} />);
    const amount = inputTag(html, 'expense-amount');

    expect(amount).toContain('type="text"');
    expect(amount).toContain('inputMode="decimal"');
    expect(amount).toContain('value="1250.5"');
    expect(amount).not.toContain('readonly');
    expect(html).not.toContain('Teclado numérico');
  });

  it('stays disabled while the movement is locked', () => {
    const html = renderToStaticMarkup(<MovementForm {...props({ locked: true })} />);
    expect(inputTag(html, 'expense-amount')).toContain('disabled=""');
  });
});

describe('MovementForm date', () => {
  it('lets the person pick the day of a new movement', () => {
    const html = renderToStaticMarkup(<MovementForm {...props({ date: { value: '2026-12-10', onChange: vi.fn() } })} />);
    const date = inputTag(html, 'expense-date');

    expect(date).toContain('type="date"');
    expect(date).toContain('value="2026-12-10"');
    expect(date).not.toContain('readonly');
    expect(date).not.toContain('disabled=""');
  });

  it('keeps the date locked when the movement cannot change', () => {
    const html = renderToStaticMarkup(<MovementForm {...props({ locked: true })} />);
    expect(inputTag(html, 'expense-date')).toContain('disabled=""');
  });
});
