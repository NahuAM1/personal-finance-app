'use client';

import { CloudOff } from 'lucide-react';
import { useOnlineStatus } from '@/hooks/use-online-status';

/** Subtle notice shown while the device has no connection. */
export function OfflineBanner() {
  const online = useOnlineStatus();
  if (online) return null;

  return (
    <div
      role='status'
      aria-live='polite'
      className='flex items-center justify-center gap-1.5 border-t bg-muted px-4 py-1.5 text-label text-muted-foreground'
    >
      <CloudOff className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
      Sin conexión - mostrando datos guardados
    </div>
  );
}
