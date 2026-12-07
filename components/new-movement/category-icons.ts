import {
  Award,
  Bike,
  Briefcase,
  Bus,
  Car,
  Clapperboard,
  Coffee,
  Dumbbell,
  GraduationCap,
  HeartPulse,
  Home,
  KeyRound,
  Laptop,
  Laptop2,
  MoreHorizontal,
  Shirt,
  ShoppingCart,
  Store,
  Tag,
  TrendingUp,
  Gift,
  Zap,
  type LucideIcon,
} from 'lucide-react';

/** Presentation only: an icon per category of public/constants.ts (expense and income lists). */
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  // Expenses
  Compras: ShoppingCart,
  Servicios: Zap,
  Salidas: Coffee,
  Delivery: Bike,
  Auto: Car,
  Transporte: Bus,
  Deporte: Dumbbell,
  Entretenimiento: Clapperboard,
  Salud: HeartPulse,
  Ropa: Shirt,
  Tecnología: Laptop,
  Educación: GraduationCap,
  Hogar: Home,
  Otros: MoreHorizontal,
  // Income
  Salario: Briefcase,
  Freelance: Laptop2,
  Inversiones: TrendingUp,
  Alquiler: KeyRound,
  Venta: Store,
  Bono: Award,
  Regalo: Gift,
};

export function categoryIcon(category: string): LucideIcon {
  return CATEGORY_ICONS[category] ?? Tag;
}
