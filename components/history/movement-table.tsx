'use client';

import { Pencil, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDayLabel, type MovementDayGroup } from '@/lib/movements';
import type { Investment, Transaction } from '@/types/database';
import {
  DayNet,
  MovementAmount,
  MovementBalances,
  MovementIcon,
  creditLine,
  movementMeta,
} from './movement-parts';

interface MovementTableProps {
  groups: MovementDayGroup[];
  investments: Investment[];
  today: Date;
  canEdit: (transaction: Transaction) => boolean;
  onEdit: (transaction: Transaction) => void;
  onDelete: (id: string) => void;
}

const HEADER_CELL = 'h-11 px-4 text-label text-muted-foreground';

/** Desktop: the same day groups as a table, with balances and visible row actions. */
export function MovementTable({
  groups,
  investments,
  today,
  canEdit,
  onEdit,
  onDelete,
}: MovementTableProps) {
  return (
    <Card className='hidden overflow-hidden lg:block'>
      <table className='w-full text-sm'>
        <caption className='sr-only'>Movimientos agrupados por día</caption>
        <thead>
          <tr className='border-b bg-muted/50'>
            <th scope='col' className={`${HEADER_CELL} text-left`}>
              Movimiento
            </th>
            <th scope='col' className={`${HEADER_CELL} text-left`}>
              Categoría
            </th>
            <th scope='col' className={`${HEADER_CELL} text-left`}>
              Balance
            </th>
            <th scope='col' className={`${HEADER_CELL} text-right`}>
              Monto
            </th>
            <th scope='col' className={`${HEADER_CELL} text-right`}>
              <span className='sr-only'>Acciones</span>
            </th>
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.dateKey} className='divide-y border-b last:border-b-0'>
            <tr className='bg-muted/30'>
              <th scope='colgroup' colSpan={3} className='px-4 py-2 text-left text-sm font-medium text-foreground'>
                {formatDayLabel(group.dateKey, today)}
              </th>
              <td className='px-4 py-2 text-right'>
                <DayNet net={group.net} />
              </td>
              <td />
            </tr>
            {group.movements.map((transaction) => {
              const meta = movementMeta(transaction, { withCategory: false });
              const credit = creditLine(transaction);
              const details = [meta, credit].filter(Boolean).join(' · ');
              return (
                <tr key={transaction.id} className='transition-colors hover:bg-muted/40'>
                  <td className='px-4 py-3 align-middle'>
                    <div className='flex items-center gap-3'>
                      <MovementIcon transaction={transaction} />
                      <div className='min-w-0'>
                        <p className='break-words text-title-sm text-foreground'>{transaction.description}</p>
                        {details && <p className='text-xs text-muted-foreground'>{details}</p>}
                      </div>
                    </div>
                  </td>
                  <td className='px-4 py-3 align-middle'>
                    <Badge variant='secondary'>{transaction.category}</Badge>
                  </td>
                  <td className='px-4 py-3 align-middle'>
                    <div className='flex flex-col gap-0.5 text-label text-muted-foreground'>
                      <MovementBalances transaction={transaction} investments={investments} />
                    </div>
                  </td>
                  <td className='px-4 py-3 align-middle'>
                    <MovementAmount transaction={transaction} />
                  </td>
                  <td className='px-2 py-1.5 align-middle'>
                    <div className='flex items-center justify-end gap-1'>
                      {canEdit(transaction) && (
                        <Button
                          variant='ghost'
                          size='icon'
                          onClick={() => onEdit(transaction)}
                          className='text-primary hover:bg-brand-soft'
                          aria-label={`Editar ${transaction.description}`}
                        >
                          <Pencil className='h-4 w-4' aria-hidden='true' />
                        </Button>
                      )}
                      <Button
                        variant='ghost'
                        size='icon'
                        onClick={() => onDelete(transaction.id)}
                        className='text-destructive hover:bg-error-container hover:text-error-on-container'
                        aria-label={`Eliminar ${transaction.description}`}
                      >
                        <Trash2 className='h-4 w-4' aria-hidden='true' />
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </Card>
  );
}
