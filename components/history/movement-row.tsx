'use client';

import { useRef, useState, type PointerEvent } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Investment, Transaction } from '@/types/database';
import {
  MovementAmount,
  MovementBalances,
  MovementIcon,
  creditLine,
  movementMeta,
} from './movement-parts';

/** Width of each swipe-revealed action (w-16). */
const ACTION_WIDTH = 64;
/** Movement needed before a gesture is locked as horizontal (swipe) or vertical (scroll). */
const AXIS_LOCK_DISTANCE = 8;

interface Gesture {
  pointerId: number;
  startX: number;
  startY: number;
  axis: 'x' | 'y' | null;
}

interface MovementRowProps {
  transaction: Transaction;
  investments: Investment[];
  /** Edit is offered only for incomes and expenses (canEditMovement). */
  canEdit: boolean;
  swipedOpen: boolean;
  expanded: boolean;
  onSwipeOpenChange: (open: boolean) => void;
  onToggleExpanded: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * Compact Stitch movement row. Swiping left on touch reveals Editar and Borrar; tapping or pressing
 * Enter expands the detail (balances, installment, Editar and Borrar) for mouse and keyboard users.
 */
export function MovementRow({
  transaction,
  investments,
  canEdit,
  swipedOpen,
  expanded,
  onSwipeOpenChange,
  onToggleExpanded,
  onEdit,
  onDelete,
}: MovementRowProps) {
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const latestDragOffset = useRef<number | null>(null);
  const [dragOffset, setDragOffset] = useState<number | null>(null);

  const actionsWidth = ACTION_WIDTH * (canEdit ? 2 : 1);
  const restingOffset = swipedOpen ? -actionsWidth : 0;
  const offset = dragOffset ?? restingOffset;
  const detailId = `movement-detail-${transaction.id}`;
  const credit = creditLine(transaction);
  const meta = movementMeta(transaction);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    suppressClick.current = false;
    if (event.pointerType === 'mouse') return;
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      axis: null,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - current.startX;
    const deltaY = event.clientY - current.startY;

    if (current.axis === null) {
      if (Math.abs(deltaX) < AXIS_LOCK_DISTANCE && Math.abs(deltaY) < AXIS_LOCK_DISTANCE) return;
      current.axis = Math.abs(deltaX) > Math.abs(deltaY) ? 'x' : 'y';
      if (current.axis === 'x') event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (current.axis !== 'x') return;

    const next = Math.min(0, Math.max(-actionsWidth, restingOffset + deltaX));
    latestDragOffset.current = next;
    setDragOffset(next);
  };

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (current.axis !== 'x') return;

    suppressClick.current = true;
    const finalOffset = latestDragOffset.current ?? restingOffset;
    latestDragOffset.current = null;
    setDragOffset(null);
    onSwipeOpenChange(finalOffset < -actionsWidth / 2);
  };

  const handleRowClick = () => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (swipedOpen) {
      onSwipeOpenChange(false);
      return;
    }
    onToggleExpanded();
  };

  return (
    <li className='relative overflow-hidden'>
      {/* Swipe-revealed actions, behind the row. Not focusable while hidden. */}
      <div className='absolute inset-y-0 right-0 flex' aria-hidden={!swipedOpen}>
        {canEdit && (
          <button
            type='button'
            tabIndex={swipedOpen ? 0 : -1}
            onClick={() => {
              onSwipeOpenChange(false);
              onEdit();
            }}
            aria-label={`Editar ${transaction.description}`}
            className='flex w-16 flex-col items-center justify-center gap-0.5 bg-brand-soft text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
          >
            <Pencil className='h-[18px] w-[18px]' aria-hidden='true' />
            <span className='text-label'>Editar</span>
          </button>
        )}
        <button
          type='button'
          tabIndex={swipedOpen ? 0 : -1}
          onClick={() => {
            onSwipeOpenChange(false);
            onDelete();
          }}
          aria-label={`Eliminar ${transaction.description}`}
          className='flex w-16 flex-col items-center justify-center gap-0.5 bg-error-container text-error-on-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
        >
          <Trash2 className='h-[18px] w-[18px]' aria-hidden='true' />
          <span className='text-label'>Borrar</span>
        </button>
      </div>

      <div
        className={cn(
          'relative touch-pan-y bg-card',
          dragOffset === null && 'transition-transform duration-200 ease-out motion-reduce:transition-none'
        )}
        style={{ transform: `translateX(${offset}px)` }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <button
          type='button'
          onClick={handleRowClick}
          aria-expanded={expanded}
          aria-controls={detailId}
          className='flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
        >
          <MovementIcon transaction={transaction} />
          <span className='flex min-w-0 flex-1 flex-col'>
            <span
              className={cn(
                'text-title-sm text-foreground',
                expanded ? 'break-words' : 'truncate'
              )}
            >
              {transaction.description}
            </span>
            {meta && <span className='truncate text-xs text-muted-foreground'>{meta}</span>}
            {credit && <span className='text-label-sm text-muted-foreground'>{credit}</span>}
          </span>
          <span className='shrink-0'>
            <MovementAmount transaction={transaction} />
          </span>
        </button>

        {expanded && (
          <div id={detailId} className='flex flex-col gap-2 pb-3 pl-[4.25rem] pr-4'>
            <div className='flex flex-col gap-0.5 text-label text-muted-foreground'>
              <MovementBalances transaction={transaction} investments={investments} />
            </div>
            <div className='flex flex-wrap gap-2'>
              {canEdit && (
                <Button variant='secondary' onClick={onEdit} className='px-3'>
                  <Pencil className='h-4 w-4' aria-hidden='true' />
                  Editar
                </Button>
              )}
              <Button
                variant='ghost'
                onClick={onDelete}
                className='px-3 text-destructive hover:bg-error-container hover:text-error-on-container'
              >
                <Trash2 className='h-4 w-4' aria-hidden='true' />
                Borrar
              </Button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}
