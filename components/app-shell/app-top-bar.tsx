'use client';

import Image from 'next/image';
import { ArrowLeft } from 'lucide-react';
import Logo from '@/assets/images/logo.svg';
import { useAuth } from '@/contexts/auth-context';
import { NotificationBell } from '@/components/notification-bell';
import { UserProfile } from '@/components/user-profile';
import { OfflineBanner } from './offline-banner';
import { TAB_TITLES, parentTab, type AppTab } from './nav-items';
import { TopBarActionSlot } from './top-bar-action';

interface AppTopBarProps {
  activeTab: AppTab;
  onNavigate: (tab: AppTab) => void;
}

function firstName(fullName: string | undefined, email: string | undefined): string {
  const name = fullName?.trim().split(/\s+/)[0];
  if (name) return name;
  return email?.split('@')[0] ?? '';
}

/** Sticky header below the status bar: brand and greeting on Inicio, section title elsewhere. */
export function AppTopBar({ activeTab, onNavigate }: AppTopBarProps) {
  const { user } = useAuth();
  const parent = parentTab(activeTab);
  const isHome = activeTab === 'dashboard';
  const greeting = firstName(user?.user_metadata?.full_name, user?.email);

  return (
    <header className='sticky top-0 z-30 border-b bg-background/95 pt-safe backdrop-blur-md'>
      <div className='mx-auto flex min-h-14 max-w-5xl items-center justify-between gap-2 px-4 lg:px-8'>
        <div className='flex min-w-0 items-center gap-2'>
          {parent && (
            <button
              type='button'
              onClick={() => onNavigate(parent)}
              aria-label={`Volver a ${TAB_TITLES[parent]}`}
              className='-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden'
            >
              <ArrowLeft className='h-5 w-5' aria-hidden='true' />
            </button>
          )}

          {isHome ? (
            <div className='flex min-w-0 items-center gap-2.5'>
              <Image src={Logo} alt='' width={36} height={36} className='h-9 w-9 shrink-0 lg:hidden' priority />
              <div className='min-w-0'>
                <h1 className='truncate text-title text-foreground'>
                  <span className='lg:hidden'>Personal Wallet</span>
                  <span className='hidden lg:inline'>Inicio</span>
                </h1>
                {greeting && (
                  <p className='truncate text-label text-muted-foreground'>Hola, {greeting}</p>
                )}
              </div>
            </div>
          ) : (
            <h1 className='truncate text-headline-sm text-foreground'>{TAB_TITLES[activeTab]}</h1>
          )}
        </div>

        <div className='flex shrink-0 items-center gap-1'>
          <TopBarActionSlot />
          <NotificationBell />
          <UserProfile onOpenSettings={() => onNavigate('more')} />
        </div>
      </div>
      <OfflineBanner />
    </header>
  );
}
