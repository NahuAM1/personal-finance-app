'use client';

import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TopBarAction } from '@/components/app-shell/top-bar-action';

interface HeaderActionButtonProps {
  label: string;
  /** Shown below sm, where the top bar also holds the bell and the avatar. */
  shortLabel?: string;
  onClick: () => void;
}

/** The Stitch Cuotas header button ("+ Nueva compra en cuotas"), rendered inside the app top bar. */
export function HeaderActionButton({ label, shortLabel, onClick }: HeaderActionButtonProps) {
  return (
    <TopBarAction>
      <Button variant='secondary' onClick={onClick} className='gap-1 px-3 text-label'>
        <Plus aria-hidden='true' />
        {/* Icon only below 380px so the screen title keeps its room next to the bell and avatar. */}
        {shortLabel ? (
          <>
            <span className='max-[379px]:sr-only sm:hidden'>{shortLabel}</span>
            <span className='hidden sm:inline'>{label}</span>
          </>
        ) : (
          <span className='max-[379px]:sr-only'>{label}</span>
        )}
      </Button>
    </TopBarAction>
  );
}
