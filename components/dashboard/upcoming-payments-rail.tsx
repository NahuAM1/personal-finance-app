'use client';

import { CreditCard, Landmark, Receipt, type LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { OriginalAmount } from '@/components/currency/original-amount';
import { EmptyState } from '@/components/dashboard/empty-state';
import { describeDue, type DueDescription, type DueTone } from '@/lib/dashboard/dates';
import type { UpcomingPayment, UpcomingPaymentKind } from '@/lib/dashboard/upcoming-payments';
import type { FormatAmount, InstallmentMonthTotals } from '@/hooks/use-dashboard-data';

interface UpcomingPaymentsRailProps {
  payments: UpcomingPayment[];
  installmentTotals: InstallmentMonthTotals;
  today: Date;
  showAmounts: boolean;
  formatAmount: FormatAmount;
  onOpen: (payment: UpcomingPayment) => void;
}

const KIND_ICONS: Readonly<Record<UpcomingPaymentKind, LucideIcon>> = {
  card: CreditCard,
  service: Receipt,
  loan: Landmark,
};

const TONE_CLASSES: Readonly<Record<DueTone, string>> = {
  overdue: 'font-semibold text-destructive',
  soon: 'text-warning',
  normal: 'text-muted-foreground',
};

/** Stitch "Próximos pagos": horizontal rail of the next card statements, services and loan payments. */
export function UpcomingPaymentsRail({
  payments,
  installmentTotals,
  today,
  showAmounts,
  formatAmount,
  onOpen,
}: UpcomingPaymentsRailProps) {
  const count: number = payments.length;

  return (
    <section aria-labelledby='upcoming-payments-title' className='flex min-w-0 flex-col gap-2'>
      <div className='flex items-center justify-between gap-2'>
        <h2 id='upcoming-payments-title' className='text-headline-sm text-foreground'>
          Próximos pagos
        </h2>
        <span className='text-xs text-muted-foreground'>
          {count} {count === 1 ? 'pendiente' : 'pendientes'}
        </span>
      </div>

      {count === 0 ? (
        <Card>
          <EmptyState icon={CreditCard}>No hay pagos pendientes</EmptyState>
        </Card>
      ) : (
        <ul className='scrollbar-none relative flex min-w-0 snap-x gap-3 overflow-x-auto pb-1'>
          {payments.map((payment: UpcomingPayment) => {
            const Icon: LucideIcon = KIND_ICONS[payment.kind];
            const due: DueDescription = describeDue(payment.dueDate, today);
            return (
              <li key={payment.id} className='shrink-0 snap-start'>
                <button
                  type='button'
                  onClick={() => onOpen(payment)}
                  className='flex h-full w-44 flex-col justify-between gap-3 rounded-md border bg-card p-3 text-left transition-colors hover:border-brand-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:w-52'
                >
                  <span className='flex w-full items-start justify-between gap-1'>
                    <span className='flex min-w-0 flex-col'>
                      <span className='truncate text-title-sm text-foreground'>{payment.name}</span>
                      {payment.detail && <span className='sr-only'>{payment.detail}</span>}
                      <span className={`text-xs tabular-nums ${TONE_CLASSES[due.tone]}`}>{due.text}</span>
                    </span>
                    <Icon className='h-[18px] w-[18px] shrink-0 text-muted-foreground' aria-hidden='true' />
                  </span>
                  <span className='block min-w-0'>
                    <span className='block break-words text-title tabular-nums text-foreground'>
                      {formatAmount(payment.amount)}
                    </span>
                    {payment.original && (
                      <OriginalAmount
                        originalAmount={payment.original.amount}
                        currency={payment.original.currency}
                        masked={!showAmounts}
                      />
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className='text-label text-muted-foreground tabular-nums'>
        Cuotas pendientes: {installmentTotals.currentLabel} {formatAmount(installmentTotals.current)} ·{' '}
        {installmentTotals.nextLabel} {formatAmount(installmentTotals.next)}
      </p>
    </section>
  );
}
