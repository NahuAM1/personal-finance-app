'use client';

import { useEffect, useRef } from 'react';
import { Chip } from '@/components/ui/chip';
import { categoryIcon } from './category-icons';

interface CategoryChipsProps {
  categories: string[];
  value: string;
  onChange: (category: string) => void;
  /** Id prefix: renders `${idPrefix}-category-label` and `${idPrefix}-category-error`. */
  idPrefix: string;
  error?: string;
}

/**
 * Stitch category picker: chips with icons. One scrollable row on mobile (14 real expense
 * categories would push the rest of the form off screen), wrapped rows from sm.
 */
export function CategoryChips({ categories, value, onChange, idPrefix, error }: CategoryChipsProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const selectedRef = useRef<HTMLButtonElement | null>(null);
  const labelId = `${idPrefix}-category-label`;
  const errorId = `${idPrefix}-category-error`;

  // A category set by voice can sit past the visible part of the row: scroll the row (only the
  // row, never the page behind the sheet) until the selected chip shows.
  useEffect(() => {
    const row = rowRef.current;
    const chip = selectedRef.current;
    if (!row || !chip) return;
    const rowBox = row.getBoundingClientRect();
    const chipBox = chip.getBoundingClientRect();
    if (chipBox.left < rowBox.left || chipBox.right > rowBox.right) {
      row.scrollLeft += chipBox.left - rowBox.left - 16;
    }
  }, [value]);

  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <span id={labelId} className='text-sm font-medium text-foreground'>
        Categoría
      </span>
      <div
        ref={rowRef}
        role='group'
        aria-labelledby={labelId}
        aria-describedby={error ? errorId : undefined}
        className='-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0'
      >
        {categories.map((category) => {
          const Icon = categoryIcon(category);
          const selected = category === value;
          return (
            <Chip
              key={category}
              ref={selected ? selectedRef : undefined}
              selected={selected}
              onClick={() => onChange(category)}
              className='px-3'
            >
              <Icon className={selected ? 'text-primary' : 'text-muted-foreground'} aria-hidden='true' />
              {category}
            </Chip>
          );
        })}
      </div>
      {error && (
        <p id={errorId} className='text-label text-destructive'>
          {error}
        </p>
      )}
    </div>
  );
}
