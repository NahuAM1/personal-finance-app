import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { WifiOff } from 'lucide-react';
import Logo from '@/assets/images/logo.svg';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = {
  title: 'Sin conexión | Personal Wallet',
};

/** Shown by the service worker when a screen that was never opened before is requested offline. */
export default function OfflinePage() {
  return (
    <main className='flex min-h-dvh flex-col items-center justify-center gap-6 bg-background px-6 pb-safe pt-safe text-center'>
      <Image src={Logo} alt='Personal Wallet' width={64} height={64} priority />
      <div className='space-y-2'>
        <span className='mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground'>
          <WifiOff className='h-6 w-6' aria-hidden='true' />
        </span>
        <h1 className='text-headline text-foreground'>Sin conexión</h1>
        <p className='mx-auto max-w-sm text-sm text-muted-foreground'>
          Esta pantalla todavía no está guardada en tu dispositivo. En Inicio vas a ver tus últimos datos, y cuando
          vuelvas a tener conexión podés cargar o editar movimientos.
        </p>
      </div>
      <Button asChild size='lg' className='w-full max-w-xs'>
        <Link href='/'>Ir a Inicio</Link>
      </Button>
    </main>
  );
}
