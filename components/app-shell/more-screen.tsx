'use client';

import { useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  BarChart2,
  ChevronRight,
  Coins,
  CreditCard,
  Crown,
  Database,
  Download,
  LayoutDashboard,
  LogOut,
  Star,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { useCurrency } from '@/hooks/use-currency';
import { usePwaInstall } from '@/hooks/use-pwa-install';
import { USER_ROLES } from '@/types/database';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { AdminUsersDialog } from '@/components/admin-users-dialog';
import { ChartPreferencesDialog } from '@/components/chart-preferences-dialog';
import { SectionsPreferencesDialog } from '@/components/sections-preferences-dialog';
import { DataPortabilityDialog } from '@/components/data-portability-dialog';
import { CurrencySettingsDialog } from '@/components/currency/currency-settings-dialog';
import { CardsManagerDialog } from '@/components/cards-manager';
import SmartPocketLogo from '@/assets/images/smartPocketLogo.svg';
import { MODULE_ITEMS, type AppTab } from './nav-items';
import { ThemeSelector } from './theme-selector';
import { IosInstallDialog } from './ios-install-dialog';
import { getInitials } from './user-initials';

type SettingsDialog = 'admin' | 'charts' | 'sections' | 'data' | 'currency' | 'cards' | 'install';

interface MoreScreenProps {
  onNavigate: (tab: AppTab) => void;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className='px-1 text-title-sm text-muted-foreground'>{children}</h2>;
}

interface SettingsRowProps {
  icon: LucideIcon;
  label: string;
  value?: string;
  onClick: () => void;
}

function SettingsRow({ icon: Icon, label, value, onClick }: SettingsRowProps) {
  return (
    <li>
      <button
        type='button'
        onClick={onClick}
        className='flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
      >
        <Icon className='h-[18px] w-[18px] shrink-0 text-muted-foreground' aria-hidden='true' />
        <span className='flex-1'>{label}</span>
        {value && <span className='text-label text-muted-foreground'>{value}</span>}
        <ChevronRight className='h-4 w-4 shrink-0 text-subtle' aria-hidden='true' />
      </button>
    </li>
  );
}

/** "Más": modules that do not fit the bottom navigation plus every account setting. */
export function MoreScreen({ onNavigate }: MoreScreenProps) {
  const { user, signOut, role, isAdmin } = useAuth();
  const { baseCurrency } = useCurrency();
  const [openDialog, setOpenDialog] = useState<SettingsDialog | null>(null);
  const { mode: installMode, install } = usePwaInstall();

  if (!user) return null;

  const canUseSmartPocket = role === USER_ROLES.PREMIUM || role === USER_ROLES.ADMIN;
  const fullName = user.user_metadata?.full_name || 'Usuario';
  const dialogProps = (dialog: SettingsDialog) => ({
    open: openDialog === dialog,
    onOpenChange: (open: boolean) => setOpenDialog(open ? dialog : null),
  });

  return (
    <div className='mx-auto max-w-2xl space-y-6'>
      <section className='flex items-center gap-3 rounded-md border bg-card p-4'>
        <Avatar className='h-12 w-12'>
          <AvatarImage src={user.user_metadata?.avatar_url || ''} alt='' />
          <AvatarFallback>{getInitials(user.email || 'U')}</AvatarFallback>
        </Avatar>
        <div className='min-w-0 flex-1'>
          <p className='truncate text-title text-foreground'>{fullName}</p>
          <p className='truncate text-label text-muted-foreground'>{user.email}</p>
        </div>
        {role === USER_ROLES.ADMIN && (
          <Badge variant='warning'>
            <Crown className='h-3 w-3' aria-hidden='true' /> Admin
          </Badge>
        )}
        {role === USER_ROLES.PREMIUM && (
          <Badge>
            <Star className='h-3 w-3' aria-hidden='true' /> Premium
          </Badge>
        )}
        {role !== USER_ROLES.ADMIN && role !== USER_ROLES.PREMIUM && <Badge variant='secondary'>Free</Badge>}
      </section>

      <section className='space-y-2'>
        <SectionTitle>Módulos</SectionTitle>
        <div className='grid grid-cols-2 gap-3 sm:grid-cols-3'>
          {MODULE_ITEMS.map(({ tab, label, icon: Icon }) => (
            <button
              key={tab}
              type='button'
              onClick={() => onNavigate(tab)}
              className='flex min-h-14 items-center gap-3 rounded-md border bg-card px-4 text-left text-sm font-medium text-foreground transition-colors hover:border-brand-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            >
              <span className='flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
                <Icon className='h-[18px] w-[18px]' aria-hidden='true' />
              </span>
              {label}
            </button>
          ))}
        </div>
        {canUseSmartPocket && (
          <Link
            href='/smartpocket'
            className='flex min-h-14 items-center gap-3 rounded-md border bg-card px-4 py-3 transition-colors hover:border-brand-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          >
            <Image src={SmartPocketLogo} alt='' width={36} height={36} className='h-9 w-9 shrink-0' />
            <span className='min-w-0 flex-1'>
              <span className='block text-sm font-medium text-foreground'>SmartPocket</span>
              <span className='block text-label text-muted-foreground'>Tickets, compras y recomendaciones</span>
            </span>
            <ChevronRight className='h-4 w-4 shrink-0 text-subtle' aria-hidden='true' />
          </Link>
        )}
      </section>

      <section className='space-y-2'>
        <SectionTitle>Configuración</SectionTitle>
        <ul className='divide-y overflow-hidden rounded-md border bg-card'>
          <SettingsRow icon={CreditCard} label='Mis tarjetas' onClick={() => setOpenDialog('cards')} />
          <SettingsRow icon={Coins} label='Moneda base' value={baseCurrency} onClick={() => setOpenDialog('currency')} />
          <SettingsRow icon={BarChart2} label='Gráficos del inicio' onClick={() => setOpenDialog('charts')} />
          <SettingsRow icon={LayoutDashboard} label='Secciones del inicio' onClick={() => setOpenDialog('sections')} />
          <SettingsRow icon={Database} label='Exportar / importar datos' onClick={() => setOpenDialog('data')} />
          {isAdmin && <SettingsRow icon={Users} label='Gestionar usuarios' onClick={() => setOpenDialog('admin')} />}
        </ul>
      </section>

      {(installMode === 'prompt' || installMode === 'ios') && (
        <section className='space-y-2'>
          <SectionTitle>App</SectionTitle>
          <ul className='overflow-hidden rounded-md border bg-card'>
            <SettingsRow
              icon={Download}
              label='Instalar app'
              onClick={() => (installMode === 'prompt' ? void install() : setOpenDialog('install'))}
            />
          </ul>
        </section>
      )}

      <section className='space-y-2'>
        <SectionTitle>Tema</SectionTitle>
        <ThemeSelector />
      </section>

      <button
        type='button'
        onClick={async () => {
          const { error } = await signOut();
          if (error) toast.error('No se pudo cerrar sesión. Revisá tu conexión e intentá de nuevo.');
        }}
        className='flex min-h-12 w-full items-center justify-center gap-2 rounded-md border bg-card text-sm font-semibold text-destructive transition-colors hover:bg-error-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      >
        <LogOut className='h-4 w-4' aria-hidden='true' />
        Cerrar sesión
      </button>

      <AdminUsersDialog {...dialogProps('admin')} />
      <ChartPreferencesDialog {...dialogProps('charts')} />
      <SectionsPreferencesDialog {...dialogProps('sections')} />
      <DataPortabilityDialog {...dialogProps('data')} />
      <CurrencySettingsDialog {...dialogProps('currency')} />
      <CardsManagerDialog {...dialogProps('cards')} />
      <IosInstallDialog {...dialogProps('install')} />
    </div>
  );
}
