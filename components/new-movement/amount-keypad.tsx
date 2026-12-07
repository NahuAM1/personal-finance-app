'use client';

import { Delete } from 'lucide-react';
import type { KeypadKey } from '@/lib/new-movement/keypad';

const KEYS: KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'backspace'];

interface AmountKeypadProps {
  onKey: (key: KeypadKey) => void;
  disabled?: boolean;
  /** Id of the amount field the keypad writes into. */
  controls: string;
}

/** Stitch 3x4 numeric keypad (mobile only): digits, decimal comma and backspace. */
export function AmountKeypad({ onKey, disabled, controls }: AmountKeypadProps) {
  return (
    <div role='group' aria-label='Teclado numérico' className='grid grid-cols-3 gap-1 pt-1'>
      {KEYS.map((key) => (
        <button
          key={key}
          type='button'
          onClick={() => onKey(key)}
          disabled={disabled}
          aria-controls={controls}
          aria-label={key === 'backspace' ? 'Borrar dígito' : key === ',' ? 'Coma decimal' : undefined}
          className='flex min-h-11 touch-manipulation items-center justify-center rounded-sm bg-background text-title tabular-nums text-foreground transition-colors duration-150 hover:bg-muted active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50'
        >
          {key === 'backspace' ? <Delete className='h-5 w-5' aria-hidden='true' /> : key}
        </button>
      ))}
    </div>
  );
}
