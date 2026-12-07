'use client';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface PeriodPickerProps {
  month: number;
  year: number;
  months: readonly string[];
  years: readonly number[];
  onMonthChange: (month: number) => void;
  onYearChange: (year: number) => void;
}

const TRIGGER_CLASS: string = 'h-9 w-auto gap-1.5 rounded-full bg-muted px-3 text-label';

/** Compact month and year selects of the Inicio period filter. */
export function PeriodPicker({ month, year, months, years, onMonthChange, onYearChange }: PeriodPickerProps) {
  return (
    <div className='flex items-center gap-2'>
      <Select value={month.toString()} onValueChange={(value: string) => onMonthChange(parseInt(value, 10))}>
        <SelectTrigger aria-label='Mes' className={TRIGGER_CLASS}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {months.map((label: string, index: number) => (
            <SelectItem key={label} value={index.toString()}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={year.toString()} onValueChange={(value: string) => onYearChange(parseInt(value, 10))}>
        <SelectTrigger aria-label='Año' className={TRIGGER_CLASS}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {years.map((option: number) => (
            <SelectItem key={option} value={option.toString()}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
