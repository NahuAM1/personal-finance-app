import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  Bike,
  Briefcase,
  Bus,
  Car,
  Clapperboard,
  CreditCard,
  Dumbbell,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  KeyRound,
  Laptop,
  Plane,
  Receipt,
  Shirt,
  ShoppingCart,
  Store,
  Tag,
  TrendingUp,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { normalizeText } from '@/lib/movements';
import type { Transaction } from '@/types/database';

// Keys are normalized (lowercase, no accents) category names from public/constants.ts.
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  compras: ShoppingCart,
  supermercado: ShoppingCart,
  servicios: Receipt,
  salidas: UtensilsCrossed,
  delivery: Bike,
  auto: Car,
  transporte: Bus,
  deporte: Dumbbell,
  entretenimiento: Clapperboard,
  salud: HeartPulse,
  ropa: Shirt,
  tecnologia: Laptop,
  educacion: GraduationCap,
  hogar: Home,
  viajes: Plane,
  salario: Wallet,
  freelance: Briefcase,
  inversiones: TrendingUp,
  alquiler: KeyRound,
  venta: Store,
  bono: Award,
  regalo: Gift,
  otros: Tag,
};

/** Icon of the movement category, falling back to the movement type icon. */
export function getCategoryIcon(transaction: Pick<Transaction, 'category' | 'type'>): LucideIcon {
  const icon = CATEGORY_ICONS[normalizeText(transaction.category)];
  if (icon) return icon;
  if (transaction.type === 'income') return ArrowDownLeft;
  if (transaction.type === 'credit') return CreditCard;
  return ArrowUpRight;
}
