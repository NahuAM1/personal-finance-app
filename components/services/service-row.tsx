'use client';

import { Pencil, Receipt, Trash2, Zap } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { OriginalAmount } from '@/components/currency/original-amount';
import { useCurrency } from '@/hooks/use-currency';
import type { ServiceWithStatus } from '@/lib/services';
import type { ServiceRowTone } from '@/lib/services-summary';
import type { Service } from '@/types/database';
import { cn } from '@/lib/utils';

const ICON_TONE: Record<ServiceRowTone, string> = {
  paid: 'bg-brand-soft text-primary',
  'due-soon': 'bg-warning-container text-warning-on-container',
  overdue: 'bg-error-container text-error-on-container',
  upcoming: 'bg-muted text-foreground',
  inactive: 'bg-muted text-muted-foreground',
};

const META_TONE: Record<ServiceRowTone, string> = {
  paid: 'text-muted-foreground',
  'due-soon': 'text-warning',
  overdue: 'text-destructive',
  upcoming: 'text-muted-foreground',
  inactive: 'text-muted-foreground',
};

const PILL = 'inline-flex min-h-9 shrink-0 items-center rounded-full border px-3 text-label';

interface ServiceRowProps {
  item: ServiceWithStatus;
  tone: ServiceRowTone;
  meta: string;
  onPay: (item: ServiceWithStatus) => void;
  onEdit: (service: Service) => void;
  onDelete: (service: Service) => void;
}

/** One "Vencimientos del mes" row: icon, name, due or pay date, amount and the status pill. */
export function ServiceRow({ item, tone, meta, onPay, onEdit, onDelete }: ServiceRowProps): React.JSX.Element {
  const { format: formatCurrency } = useCurrency();
  const { service, status, linkedTransaction } = item;
  const isPaid = status === 'paid';
  // A paid row shows what was really paid, which is what the month summary adds up.
  const amount = isPaid && linkedTransaction ? linkedTransaction.amount : service.amount;
  const original = isPaid && linkedTransaction
    ? { amount: linkedTransaction.original_amount, currency: linkedTransaction.currency }
    : { amount: service.original_amount, currency: service.currency };
  // Only a manual pending service is paid from here; automatic ones are generated on load
  // and a payment is never undone from this list.
  const canPay = tone !== 'inactive' && !isPaid && service.mode === 'manual';
  const Icon = service.mode === 'automatic' ? Zap : Receipt;

  return (
    <li className='flex min-h-[68px] items-center justify-between gap-3 px-4 py-3'>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type='button'
            className='-my-1 -ml-2 flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          >
            <span
              className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', ICON_TONE[tone])}
            >
              <Icon className='h-5 w-5' aria-hidden='true' />
            </span>
            <span className='flex min-w-0 flex-col'>
              <span className='truncate text-title-sm text-foreground'>{service.name}</span>
              <span className={cn('truncate text-label', META_TONE[tone])}>{meta}</span>
              <span className='sr-only'>
                {service.mode === 'automatic' ? '. Automático' : '. Manual'}. Ver opciones
              </span>
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='start'>
          <DropdownMenuItem onSelect={() => onEdit(service)}>
            <Pencil aria-hidden='true' />
            Editar
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => onDelete(service)}
            className='text-destructive focus:text-destructive'
          >
            <Trash2 aria-hidden='true' />
            Eliminar
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <div className='flex shrink-0 items-center gap-2'>
        <span className='text-right text-title-sm tabular-nums text-foreground'>
          {formatCurrency(amount)}
          <OriginalAmount originalAmount={original.amount} currency={original.currency} className='text-right' />
        </span>
        {tone === 'inactive' ? null : isPaid ? (
          <span className={cn(PILL, 'border-brand-border bg-brand-soft text-primary')}>Pagado</span>
        ) : canPay ? (
          <button
            type='button'
            onClick={() => onPay(item)}
            aria-label={`Registrar pago de ${service.name}`}
            className={cn(
              PILL,
              'border-border bg-muted text-foreground transition-colors hover:bg-brand-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            )}
          >
            Pendiente
          </button>
        ) : (
          <span className={cn(PILL, 'border-border bg-muted text-foreground')}>Pendiente</span>
        )}
      </div>
    </li>
  );
}
