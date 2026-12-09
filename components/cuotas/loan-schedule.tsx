'use client';

import { Calendar, Check, Clock, MoreVertical, Pencil, Wallet } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { OriginalAmount } from '@/components/currency/original-amount';
import { useCurrency } from '@/hooks/use-currency';
import { cn } from '@/lib/utils';
import { paymentActionLabel, type ScheduleRow } from '@/lib/cuotas/loan-progress';
import type { Loan, LoanPayment } from '@/types/database';

interface LoanScheduleProps {
  loan: Loan;
  rows: ScheduleRow[];
  onPay: (payment: LoanPayment) => void;
  onEdit: (payment: LoanPayment) => void;
}

const shortDate = (date: string): string => format(parseISO(date), 'd MMM', { locale: es });
const longDate = (date: string): string => format(parseISO(date), 'd MMM yyyy', { locale: es });

function statusText(row: ScheduleRow, isGiven: boolean): string {
  if (row.status === 'paid') return `${isGiven ? 'Cobrada' : 'Pagada'} · ${longDate(row.date)}`;
  if (row.status === 'next') return row.overdue ? `Próxima · Venció ${shortDate(row.date)}` : `Próxima · Vence ${shortDate(row.date)}`;
  return row.overdue ? `Vencida · ${longDate(row.date)}` : `Pendiente · ${longDate(row.date)}`;
}

function statusTone(row: ScheduleRow): string {
  if (row.overdue) return 'text-destructive';
  return row.status === 'next' ? 'text-primary' : 'text-muted-foreground';
}

function StatusIcon({ row }: { row: ScheduleRow }) {
  const Icon = row.status === 'paid' ? Check : row.status === 'next' ? Clock : Calendar;
  return (
    <span
      className={cn(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
        row.status === 'paid' && 'bg-brand-soft text-primary',
        row.status === 'next' && 'bg-primary text-primary-foreground',
        row.status === 'pending' && 'bg-muted text-muted-foreground'
      )}
    >
      <Icon className='h-[18px] w-[18px]' aria-hidden='true' />
    </span>
  );
}

/** "Cronograma de cuotas": every installment as paid, next or pending, with its actions. */
export function LoanSchedule({ loan, rows, onPay, onEdit }: LoanScheduleProps) {
  const { format: formatCurrency } = useCurrency();
  const isGiven = loan.loan_type === 'given';

  if (rows.length === 0) {
    return (
      <Card className='px-4 py-8 text-center text-sm text-muted-foreground'>Este préstamo no tiene cuotas.</Card>
    );
  }

  return (
    <Card>
      <ul className='divide-y'>
        {rows.map((row) => {
          const { payment } = row;
          const cuota = `Cuota ${payment.payment_number} de ${loan.installments_count}`;
          return (
            <li
              key={payment.id}
              className={cn(
                'flex min-h-14 items-center gap-3 py-3 pl-4 pr-2',
                row.status === 'next' && 'bg-brand-soft first:rounded-t-md last:rounded-b-md'
              )}
            >
              <StatusIcon row={row} />
              <div className='min-w-0 flex-1'>
                <p className='text-title-sm text-foreground'>{cuota}</p>
                <p className={cn('text-xs', statusTone(row))}>{statusText(row, isGiven)}</p>
              </div>
              <span
                className={cn(
                  'shrink-0 text-right text-title-sm tabular-nums',
                  row.status === 'paid' ? 'text-muted-foreground' : 'text-foreground'
                )}
              >
                {formatCurrency(payment.amount)}
                <OriginalAmount originalAmount={payment.original_amount} currency={payment.currency} className='text-right' />
              </span>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant='ghost' size='icon' className='text-muted-foreground' aria-label={`Acciones de la ${cuota.toLowerCase()}`}>
                    <MoreVertical aria-hidden='true' />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align='end'>
                  {!payment.paid && (
                    <DropdownMenuItem onSelect={() => onPay(payment)}>
                      <Wallet aria-hidden='true' />
                      {paymentActionLabel(loan.loan_type)}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => onEdit(payment)}>
                    <Pencil aria-hidden='true' />
                    Editar cuota
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
