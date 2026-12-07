'use client';

import type { ReactNode } from 'react';
import { Lock, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
import { RateInput } from '@/components/currency/rate-input';
import { parseDecimal, type MoneyInputState } from '@/lib/currency/money-input';
import { applyKeypadKey, formatAmountDisplay } from '@/lib/new-movement/keypad';
import { otherCurrencies, quickCurrencies, selectCurrency } from '@/lib/new-movement/currency-options';
import type { DraftField, MovementKind } from '@/lib/new-movement/draft';
import { cn } from '@/lib/utils';
import { AmountKeypad } from './amount-keypad';
import { CategoryChips } from './category-chips';
import { CurrencyPills } from './currency-pills';

export type MovementDateField =
  | { mode: 'today'; value: string; label: string }
  | { mode: 'editable'; value: string; onChange: (date: string) => void };

export interface MovementFormProps {
  kind: MovementKind;
  money: MoneyInputState;
  category: string;
  description: string;
  categories: string[];
  date: MovementDateField;
  baseCurrency: string;
  onMoneyChange: (money: MoneyInputState) => void;
  onCategoryChange: (category: string) => void;
  onDescriptionChange: (description: string) => void;
  /** Mobile: the amount is written with the on-screen keypad and the OS keyboard stays closed. */
  useKeypad: boolean;
  /** Amount, currency, keypad and date cannot change (edit lock). */
  locked: boolean;
  lockReason?: string;
  /** Amount and currency are disabled while the base currency is being reconverted. */
  reconverting: boolean;
  /** False keeps the stored rate of an edited movement until its currency or date changes. */
  autoFetchRate: boolean;
  errors: Partial<Record<DraftField, string>>;
  /** Mic and camera buttons of the amount card. */
  actions?: ReactNode;
  submitLabel: string;
  submitting: boolean;
  onSubmit: () => void;
}

const AMOUNT_FIELD =
  'h-auto min-w-0 flex-1 border-0 bg-transparent px-0 py-0 text-display md:text-display tabular-nums text-foreground placeholder:text-subtle hover:border-0 focus-visible:ring-0 disabled:opacity-60';

const FIELD_LABEL = 'text-label text-muted-foreground';
const PLACEHOLDERS: Record<MovementKind, string> = {
  expense: 'Ej. Almuerzo, Uber, Supermercado',
  income: 'Ej. Sueldo, Venta, Freelance',
};

/** Body of the "Nuevo movimiento" sheet: amount card, categories, description, date, keypad, Guardar. */
export function MovementForm({
  kind,
  money,
  category,
  description,
  categories,
  date,
  baseCurrency,
  onMoneyChange,
  onCategoryChange,
  onDescriptionChange,
  useKeypad,
  locked,
  lockReason,
  reconverting,
  autoFetchRate,
  errors,
  actions,
  submitLabel,
  submitting,
  onSubmit,
}: MovementFormProps) {
  const amountId = `${kind}-amount`;
  const descriptionId = `${kind}-description`;
  const dateId = `${kind}-date`;
  const currency = money.currency ?? baseCurrency;
  const amountDisabled = locked || reconverting;
  const amountNumber = parseDecimal(money.amount);

  const errorProps = (field: DraftField, id: string) =>
    errors[field]
      ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` }
      : {};

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className='flex min-w-0 flex-col'
    >
      <div className='flex min-w-0 flex-col gap-4 px-4 pb-4 sm:px-6'>
        {locked && lockReason && (
          <p role='note' className='flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-label text-muted-foreground'>
            <Lock className='mt-0.5 h-3.5 w-3.5 shrink-0' aria-hidden='true' />
            <span>{lockReason}</span>
          </p>
        )}

        {/* Amount card: currency pills, voice and camera, big amount */}
        <div className='flex min-w-0 flex-col gap-2 rounded-md border bg-background p-4'>
          <div className='flex min-w-0 items-center justify-between gap-2'>
            <CurrencyPills
              value={currency}
              quick={quickCurrencies(baseCurrency)}
              others={otherCurrencies(baseCurrency)}
              onChange={(next) => onMoneyChange(selectCurrency(money, next, baseCurrency))}
              disabled={amountDisabled}
              selectId={`${kind}-currency`}
            />
            {actions && <div className='flex shrink-0 items-center gap-1'>{actions}</div>}
          </div>

          <div className='flex min-w-0 items-baseline gap-2 pt-1'>
            <Label htmlFor={amountId} className='sr-only'>
              Monto
            </Label>
            <span className='shrink-0 text-headline text-muted-foreground' aria-hidden='true'>
              {currency}
            </span>
            {useKeypad ? (
              <Input
                id={amountId}
                name={amountId}
                readOnly
                inputMode='none'
                placeholder='0'
                value={formatAmountDisplay(money.amount)}
                disabled={amountDisabled}
                autoComplete='off'
                className={cn(AMOUNT_FIELD, 'cursor-default caret-transparent')}
                {...errorProps('amount', amountId)}
              />
            ) : (
              <NumericInput
                id={amountId}
                name={amountId}
                placeholder='0'
                value={money.amount}
                onChange={(event) => onMoneyChange({ ...money, amount: event.target.value })}
                disabled={amountDisabled}
                min={0}
                className={AMOUNT_FIELD}
                {...errorProps('amount', amountId)}
              />
            )}
          </div>
          {errors.amount && (
            <p id={`${amountId}-error`} className='text-label text-destructive'>
              {errors.amount}
            </p>
          )}
        </div>

        <RateInput
          currency={currency}
          value={{ rate: money.rate, rateSource: money.rateSource }}
          onChange={(next) => onMoneyChange({ ...money, ...next })}
          date={date.value}
          amount={Number.isFinite(amountNumber) ? amountNumber : null}
          idPrefix={kind}
          disabled={locked}
          autoFetch={autoFetchRate}
          targetCurrency={baseCurrency}
        />

        <CategoryChips
          categories={categories}
          value={category}
          onChange={onCategoryChange}
          idPrefix={kind}
          error={errors.category}
        />

        <div className='grid grid-cols-1 gap-3'>
          <div className='flex min-w-0 flex-col gap-1'>
            <Label htmlFor={descriptionId} className={FIELD_LABEL}>
              Descripción
            </Label>
            <Input
              id={descriptionId}
              name={descriptionId}
              placeholder={PLACEHOLDERS[kind]}
              value={description}
              onChange={(event) => onDescriptionChange(event.target.value)}
              autoComplete='off'
              enterKeyHint='done'
              {...errorProps('description', descriptionId)}
            />
            {errors.description && (
              <p id={`${descriptionId}-error`} className='text-label text-destructive'>
                {errors.description}
              </p>
            )}
          </div>

          <div className='flex min-w-0 flex-col gap-1'>
            <Label htmlFor={dateId} className={FIELD_LABEL}>
              Fecha
            </Label>
            {date.mode === 'today' ? (
              <Input id={dateId} name={dateId} value={date.label} readOnly className='cursor-default' />
            ) : (
              <Input
                id={dateId}
                name={dateId}
                type='date'
                value={date.value}
                onChange={(event) => date.onChange(event.target.value)}
                disabled={locked}
                {...errorProps('date', dateId)}
              />
            )}
            {errors.date && (
              <p id={`${dateId}-error`} className='text-label text-destructive'>
                {errors.date}
              </p>
            )}
          </div>
        </div>

        {useKeypad && (
          <AmountKeypad
            controls={amountId}
            disabled={amountDisabled}
            onKey={(key) => onMoneyChange({ ...money, amount: applyKeypadKey(money.amount, key) })}
          />
        )}
      </div>

      <div className='sticky bottom-0 border-t bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pb-6'>
        <Button type='submit' size='lg' className='w-full' disabled={submitting}>
          {submitting && <Loader2 className='animate-spin motion-reduce:animate-none' aria-hidden='true' />}
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
