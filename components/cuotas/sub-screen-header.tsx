'use client';

import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SubScreenHeaderProps {
  title: string;
  /** Accessible name of the back button ("Volver a Cuotas"). */
  backLabel: string;
  onBack: () => void;
  subtitle?: string;
  /** Right side of the header: a status badge, a menu. */
  trailing?: ReactNode;
  className?: string;
}

/** Contextual header of a screen opened from Cuotas, as in the Stitch "Detalle de préstamo". */
export function SubScreenHeader({ title, backLabel, onBack, subtitle, trailing, className }: SubScreenHeaderProps) {
  return (
    <div className={cn('flex min-h-12 items-center justify-between gap-2', className)}>
      <div className='flex min-w-0 items-center gap-2'>
        <button
          type='button'
          onClick={onBack}
          aria-label={backLabel}
          className='-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        >
          <ArrowLeft className='h-5 w-5' aria-hidden='true' />
        </button>
        <div className='min-w-0'>
          <h2 className='truncate text-headline-sm text-foreground'>{title}</h2>
          {subtitle && <p className='truncate text-label text-muted-foreground'>{subtitle}</p>}
        </div>
      </div>
      {trailing && <div className='flex shrink-0 items-center gap-1'>{trailing}</div>}
    </div>
  );
}
