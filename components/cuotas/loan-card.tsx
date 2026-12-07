'use client';

import { CheckCircle2, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { OriginalAmount } from '@/components/currency/original-amount';
import { useCurrency } from '@/hooks/use-currency';
import { cn } from '@/lib/utils';
import { formatInterestRate, loanTypeLabel, type LoanSummary } from '@/lib/cuotas/loan-progress';

interface LoanCardProps {
  summary: LoanSummary;
  /** Today as yyyy-MM-dd, to flag an overdue next installment. */
  today: string;
  /** Opens the loan detail; without it the card is not interactive. */
  onOpen?: () => void;
}

function metaLine(summary: LoanSummary): string {
  const { loan, nextPayment, paidCount, installmentsCount } = summary;
  const isPlan = loan.loan_type === 'payment_plan';
  const progress =
    isPlan && nextPayment
      ? `Cuota ${nextPayment.payment_number} de ${installmentsCount}`
      : installmentsCount === 1 && !summary.isCompleted
        ? 'Pago único'
        : `${paidCount} de ${installmentsCount} cuotas ${loan.loan_type === 'given' ? 'cobradas' : 'pagadas'}`;
  return loan.interest_rate > 0 ? `${progress} · Interés ${formatInterestRate(loan.interest_rate)}` : progress;
}

/** Loan or payment plan card of the Stitch Cuotas screen; opens the Préstamo detail. */
export function LoanCard({ summary, today, onOpen }: LoanCardProps) {
  const { format: formatCurrency } = useCurrency();
  const { loan, nextPayment, isCompleted } = summary;
  const isPlan = loan.loan_type === 'payment_plan';
  const isOverdue = nextPayment !== null && nextPayment.due_date < today;
  const perMonth = !isPlan && loan.installments_count > 1;

  const content = (
    <>
      <div className='flex items-center justify-between gap-2'>
        {onOpen ? (
          // Stretched button: the whole card opens the detail, and the badges stay valid HTML.
          <button
            type='button'
            onClick={onOpen}
            className='min-w-0 truncate text-left text-title text-foreground after:absolute after:inset-0 after:rounded-md focus-visible:outline-none'
          >
            {loan.counterparty_name}
          </button>
        ) : (
          <h3 className='min-w-0 truncate text-title text-foreground'>{loan.counterparty_name}</h3>
        )}
        <div className='flex shrink-0 items-center gap-1'>
          {!isPlan && <Badge>{loanTypeLabel(loan.loan_type)}</Badge>}
          {isCompleted && (
            <Badge variant='success'>
              <CheckCircle2 className='h-3 w-3' aria-hidden='true' />
              Completado
            </Badge>
          )}
          {isOverdue && <Badge variant='destructive'>Vencido</Badge>}
          {onOpen && <ChevronRight className='h-4 w-4 text-muted-foreground' aria-hidden='true' />}
        </div>
      </div>
      {loan.description && <span className='truncate text-xs text-muted-foreground'>{loan.description}</span>}
      <span className='text-xs text-muted-foreground'>{metaLine(summary)}</span>
      <div className='text-title tabular-nums text-foreground'>
        {nextPayment ? (
          <>
            {formatCurrency(nextPayment.amount)}
            {perMonth && <span className='text-sm font-normal text-muted-foreground'> / mes</span>}
            <OriginalAmount originalAmount={nextPayment.original_amount} currency={nextPayment.currency} />
          </>
        ) : (
          <>
            <span className='text-sm font-normal text-muted-foreground'>Total </span>
            {formatCurrency(loan.total_amount)}
            <OriginalAmount originalAmount={loan.original_amount} currency={loan.currency} />
          </>
        )}
      </div>
    </>
  );

  return (
    <article
      className={cn(
        'relative flex w-full min-w-0 flex-col gap-2 rounded-md border bg-card p-4',
        onOpen && 'transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-muted/50'
      )}
    >
      {content}
    </article>
  );
}
