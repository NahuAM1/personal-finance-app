'use client';

import * as React from 'react';
import { Input } from '@/components/ui/input';
import { normalizeNumericInput } from '@/lib/numeric-input';

export interface NumericInputProps
  extends Omit<React.ComponentProps<typeof Input>, 'type' | 'inputMode' | 'step'> {
  /** Allow one decimal separator. Defaults to true; use false for counts like installments. */
  decimals?: boolean;
  /** Keep a leading minus sign. Defaults to false. */
  allowNegative?: boolean;
}

function toBound(bound: NumericInputProps['min']): number | null {
  if (bound === undefined || bound === '') return null;
  const parsed = Number(bound);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Same rule the browser applied to type="number" fields with min/max. */
export function rangeError(value: string, min: number | null, max: number | null): string {
  if (value === '' || value === '-') return '';
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 'Ingresá un número válido';
  if (min !== null && parsed < min) return `El valor debe ser mayor o igual a ${min}`;
  if (max !== null && parsed > max) return `El valor debe ser menor o igual a ${max}`;
  return '';
}

/**
 * Numbers-only field. Opens the numeric keypad on mobile, accepts both `,` and `.`
 * as decimal separator and always hands `.` to the app (108,8 -> 108.8).
 * min/max keep blocking the form submit as they did on type="number" fields.
 */
const NumericInput = React.forwardRef<HTMLInputElement, NumericInputProps>(
  ({ decimals = true, allowNegative = false, onChange, min, max, value, className, ...props }, ref) => {
    const innerRef = React.useRef<HTMLInputElement | null>(null);
    const minBound = toBound(min);
    const maxBound = toBound(max);

    const setRefs = (node: HTMLInputElement | null) => {
      innerRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    };

    React.useEffect(() => {
      const node = innerRef.current;
      if (!node) return;
      node.setCustomValidity(rangeError(node.value, minBound, maxBound));
    }, [value, minBound, maxBound]);

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const normalized = normalizeNumericInput(event.target.value, { decimals, allowNegative });
      if (normalized !== event.target.value) {
        event.target.value = normalized;
      }
      event.target.setCustomValidity(rangeError(normalized, minBound, maxBound));
      onChange?.(event);
    };

    return (
      <Input
        ref={setRefs}
        type='text'
        inputMode={decimals ? 'decimal' : 'numeric'}
        autoComplete='off'
        value={value}
        className={['tabular-nums', className].filter(Boolean).join(' ')}
        onChange={handleChange}
        {...props}
      />
    );
  }
);
NumericInput.displayName = 'NumericInput';

export { NumericInput };
