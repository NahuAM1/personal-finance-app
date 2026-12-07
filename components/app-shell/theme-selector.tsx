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

interface ThemeSelectorProps {
  /** Id of the visible label of the row that holds the control; without it the group is named "Tema". */
  labelledBy?: string;
}

/**
 * Compact Claro / Oscuro / Sistema segmented control (next-themes) for the trailing side of a
 * settings row. A switch cannot express "Sistema", so the three options stay; on mobile only the
 * icons show and the names stay available to screen readers.
 */
export function ThemeSelector({ labelledBy }: ThemeSelectorProps) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  // The stored theme is only known on the client; avoid a hydration mismatch.
  useEffect(() => setMounted(true), []);

  return (
    <div
      role='radiogroup'
      aria-label={labelledBy ? undefined : 'Tema'}
      aria-labelledby={labelledBy}
      className='inline-grid shrink-0 grid-cols-3 gap-0.5 rounded-md border bg-muted p-0.5'
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const selected = mounted && theme === value;
        return (
          <button
            key={value}
            type='button'
            role='radio'
            aria-checked={selected}
            title={label}
            onClick={() => setTheme(value)}
            className={cn(
              'flex h-10 min-w-11 items-center justify-center gap-1.5 rounded-sm px-2 text-label transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              selected ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Icon className='h-4 w-4' aria-hidden='true' />
            <span className='sr-only sm:not-sr-only'>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
