'use client';

import { CheckCircle2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { OriginalAmount } from '@/components/currency/original-amount';
import { useCurrency } from '@/hooks/use-currency';
import { cn } from '@/lib/utils';
import type { MonthInstallmentRow } from '@/lib/cuotas/card-installments';

interface MonthInstallmentListProps {
  rows: MonthInstallmentRow[];
  onPay: (row: MonthInstallmentRow) => void;
}

function cuotaLabel(row: MonthInstallmentRow): string {
  return `Cuota ${row.installmentNumber} de ${row.installmentsCount}`;
}

function PaidMark() {
  return (
    <span className='inline-flex items-center gap-1 text-label text-success'>
      <CheckCircle2 className='h-4 w-4' aria-hidden='true' />
      Pagada
    </span>
  );
}

/**
 * "Cuotas del mes" from the Stitch Cuotas screen: a card list on phones, a table from md up.
 * The first unpaid row gets the primary "Pagar cuota" button; paid rows have no button.
 */
export function MonthInstallmentList({ rows, onPay }: MonthInstallmentListProps) {
  const { format: formatCurrency } = useCurrency();
  const firstUnpaidId = rows.find((row) => !row.paid)?.installmentId ?? null;
  const payVariant = (row: MonthInstallmentRow): 'default' | 'secondary' =>
    row.installmentId === firstUnpaidId ? 'default' : 'secondary';
  const progressLabel = (row: MonthInstallmentRow): string =>
    `${row.paidCount} de ${row.installmentsCount} cuotas pagadas`;

  return (
    <>
      <Card className='md:hidden'>
        <ul className='divide-y'>
          {rows.map((row) => (
            <li key={row.installmentId} className='flex flex-col gap-2 p-4'>
              <div className='flex items-start justify-between gap-2'>
                <div className='flex min-w-0 flex-col'>
                  <span className='break-words text-title-sm text-foreground'>{row.description}</span>
                  <span className='text-xs text-muted-foreground'>
                    {row.cardName ? `${row.cardName} · ${cuotaLabel(row)}` : cuotaLabel(row)}
                  </span>
                </div>
                <span className='shrink-0 text-right text-title-sm tabular-nums text-foreground'>
                  {formatCurrency(row.amount)}
                  <OriginalAmount originalAmount={row.originalAmount} currency={row.currency} className='text-right' />
                </span>
              </div>
              <Progress value={row.progress} className='h-1.5' aria-label={progressLabel(row)} />
              <div className='flex items-center justify-between gap-2'>
                {row.overdue ? <Badge variant='destructive'>Vencida</Badge> : <span aria-hidden='true' />}
                {row.paid ? (
                  <PaidMark />
                ) : (
                  <Button variant={payVariant(row)} onClick={() => onPay(row)} className='px-3 text-label'>
                    Pagar cuota
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card className='hidden overflow-hidden md:block'>
        <table className='w-full text-sm'>
          <thead>
            <tr className='border-b bg-muted text-left text-label text-muted-foreground'>
              <th scope='col' className='px-4 py-3 font-medium'>Compra</th>
              <th scope='col' className='px-3 py-3 font-medium'>Tarjeta</th>
              <th scope='col' className='px-3 py-3 font-medium'>Cuota</th>
              <th scope='col' className='px-3 py-3 font-medium'>Vencimiento</th>
              <th scope='col' className='px-3 py-3 text-right font-medium'>Monto</th>
              <th scope='col' className='px-4 py-3'>
                <span className='sr-only'>Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody className='divide-y'>
            {rows.map((row) => (
              <tr key={row.installmentId} className='align-middle'>
                <td className='px-4 py-3'>
                  <span className='break-words text-title-sm text-foreground'>{row.description}</span>
                </td>
                <td className='whitespace-nowrap px-3 py-3 text-muted-foreground'>{row.cardName ?? 'Sin tarjeta'}</td>
                <td className='px-3 py-3'>
                  <div className='w-28 space-y-1.5'>
                    <span className='text-label tabular-nums text-foreground'>
                      {row.installmentNumber} de {row.installmentsCount}
                    </span>
                    <Progress value={row.progress} className='h-1.5' aria-label={progressLabel(row)} />
                  </div>
                </td>
                <td
                  className={cn(
                    'whitespace-nowrap px-3 py-3 tabular-nums',
                    row.paid ? 'text-muted-foreground' : row.overdue ? 'text-destructive' : 'text-warning'
                  )}
                >
                  {format(parseISO(row.dueDate), 'd MMM yyyy', { locale: es })}
                  {row.overdue && <span className='sr-only'> (vencida)</span>}
                </td>
                <td className='whitespace-nowrap px-3 py-3 text-right text-title-sm tabular-nums text-foreground'>
                  {formatCurrency(row.amount)}
                  <OriginalAmount originalAmount={row.originalAmount} currency={row.currency} className='text-right' />
                </td>
                <td className='whitespace-nowrap px-4 py-2 text-right'>
                  {row.paid ? (
                    <PaidMark />
                  ) : (
                    <Button variant={payVariant(row)} onClick={() => onPay(row)} className='px-3 text-label'>
                      Pagar cuota
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
