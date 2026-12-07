'use client';

import * as SelectPrimitive from '@radix-ui/react-select';
import { ChevronDown } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectValue } from '@/components/ui/select';
import { CURRENCY_LABELS, isSupportedCurrency } from '@/lib/currency/currencies';
import { cn } from '@/lib/utils';

interface CurrencyPillsProps {
  /** Selected currency code (the base currency when the draft stores null). */
  value: string;
  onChange: (currency: string) => void;
  quick: string[];
  others: string[];
  disabled?: boolean;
  /** Id of the "Otra" trigger (keeps the old `expense-currency` / `income-currency` ids). */
  selectId: string;
}

const PILL =
  'inline-flex min-h-9 items-center justify-center gap-1 rounded-full px-3 text-label transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50';
const PILL_ON = 'bg-brand-soft text-primary';
const PILL_OFF = 'text-muted-foreground hover:text-foreground';

/** Stitch currency switch: pills for the base currency and USD, "Otra" for every other currency. */
export function CurrencyPills({ value, onChange, quick, others, disabled, selectId }: CurrencyPillsProps) {
  const isOther = !quick.includes(value);

  return (
    <div role='group' aria-label='Moneda' className='inline-flex min-w-0 rounded-full border bg-muted p-0.5'>
      {quick.map((code) => (
        <button
          key={code}
          type='button'
          aria-pressed={value === code}
          onClick={() => onChange(code)}
          disabled={disabled}
          className={cn(PILL, value === code ? PILL_ON : PILL_OFF)}
        >
          {code}
        </button>
      ))}
      <Select value={isOther ? value : ''} onValueChange={onChange} disabled={disabled}>
        <SelectPrimitive.Trigger
          id={selectId}
          aria-label='Otra moneda'
          className={cn(PILL, isOther ? PILL_ON : PILL_OFF)}
        >
          <SelectValue placeholder='Otra'>{isOther ? value : 'Otra'}</SelectValue>
          <ChevronDown className='h-3.5 w-3.5' aria-hidden='true' />
        </SelectPrimitive.Trigger>
        <SelectContent>
          {others.map((code) => (
            <SelectItem key={code} value={code}>
              <span className='font-medium'>{code}</span>
              {isSupportedCurrency(code) && (
                <span className='ml-2 text-muted-foreground'>{CURRENCY_LABELS[code]}</span>
              )}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
