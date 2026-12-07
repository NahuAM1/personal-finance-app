'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowDownUp,
  BarChart2,
  ChevronRight,
  Coins,
  CreditCard,
  Crown,
  Download,
  History,
  LayoutDashboard,
  LogOut,
  Sparkles,
  Star,
  SunMoon,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { useCurrency } from '@/hooks/use-currency';
import { usePwaInstall } from '@/hooks/use-pwa-install';
import { USER_ROLES, type UserRole } from '@/types/database';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { AdminUsersDialog } from '@/components/admin-users-dialog';
import { ChartPreferencesDialog } from '@/components/chart-preferences-dialog';
import { SectionsPreferencesDialog } from '@/components/sections-preferences-dialog';
import { DataPortabilityDialog } from '@/components/data-portability-dialog';
import { CurrencySettingsDialog } from '@/components/currency/currency-settings-dialog';
import { CardsManagerDialog } from '@/components/cards-manager';
import { AiSettingsDialog } from '@/components/ai-settings/ai-settings-dialog';
import { SETTINGS_TEXTS as AI_SETTINGS_TEXTS } from '@/components/ai-settings/texts';
import SmartPocketLogo from '@/assets/images/smartPocketLogo.svg';
import { MODULE_ITEMS, type AppTab, type NavItem } from './nav-items';
import { ThemeSelector } from './theme-selector';
import { IosInstallDialog } from './ios-install-dialog';
import { TopBarAction } from './top-bar-action';

type SettingsDialog = 'admin' | 'charts' | 'sections' | 'data' | 'currency' | 'cards' | 'install' | 'ai';

interface ModuleTileItem extends NavItem {
  tone: 'brand' | 'neutral';
}

/** Stitch "Módulos": the three modules plus Historial, which opens the full list of movements. */
const MODULE_TILES: readonly ModuleTileItem[] = [
  ...MODULE_ITEMS.map((item) => ({ ...item, tone: 'brand' as const })),
  { tab: 'history', label: 'Historial', icon: History, tone: 'neutral' },
];

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface MoreScreenProps {
  onNavigate: (tab: AppTab) => void;
  /** "Conectar tu IA" asked for Tu IA (lib/ai/settings/connect-ai.ts): it opens once. */
  aiSettingsRequested?: boolean;
  onAiSettingsShown?: () => void;
}

function SectionTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className='text-sm font-medium text-muted-foreground'>
      {children}
    </h2>
  );
}

function RoleBadge({ role }: { role: UserRole }) {
  if (role === USER_ROLES.ADMIN) {
    return (
      <Badge variant='warning'>
        <Crown className='h-3 w-3' aria-hidden='true' /> Admin
      </Badge>
    );
  }
  if (role === USER_ROLES.PREMIUM) {
    return (
      <Badge>
        <Star className='h-3 w-3' aria-hidden='true' /> Premium
      </Badge>
    );
  }
  return <Badge variant='secondary'>Free</Badge>;
}

function ModuleTile({ item, onSelect }: { item: ModuleTileItem; onSelect: () => void }) {
  const Icon = item.icon;
  return (
    <button
      type='button'
      onClick={onSelect}
      className={cn(
        // Four columns from sm are too narrow for icon and label side by side, so the tile stacks.
        'flex min-h-[60px] min-w-0 items-center gap-3 rounded-md border bg-card p-3 text-left transition-colors hover:border-brand-border sm:flex-col sm:items-start sm:gap-2',
        FOCUS_RING
      )}
    >
      <span
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
          item.tone === 'brand' ? 'bg-brand-soft text-primary' : 'bg-muted text-foreground'
        )}
      >
        <Icon className='h-5 w-5' aria-hidden='true' />
      </span>
      <span className='max-w-full truncate text-title-sm text-foreground'>{item.label}</span>
    </button>
  );
}

function SmartPocketRow() {
  return (
    <Link
      href='/smartpocket'
      className={cn(
        'col-span-2 flex min-h-[60px] items-center gap-3 rounded-md border border-brand-border bg-card p-3 transition-colors hover:bg-muted sm:col-span-4',
        FOCUS_RING
      )}
    >
      <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft'>
        <Image src={SmartPocketLogo} alt='' width={24} height={24} className='h-6 w-6' />
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block text-title-sm text-foreground'>SmartPocket</span>
        <span className='block truncate text-xs text-muted-foreground'>Tickets, compras y recomendaciones</span>
      </span>
      <ChevronRight className='h-5 w-5 shrink-0 text-muted-foreground' aria-hidden='true' />
    </Link>
  );
}

interface SettingsRowProps {
  icon: LucideIcon;
  label: string;
  /** Current value shown instead of the chevron, as "ARS" in Moneda base. */
  value?: string;
  onClick: () => void;
}

function SettingsRow({ icon: Icon, label, value, onClick }: SettingsRowProps) {
  return (
    <li>
      <button
        type='button'
        onClick={onClick}
        className={cn(
          'flex min-h-[52px] w-full items-center gap-3 px-4 py-3 text-left text-sm text-foreground transition-colors hover:bg-muted focus-visible:ring-inset',
          FOCUS_RING
        )}
      >
        <Icon className='h-5 w-5 shrink-0 text-muted-foreground' aria-hidden='true' />
        <span className='min-w-0 flex-1 truncate'>{label}</span>
        {value ? (
          <span className='text-label text-primary'>{value}</span>
        ) : (
          <ChevronRight className='h-5 w-5 shrink-0 text-muted-foreground' aria-hidden='true' />
        )}
      </button>
    </li>
  );
}

function ThemeRow() {
  return (
    <li className='flex min-h-[52px] items-center gap-3 px-4 py-1.5'>
      <SunMoon className='h-5 w-5 shrink-0 text-muted-foreground' aria-hidden='true' />
      <span id='more-theme-label' className='min-w-0 flex-1 truncate text-sm text-foreground'>
        Tema
      </span>
      <ThemeSelector labelledBy='more-theme-label' />
    </li>
  );
}

function SignOutRow({ account, onSignOut }: { account: string; onSignOut: () => void }) {
  return (
    <li>
      <button
        type='button'
        onClick={onSignOut}
        className={cn(
          'flex min-h-[52px] w-full items-center gap-3 px-4 py-3 text-left text-destructive transition-colors hover:bg-error-container focus-visible:ring-inset',
          FOCUS_RING
        )}
      >
        <LogOut className='h-5 w-5 shrink-0' aria-hidden='true' />
        <span className='min-w-0 flex-1'>
          <span className='block text-sm font-medium'>Cerrar sesión</span>
          {account && <span className='block truncate text-label text-muted-foreground'>{account}</span>}
        </span>
      </button>
    </li>
  );
}

/** "Más" (Stitch): Módulos tiles and the Configuración list, with the role badge in the top bar. */
export function MoreScreen({ onNavigate, aiSettingsRequested = false, onAiSettingsShown }: MoreScreenProps) {
  const { user, signOut, role, isAdmin } = useAuth();
  const { baseCurrency } = useCurrency();
  const [openDialog, setOpenDialog] = useState<SettingsDialog | null>(null);
  const { mode: installMode, install } = usePwaInstall();

  useEffect(() => {
    if (!aiSettingsRequested) return;
    setOpenDialog('ai');
    onAiSettingsShown?.();
  }, [aiSettingsRequested, onAiSettingsShown]);

  if (!user) return null;

  const account = [user.user_metadata?.full_name, user.email].filter(Boolean).join(' · ');
  const dialogProps = (dialog: SettingsDialog) => ({
    open: openDialog === dialog,
    onOpenChange: (open: boolean) => setOpenDialog(open ? dialog : null),
  });

  const handleSignOut = async () => {
    const { error } = await signOut();
    if (error) toast.error('No se pudo cerrar sesión. Revisá tu conexión e intentá de nuevo.');
  };

  return (
    <div className='mx-auto max-w-2xl space-y-4 lg:space-y-6'>
      <TopBarAction>
        <RoleBadge role={role} />
      </TopBarAction>

      <section aria-labelledby='more-modules' className='space-y-2'>
        <SectionTitle id='more-modules'>Módulos</SectionTitle>
        <div className='grid grid-cols-2 gap-3 sm:grid-cols-4'>
          {MODULE_TILES.map((item) => (
            <ModuleTile key={item.tab} item={item} onSelect={() => onNavigate(item.tab)} />
          ))}
          <SmartPocketRow />
        </div>
      </section>

      <section aria-labelledby='more-settings' className='space-y-2'>
        <SectionTitle id='more-settings'>Configuración</SectionTitle>
        <ul className='divide-y overflow-hidden rounded-md border bg-card'>
          <SettingsRow icon={CreditCard} label='Mis tarjetas' onClick={() => setOpenDialog('cards')} />
          <SettingsRow icon={Coins} label='Moneda base' value={baseCurrency} onClick={() => setOpenDialog('currency')} />
          <SettingsRow icon={Sparkles} label={AI_SETTINGS_TEXTS.title} onClick={() => setOpenDialog('ai')} />
          <SettingsRow icon={BarChart2} label='Gráficos del inicio' onClick={() => setOpenDialog('charts')} />
          <SettingsRow icon={LayoutDashboard} label='Secciones del inicio' onClick={() => setOpenDialog('sections')} />
          <SettingsRow icon={ArrowDownUp} label='Exportar / importar datos' onClick={() => setOpenDialog('data')} />
          {isAdmin && <SettingsRow icon={Users} label='Gestionar usuarios' onClick={() => setOpenDialog('admin')} />}
          {(installMode === 'prompt' || installMode === 'ios') && (
            <SettingsRow
              icon={Download}
              label='Instalar app'
              onClick={() => (installMode === 'prompt' ? void install() : setOpenDialog('install'))}
            />
          )}
          <ThemeRow />
          <SignOutRow account={account} onSignOut={handleSignOut} />
        </ul>
      </section>

      <AdminUsersDialog {...dialogProps('admin')} />
      <ChartPreferencesDialog {...dialogProps('charts')} />
      <SectionsPreferencesDialog {...dialogProps('sections')} />
      <DataPortabilityDialog {...dialogProps('data')} />
      <CurrencySettingsDialog {...dialogProps('currency')} />
      <CardsManagerDialog {...dialogProps('cards')} />
      <IosInstallDialog {...dialogProps('install')} />
      <AiSettingsDialog {...dialogProps('ai')} />
    </div>
  );
}
