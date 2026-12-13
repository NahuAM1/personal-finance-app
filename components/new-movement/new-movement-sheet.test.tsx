import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { FormProvider } from '@/contexts/form-context';
import type { Transaction } from '@/types/database';
import { NewMovementSheet } from './new-movement-sheet';

// The "Nuevo movimiento" sheet on a phone, as the server renders it. The dialog portal renders
// nothing on the server, so the dialog parts render their children in place.

vi.mock('@/components/ui/dialog', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Dialog: Pass, DialogContent: Pass, DialogDescription: Pass, DialogHeader: Pass, DialogTitle: Pass };
});
vi.mock('./use-media-query', () => ({ SM_QUERY: '(min-width: 640px)', useMediaQuery: () => false }));
vi.mock('@/components/currency/rate-input', () => ({ RateInput: () => null }));
vi.mock('@/contexts/agent-context', () => ({ useAgentContext: () => ({ openReceiptScanner: vi.fn() }) }));
vi.mock('@/hooks/use-currency', () => ({ useCurrency: () => ({ baseCurrency: 'ARS', isReconverting: false }) }));

const MOVEMENT: Transaction = {
  id: 'tx-1',
  user_id: 'user-1',
  type: 'expense',
  amount: 1500,
  category: 'Comida',
  description: 'Almuerzo',
  date: '2026-12-01',
  is_recurring: null,
  installments: null,
  current_installment: null,
  paid: null,
  parent_transaction_id: null,
  due_date: null,
  balance_total: 10000,
  ticket_id: null,
  service_id: null,
  currency: 'ARS',
  original_amount: 1500,
  exchange_rate: 1,
  rate_source: 'auto',
  base_currency: 'ARS',
  created_at: '2026-12-01T12:00:00Z',
  updated_at: '2026-12-01T12:00:00Z',
};

function render(movement: Transaction | null = null): string {
  return renderToStaticMarkup(
    <FormProvider>
      <NewMovementSheet
        open
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        onTranscription={vi.fn()}
        movement={movement}
      />
    </FormProvider>
  );
}

function inputTag(html: string, name: string): string {
  const tag = html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`));
  if (!tag) throw new Error(`No input named ${name}`);
  return tag[0];
}

describe('NewMovementSheet on a phone', () => {
  it('writes the amount of a new movement with the phone keyboard, not an on-screen keypad', () => {
    const html = render();
    const amount = inputTag(html, 'expense-amount');

    expect(amount).toContain('inputMode="decimal"');
    expect(amount).not.toContain('readonly');
    expect(html).not.toContain('Teclado numérico');
  });

  it('lets the person change the day of a new movement, starting on today', () => {
    const html = render();
    const date = inputTag(html, 'expense-date');
    const today = new Date().toLocaleDateString('en-CA');

    expect(date).toContain('type="date"');
    expect(date).toContain(`value="${today}"`);
    expect(date).not.toContain('readonly');
    expect(date).not.toContain('disabled=""');
  });

  it('still lets the person change the day when editing', () => {
    const date = inputTag(render(MOVEMENT), 'expense-date');

    expect(date).toContain('type="date"');
    expect(date).toContain('value="2026-12-01"');
    expect(date).not.toContain('disabled=""');
  });
});
