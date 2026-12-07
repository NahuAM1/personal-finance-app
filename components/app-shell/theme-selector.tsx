'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const OPTIONS: ReadonlyArray<{ value: 'light' | 'dark' | 'system'; label: string; icon: LucideIcon }> = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Oscuro', icon: Moon },
  { value: 'system', label: 'Sistema', icon: Monitor },
];

/** Claro / Oscuro / Sistema segmented control (shadcn + next-themes). */
export function ThemeSelector() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  // The stored theme is only known on the client; avoid a hydration mismatch.
  useEffect(() => setMounted(true), []);

  return (
    <div role='radiogroup' aria-label='Tema' className='grid grid-cols-3 gap-1 rounded-md border bg-muted p-1'>
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const selected = mounted && theme === value;
        return (
          <button
            key={value}
            type='button'
            role='radio'
            aria-checked={selected}
            onClick={() => setTheme(value)}
            className={cn(
              'flex min-h-10 items-center justify-center gap-1.5 rounded-sm text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              selected
                ? 'bg-card font-semibold text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Icon className='h-4 w-4' aria-hidden='true' />
            {label}
          </button>
        );
      })}
    </div>
  );
}
