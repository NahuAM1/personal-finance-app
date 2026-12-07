import {
  Home,
  ArrowLeftRight,
  CreditCard,
  LayoutGrid,
  TrendingUp,
  Receipt,
  Plane,
  PlusCircle,
  type LucideIcon,
} from 'lucide-react';

export type AppTab =
  | 'dashboard'
  | 'history'
  | 'expenses'
  | 'installments'
  | 'growth'
  | 'servicios'
  | 'trips'
  | 'more';

export interface NavItem {
  tab: AppTab;
  label: string;
  icon: LucideIcon;
}

export const APP_TABS: readonly AppTab[] = [
  'dashboard',
  'history',
  'expenses',
  'installments',
  'growth',
  'servicios',
  'trips',
  'more',
];

/** Bottom navigation on mobile: the four destinations of the Stitch design. */
export const BOTTOM_NAV_ITEMS: readonly NavItem[] = [
  { tab: 'dashboard', label: 'Inicio', icon: Home },
  { tab: 'history', label: 'Movimientos', icon: ArrowLeftRight },
  { tab: 'installments', label: 'Cuotas', icon: CreditCard },
  { tab: 'more', label: 'Más', icon: LayoutGrid },
];

/** Modules reached from the "Más" screen on mobile and listed in the desktop sidebar. */
export const MODULE_ITEMS: readonly NavItem[] = [
  { tab: 'growth', label: 'Inversiones', icon: TrendingUp },
  { tab: 'servicios', label: 'Servicios', icon: Receipt },
  { tab: 'trips', label: 'Viajes', icon: Plane },
];

/** Desktop sidebar: every destination in one list. */
export const SIDE_NAV_ITEMS: readonly NavItem[] = [
  BOTTOM_NAV_ITEMS[0],
  BOTTOM_NAV_ITEMS[1],
  { tab: 'expenses', label: 'Nuevo movimiento', icon: PlusCircle },
  BOTTOM_NAV_ITEMS[2],
  ...MODULE_ITEMS,
  { tab: 'more', label: 'Más y ajustes', icon: LayoutGrid },
];

export const TAB_TITLES: Record<AppTab, string> = {
  dashboard: 'Inicio',
  history: 'Movimientos',
  expenses: 'Nuevo movimiento',
  installments: 'Cuotas',
  growth: 'Inversiones',
  servicios: 'Servicios',
  trips: 'Viajes',
  more: 'Más',
};

/** Which bottom-nav destination is highlighted for each tab. */
export function bottomNavOwner(tab: AppTab): AppTab {
  if (tab === 'growth' || tab === 'servicios' || tab === 'trips') return 'more';
  if (tab === 'expenses') return 'history';
  return tab;
}

/** Tabs opened from "Más" show a back arrow to it on mobile. */
export function parentTab(tab: AppTab): AppTab | null {
  if (tab === 'growth' || tab === 'servicios' || tab === 'trips') return 'more';
  if (tab === 'expenses') return 'history';
  return null;
}

export function isAppTab(value: string): value is AppTab {
  return (APP_TABS as readonly string[]).includes(value);
}

const LEGACY_TABS: Record<string, AppTab> = {
  credit: 'installments',
  loans: 'installments',
  plans: 'growth',
  investments: 'growth',
};

/** Restores the tab saved in sessionStorage, migrating values from older versions. */
export function resolveStoredTab(stored: string | null): AppTab {
  if (!stored) return 'dashboard';
  if (isAppTab(stored)) return stored;
  return LEGACY_TABS[stored] ?? 'dashboard';
}
