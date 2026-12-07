'use client';

import { useAuth } from '@/contexts/auth-context';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { getInitials } from '@/components/app-shell/user-initials';

interface UserProfileProps {
  /** Opens the "Más" screen, where the account settings live. */
  onOpenSettings: () => void;
}

/** Header avatar: a shortcut to the profile and settings in "Más". */
export function UserProfile({ onOpenSettings }: UserProfileProps) {
  const { user } = useAuth();
  if (!user) return null;

  return (
    <button
      type='button'
      onClick={onOpenSettings}
      aria-label='Perfil y configuración'
      className='inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
    >
      <Avatar className='h-8 w-8'>
        <AvatarImage src={user.user_metadata?.avatar_url || ''} alt='' />
        <AvatarFallback className='text-label'>{getInitials(user.email || 'U')}</AvatarFallback>
      </Avatar>
    </button>
  );
}
