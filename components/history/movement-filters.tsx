'use client';

import { CalendarDays, ChevronDown, Search } from 'lucide-react';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatMonthLabel, type MovementTypeFilter } from '@/lib/movements';

const TYPE_CHIPS: { value: MovementTypeFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'income', label: 'Ingresos' },
  { value: 'expense', label: 'Gastos' },
];

const ALL_MONTHS = 'all';

interface MovementFiltersProps {
  query: string;
  onQueryChange: (query: string) => void;
  type: MovementTypeFilter;
  onTypeChange: (type: MovementTypeFilter) => void;
  /** yyyy-MM or null for every month. */
  month: string | null;
  months: string[];
  onMonthChange: (month: string | null) => void;
  today: Date;
}

/** Stitch search field plus Todos / Ingresos / Gastos chips and the month chip. */
export function MovementFilters({
  query,
  onQueryChange,
  type,
  onTypeChange,
  month,
  months,
  onMonthChange,
  today,
}: MovementFiltersProps) {
  return (
    <div className='flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between'>
      <div className='relative lg:w-full lg:max-w-sm'>
        <Search
          className='pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground'
          aria-hidden='true'
        />
        <Input
          type='search'
          name='movement-search'
          aria-label='Buscar movimientos'
          placeholder='Buscar comercio, categoría o nota...'
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          autoComplete='off'
          className='bg-card pl-10'
        />
      </div>

      <div className='-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0 lg:pb-0'>
        <div role='group' aria-label='Filtrar movimientos' className='flex items-center gap-2'>
          {TYPE_CHIPS.map((chip) => (
            <Chip key={chip.value} selected={type === chip.value} onClick={() => onTypeChange(chip.value)}>
              {chip.label}
            </Chip>
          ))}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Chip selected={month !== null} aria-pressed={undefined} className='bg-card'>
              <CalendarDays className='text-muted-foreground' aria-hidden='true' />
              <span className='sr-only'>Mes: </span>
              {month ? formatMonthLabel(month, today) : 'Mes'}
              <ChevronDown className='text-muted-foreground' aria-hidden='true' />
            </Chip>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end' className='max-h-72 overflow-y-auto'>
            <DropdownMenuLabel>Mes</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={month ?? ALL_MONTHS}
              onValueChange={(value) => onMonthChange(value === ALL_MONTHS ? null : value)}
            >
              <DropdownMenuRadioItem value={ALL_MONTHS}>Todos los meses</DropdownMenuRadioItem>
              {months.map((monthKey) => (
                <DropdownMenuRadioItem key={monthKey} value={monthKey}>
                  {formatMonthLabel(monthKey, today)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
