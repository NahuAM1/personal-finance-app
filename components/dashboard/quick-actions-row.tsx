'use client';

import { ArrowDownLeft, ArrowUpRight, CreditCard, ScanLine, type LucideIcon } from 'lucide-react';

export type QuickAction = 'expense' | 'income' | 'pay-installment' | 'scan-receipt';

interface QuickActionItem {
  action: QuickAction;
  label: string;
  icon: LucideIcon;
  /** The highlighted action of the row (Ingreso in Stitch). */
  emphasis: boolean;
}

const QUICK_ACTIONS: readonly QuickActionItem[] = [
  { action: 'expense', label: 'Gasto', icon: ArrowDownLeft, emphasis: false },
  { action: 'income', label: 'Ingreso', icon: ArrowUpRight, emphasis: true },
  { action: 'pay-installment', label: 'Pagar cuota', icon: CreditCard, emphasis: false },
  { action: 'scan-receipt', label: 'Escanear ticket', icon: ScanLine, emphasis: false },
];

interface QuickActionsRowProps {
  canScanReceipt: boolean;
  onAction: (action: QuickAction) => void;
}

/** Stitch row of round quick actions under the balance card. */
export function QuickActionsRow({ canScanReceipt, onAction }: QuickActionsRowProps) {
  const actions: QuickActionItem[] = QUICK_ACTIONS.filter(
    (item: QuickActionItem) => item.action !== 'scan-receipt' || canScanReceipt
  );

  return (
    <section
      aria-label='Acciones rápidas'
      className={`grid gap-2 ${actions.length === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}
    >
      {actions.map(({ action, label, icon: Icon, emphasis }: QuickActionItem) => (
        <button
          key={action}
          type='button'
          onClick={() => onAction(action)}
          className='group flex min-h-11 flex-col items-center gap-1 rounded-md py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        >
          <span
            className={`flex h-12 w-12 items-center justify-center rounded-full border transition-colors ${
              emphasis
                ? 'border-brand-border bg-brand-soft text-primary group-hover:bg-primary group-hover:text-primary-foreground'
                : 'bg-card text-foreground group-hover:border-brand-border group-hover:bg-brand-soft'
            }`}
          >
            <Icon className='h-[22px] w-[22px]' aria-hidden='true' />
          </span>
          <span className='text-center text-label text-foreground'>{label}</span>
        </button>
      ))}
    </section>
  );
}
