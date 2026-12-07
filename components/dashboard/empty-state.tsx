import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** Centered empty state for the Inicio lists and cards. */
export function EmptyState({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className='flex flex-col items-center gap-2 py-6 text-center'>
      <span className='flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground'>
        <Icon className='h-5 w-5' aria-hidden='true' />
      </span>
      <p className='text-sm text-muted-foreground'>{children}</p>
    </div>
  );
}
