import type React from 'react';
import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { FormProvider } from '@/contexts/form-context';
import { AuthProvider } from '@/contexts/auth-context';
import { CurrencyProvider } from '@/contexts/currency-context';
import { AgentProvider } from '@/contexts/agent-context';
import { ThemeProvider } from '@/components/theme-provider';
import { THEME_COLORS } from '@/lib/theme';
import { Toaster } from '@/components/ui/sonner';
import './globals.css';

export const metadata: Metadata = {
  title: 'Personal Wallet',
  description: 'Gestiona tus finanzas de manera inteligente',
  icons: {
    icon: '/favicon.ico',
    apple: '/icons/apple-touch-icon.png',
  },
  applicationName: 'Personal Wallet',
  // iOS: open from the home screen without Safari chrome.
  appleWebApp: {
    capable: true,
    title: 'Wallet',
    statusBarStyle: 'default',
  },
  authors: [{ name: 'Personal Wallet Team' }],
  keywords: ['finanzas', 'presupuesto', 'gastos', 'ingresos', 'ahorro'],
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: THEME_COLORS.light },
    { media: '(prefers-color-scheme: dark)', color: THEME_COLORS.dark },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  colorScheme: 'light dark',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang='es' className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <body className={GeistSans.className}>
        <ThemeProvider attribute='class' defaultTheme='system' enableSystem disableTransitionOnChange>
        <AuthProvider>
        <CurrencyProvider>
        <FormProvider>
        <AgentProvider>
          {children}
          <Toaster
            richColors
            position='top-center'
            offset='calc(env(safe-area-inset-top) + 0.75rem)'
            toastOptions={{
              role: 'status',
              'aria-live': 'polite',
            }}
          />
        </AgentProvider>
        </FormProvider>
        </CurrencyProvider>
        </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
