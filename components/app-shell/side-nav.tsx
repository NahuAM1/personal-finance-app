'use client';

import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/auth-context';
import { USER_ROLES } from '@/types/database';
import SmartPocketLogo from '@/assets/images/smartPocketLogo.svg';
import Logo from '@/assets/images/logo.svg';
import { SIDE_NAV_ITEMS, type AppTab } from './nav-items';

interface SideNavProps {
  activeTab: AppTab;
  onNavigate: (tab: AppTab) => void;
}

/** Desktop navigation: every section in one persistent column. */
export function SideNav({ activeTab, onNavigate }: SideNavProps) {
  const { role } = useAuth();
  const canUseSmartPocket = role === USER_ROLES.PREMIUM || role === USER_ROLES.ADMIN;

  return (
    <aside className='fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-card lg:flex'>
      <div className='flex h-16 items-center gap-2.5 px-5'>
        <Image src={Logo} alt='' width={36} height={36} className='h-9 w-9 shrink-0' priority />
        <span className='text-title text-foreground'>Personal Wallet</span>
      </div>

      <nav aria-label='Navegación principal' className='flex-1 overflow-y-auto px-3 py-2'>
        <ul className='space-y-1'>
          {SIDE_NAV_ITEMS.map(({ tab, label, icon: Icon }) => {
            const active = activeTab === tab;
            return (
              <li key={tab}>
                <button
                  type='button'
                  onClick={() => onNavigate(tab)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-11 w-full items-center gap-3 rounded-md px-3 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-brand-soft font-semibold text-primary'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <Icon className='h-[18px] w-[18px] shrink-0' aria-hidden='true' />
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {canUseSmartPocket && (
        <div className='border-t p-3'>
          <Link
            href='/smartpocket'
            className='flex h-11 items-center gap-3 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          >
            <Image src={SmartPocketLogo} alt='' width={18} height={18} className='h-[18px] w-[18px]' />
            SmartPocket
          </Link>
        </div>
      )}
    </aside>
  );
}
