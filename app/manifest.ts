import type { MetadataRoute } from 'next';
import { THEME_COLORS } from '@/lib/theme';

/** Web app manifest: makes Personal Wallet installable as a standalone app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Personal Wallet',
    short_name: 'Wallet',
    description: 'Gestiona tus finanzas de manera inteligente',
    lang: 'es-AR',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: THEME_COLORS.light,
    theme_color: THEME_COLORS.light,
    categories: ['finance', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
