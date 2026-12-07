'use client';

import type { ReactNode } from 'react';
import { PlusSquare, Share } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface IosInstallDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function Step({ number, children }: { number: number; children: ReactNode }) {
  return (
    <li className='flex items-start gap-3'>
      <span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-label font-semibold text-primary'>
        {number}
      </span>
      <span className='pt-1 text-sm text-foreground'>{children}</span>
    </li>
  );
}

/** Safari has no install prompt: these are the Share menu steps to add the app to the home screen. */
export function IosInstallDialog({ open, onOpenChange }: IosInstallDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>Instalar Personal Wallet</DialogTitle>
          <DialogDescription>
            Agregala a tu pantalla de inicio para abrirla como una app, también sin conexión.
          </DialogDescription>
        </DialogHeader>
        <ol className='space-y-4'>
          <Step number={1}>
            Tocá <Share className='mx-0.5 inline h-4 w-4 align-text-bottom' aria-hidden='true' />{' '}
            <strong className='font-semibold'>Compartir</strong> en la barra del navegador.
          </Step>
          <Step number={2}>
            Elegí <PlusSquare className='mx-0.5 inline h-4 w-4 align-text-bottom' aria-hidden='true' />{' '}
            <strong className='font-semibold'>Agregar a inicio</strong>.
          </Step>
          <Step number={3}>
            Confirmá con <strong className='font-semibold'>Agregar</strong>.
          </Step>
        </ol>
      </DialogContent>
    </Dialog>
  );
}
