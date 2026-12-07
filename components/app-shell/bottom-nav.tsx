'use client';

import { cn } from '@/lib/utils';
import { BOTTOM_NAV_ITEMS, bottomNavOwner, type AppTab } from './nav-items';

interface BottomNavProps {
  activeTab: AppTab;
  onNavigate: (tab: AppTab) => void;
}

/** Mobile/PWA bottom navigation, thumb-reachable and above the home indicator. */
export function BottomNav({ activeTab, onNavigate }: BottomNavProps) {
  const owner = bottomNavOwner(activeTab);

  return (
    <nav
      aria-label='Navegación principal'
      className='fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 pb-safe backdrop-blur-md lg:hidden'
    >
      <ul className='mx-auto grid h-bottom-nav max-w-lg grid-cols-4 px-2'>
        {BOTTOM_NAV_ITEMS.map(({ tab, label, icon: Icon }) => {
          const active = owner === tab;
          return (
            <li key={tab} className='flex'>
              <button
                type='button'
                onClick={() => onNavigate(tab)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex flex-1 flex-col items-center justify-center gap-1 rounded-md text-label-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <span
                  className={cn(
                    'flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-150',
                    active && 'bg-brand-soft'
                  )}
                >
                  <Icon className='h-5 w-5' aria-hidden='true' strokeWidth={active ? 2.4 : 2} />
                </span>
                <span className={cn(active && 'font-semibold')}>{label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
