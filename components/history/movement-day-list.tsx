'use client';

import { formatDayLabel, type MovementDayGroup } from '@/lib/movements';
import type { Investment, Transaction } from '@/types/database';
import { DayNet } from './movement-parts';
import { MovementRow } from './movement-row';

interface MovementDayListProps {
  groups: MovementDayGroup[];
  investments: Investment[];
  today: Date;
  canEdit: (transaction: Transaction) => boolean;
  swipedId: string | null;
  expandedId: string | null;
  onSwipedChange: (id: string | null) => void;
  onToggleExpanded: (id: string) => void;
  onEdit: (transaction: Transaction) => void;
  onDelete: (id: string) => void;
}

/** Mobile and tablet list: Stitch day groups ("Hoy · 07 dic" + day total) with compact rows. */
export function MovementDayList({
  groups,
  investments,
  today,
  canEdit,
  swipedId,
  expandedId,
  onSwipedChange,
  onToggleExpanded,
  onEdit,
  onDelete,
}: MovementDayListProps) {
  return (
    <div className='flex flex-col gap-4 lg:hidden'>
      {groups.map((group) => {
        const headingId = `movements-day-${group.dateKey}`;
        return (
          <section key={group.dateKey} aria-labelledby={headingId} className='flex flex-col gap-2'>
            <div className='flex items-center justify-between gap-2 px-1'>
              <h2 id={headingId} className='text-sm font-medium text-foreground'>
                {formatDayLabel(group.dateKey, today)}
              </h2>
              <DayNet net={group.net} />
            </div>

            <ul className='divide-y overflow-hidden rounded-md border bg-card'>
              {group.movements.map((transaction) => (
                <MovementRow
                  key={transaction.id}
                  transaction={transaction}
                  investments={investments}
                  canEdit={canEdit(transaction)}
                  swipedOpen={swipedId === transaction.id}
                  expanded={expandedId === transaction.id}
                  onSwipeOpenChange={(open) => onSwipedChange(open ? transaction.id : null)}
                  onToggleExpanded={() => onToggleExpanded(transaction.id)}
                  onEdit={() => onEdit(transaction)}
                  onDelete={() => onDelete(transaction.id)}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
