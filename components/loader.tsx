'use client';

import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import Logo from '@/assets/images/logo.svg';
import SmartPocketLogo from '@/assets/images/smartPocketLogo.svg';

const themes = {
  default: {
    logo: Logo,
    alt: 'Personal Wallet',
    label: 'Personal Wallet',
    container: 'fixed inset-0 flex flex-col items-center justify-center bg-background px-4',
    logoSize: 80,
  },
  smartpocket: {
    logo: SmartPocketLogo,
    alt: 'SmartPocket',
    label: 'SmartPocket',
    // The `smartpocket` scope (app/globals.css) turns the primary token purple
    container: 'smartpocket flex flex-col items-center justify-center min-h-[60vh] px-4',
    logoSize: 64,
  },
} as const;

export function Loader() {
  const pathname = usePathname();
  const t = pathname?.startsWith('/smartpocket') ? themes.smartpocket : themes.default;

  return (
    <div className={t.container}>
      <Image
        src={t.logo}
        width={t.logoSize}
        height={t.logoSize}
        alt={t.alt}
      />

      <Loader2 className="mt-8 h-6 w-6 animate-spin text-primary" aria-hidden="true" />

      {/* Loading text */}
      <div className="mt-4 text-center">
        <p className="text-sm font-medium text-muted-foreground">Cargando...</p>
        <p className="mt-1 text-label text-subtle">{t.label}</p>
      </div>
    </div>
  );
}
