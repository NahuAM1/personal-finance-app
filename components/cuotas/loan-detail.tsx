'use client';

import { localDateOf } from '@/lib/dates/local-time';
import { useMemo, useState } from 'react';
import { CheckCircle2, MoreVertical, Pencil, Trash2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { OriginalAmount } from '@/components/currency/original-amount';
import { EditLoanDialog, EditLoanPaymentDialog } from '@/components/loan-edit-dialogs';
import { useCurrency } from '@/hooks/use-currency';
import {
  buildLoanSchedule,
  formatInterestRate,
  loanTypeLabel,
  registerPaymentLabel,
  type LoanSummary,
} from '@/lib/cuotas/loan-progress';
import type { LoanEditableFields, LoanRateOverride } from '@/lib/database-api';
import type { MoneyFields } from '@/lib/currency/money';
import type { LoanPayment } from '@/types/database';
import { LoanPaymentDialog } from './loan-payment-dialog';
import { LoanSchedule } from './loan-schedule';
import { SubScreenHeader } from './sub-screen-header';

interface LoanDetailProps {
  summary: LoanSummary;
  /** Every loan payment; the detail keeps the ones of its loan. */
  loanPayments: LoanPayment[];
  onBack: () => void;
  onPayLoanPayment: (paymentId: string, money?: MoneyFields) => void;
  onDeleteLoan: (loanId: string) => void;
  onUpdateLoan: (loanId: string, fields: LoanEditableFields, rate?: LoanRateOverride) => Promise<void>;
  onUpdateLoanPayment: (paymentId: string, fields: Pick<LoanPayment, 'amount' | 'due_date'>) => Promise<void>;
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div className='flex min-w-0 flex-col'>
      <span className='text-xs text-muted-foreground'>{label}</span>
      <span className='break-words text-title-sm tabular-nums text-foreground'>{value}</span>
    </div>
  );
}

const formatLongDate = (date: string): string => format(parseISO(date), 'd MMM yyyy', { locale: es });

/**
 * "Detalle de préstamo" from Stitch: pending balance, rate, installments and progress, the
 * cronograma, and a sticky footer that registers the next installment.
 */
export function LoanDetail({
  summary,
  loanPayments,
  onBack,
  onPayLoanPayment,
  onDeleteLoan,
  onUpdateLoan,
  onUpdateLoanPayment,
}: LoanDetailProps) {
  const { baseCurrency, format: formatCurrency } = useCurrency();
  const { loan, nextPayment, isCompleted } = summary;
  const today = localDateOf(new Date());
  const schedule = useMemo(() => buildLoanSchedule(loan, loanPayments, today), [loan, loanPayments, today]);

  const [payingPayment, setPayingPayment] = useState<LoanPayment | null>(null);
  const [editingPayment, setEditingPayment] = useState<LoanPayment | null>(null);
  const [editingLoan, setEditingLoan] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const isPlan = loan.loan_type === 'payment_plan';
  const progressLabel = `${Math.round(summary.progress)}%`;

  return (
    <div className='flex flex-col gap-4 lg:grid lg:grid-cols-5 lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-6'>
      <SubScreenHeader
        className='lg:col-span-5'
        title={isPlan ? 'Detalle del plan' : 'Detalle de préstamo'}
        backLabel='Volver a Cuotas'
        onBack={onBack}
        trailing={
          <>
            <Badge variant={isPlan ? 'outline' : 'default'}>{loanTypeLabel(loan.loan_type)}</Badge>
            {isCompleted && (
              <Badge variant='success'>
                <CheckCircle2 className='h-3 w-3' aria-hidden='true' />
                Completado
              </Badge>
            )}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant='ghost' size='icon' aria-label={isPlan ? 'Acciones del plan' : 'Acciones del préstamo'}>
                  <MoreVertical aria-hidden='true' />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end'>
                <DropdownMenuItem onSelect={() => setEditingLoan(true)}>
                  <Pencil aria-hidden='true' />
                  Editar
                </DropdownMenuItem>
                {!isCompleted && (
                  <DropdownMenuItem
                    onSelect={() => setDeleteOpen(true)}
                    className='text-destructive focus:bg-error-container focus:text-error-on-container'
                  >
                    <Trash2 aria-hidden='true' />
                    Eliminar
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <Card className='flex flex-col gap-3 p-4 lg:col-span-2 lg:row-start-2'>
        <div className='flex min-w-0 flex-col'>
          <span className='break-words text-xs text-muted-foreground'>
            {loan.description ? `${loan.counterparty_name} · ${loan.description}` : loan.counterparty_name}
          </span>
          <p className='break-words text-display-mobile tabular-nums text-foreground lg:text-display'>
            {formatCurrency(summary.pendingAmount)}
          </p>
          {loan.currency !== baseCurrency && (
            <OriginalAmount originalAmount={summary.pendingOriginalAmount} currency={loan.currency} />
          )}
          <span className='text-xs text-muted-foreground tabular-nums'>
            Saldo pendiente de {formatCurrency(loan.total_amount)}
          </span>
        </div>

        <div className='grid grid-cols-3 gap-2 border-t pt-3'>
          <SummaryStat label='Interés' value={formatInterestRate(loan.interest_rate)} />
          <SummaryStat label='Cuotas' value={`${summary.paidCount} / ${summary.installmentsCount}`} />
          <SummaryStat
            label='Valor cuota'
            value={summary.installmentAmount === null ? '—' : formatCurrency(summary.installmentAmount)}
          />
        </div>

        <div className='flex flex-col gap-1'>
          <div className='flex items-center justify-between gap-2'>
            <span className='text-label text-muted-foreground'>Progreso de pago</span>
            <span className='text-label tabular-nums text-primary'>{progressLabel}</span>
          </div>
          <Progress value={summary.progress} className='h-2.5' aria-label={`Progreso de pago ${progressLabel}`} />
        </div>

        <p className='text-xs text-muted-foreground tabular-nums'>
          Capital {formatCurrency(loan.principal_amount)} · Inicio {formatLongDate(loan.start_date)}
          {loan.due_date && ` · Vence ${formatLongDate(loan.due_date)}`}
        </p>
      </Card>

      <section
        aria-labelledby='loan-schedule-title'
        className='flex flex-col gap-2 lg:col-span-3 lg:col-start-3 lg:row-span-2 lg:row-start-2'
      >
        <h2 id='loan-schedule-title' className='text-headline-sm text-foreground'>
          Cronograma de cuotas
        </h2>
        <LoanSchedule
          loan={loan}
          rows={schedule}
          onPay={setPayingPayment}
          onEdit={setEditingPayment}
        />
      </section>

      {nextPayment && (
        <div className='sticky bottom-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom))] z-20 -mx-4 border-t bg-card px-4 py-3 lg:static lg:col-span-2 lg:col-start-1 lg:row-start-3 lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0'>
          <Button size='lg' className='w-full' onClick={() => setPayingPayment(nextPayment)}>
            {registerPaymentLabel(loan.loan_type, nextPayment.payment_number)}
          </Button>
        </div>
      )}

      <LoanPaymentDialog
        loan={loan}
        payment={payingPayment}
        onClose={() => setPayingPayment(null)}
        onPay={onPayLoanPayment}
      />

      {editingLoan && <EditLoanDialog loan={loan} onClose={() => setEditingLoan(false)} onSave={onUpdateLoan} />}

      {editingPayment && (
        <EditLoanPaymentDialog
          payment={{ ...editingPayment, loan }}
          onClose={() => setEditingPayment(null)}
          onSave={onUpdateLoanPayment}
        />
      )}

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{isPlan ? '¿Eliminar este plan de pago?' : '¿Eliminar este préstamo?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {isPlan ? 'Se eliminarán el plan' : 'Se eliminarán el préstamo'} con {loan.counterparty_name}, sus cuotas y
              las transacciones que generaron. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => onDeleteLoan(loan.id)}
              className='bg-destructive text-destructive-foreground hover:bg-destructive/90'
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
