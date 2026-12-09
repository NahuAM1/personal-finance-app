'use client';

import type { ReactNode } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useNotifications } from '@/hooks/use-notifications';
import type { Notification } from '@/types/database';
import { cn } from '@/lib/utils';
import { TripInviteActions } from '@/components/trips/trip-invite-actions';

export interface NotificationActionHelpers {
  markRead: (id: string) => Promise<void>;
  refetch: () => Promise<void>;
}

type NotificationActionRenderer = (
  notification: Notification,
  helpers: NotificationActionHelpers
) => ReactNode;

// Per-type action renderers. Types without an entry render no actions.
const ACTION_RENDERERS: Record<string, NotificationActionRenderer> = {
  trip_invite: (notification, helpers) => (
    <TripInviteActions notification={notification} onAnswered={helpers.refetch} />
  ),
};

function formatRelative(date: string): string {
  try {
    return formatDistanceToNow(parseISO(date), { addSuffix: true, locale: es });
  } catch {
    return '';
  }
}

export function NotificationBell(): React.JSX.Element {
  const { notifications, unreadCount, refetch, markRead, markAllRead } = useNotifications();
  const helpers: NotificationActionHelpers = { markRead, refetch };

  return (
    <DropdownMenu onOpenChange={(open) => { if (open) refetch(); }}>
      <DropdownMenuTrigger asChild>
        <Button
          variant='ghost'
          size='icon'
          className='relative shrink-0 [&_svg]:size-5'
          aria-label={unreadCount > 0 ? `Notificaciones (${unreadCount} sin leer)` : 'Notificaciones'}
        >
          <Bell aria-hidden='true' />
          {unreadCount > 0 && (
            <span className='absolute right-1 top-1 flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground tabular-nums ring-2 ring-background'>
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='end'
        className='w-96 max-w-[calc(100vw-2rem)] p-0'
      >
        <div className='flex min-h-12 items-center justify-between gap-2 px-4 py-2'>
          <DropdownMenuLabel className='p-0 text-sm font-semibold'>Notificaciones</DropdownMenuLabel>
          {unreadCount > 0 && (
            <Button
              variant='ghost'
              size='sm'
              className='-mr-2 px-2 text-primary'
              onClick={() => markAllRead()}
            >
              <CheckCheck aria-hidden='true' />
              Marcar todas como leídas
            </Button>
          )}
        </div>
        <DropdownMenuSeparator className='m-0' />
        {notifications.length === 0 ? (
          <div className='flex flex-col items-center gap-2 px-4 py-8 text-center'>
            <span className='flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground'>
              <Bell className='h-5 w-5' aria-hidden='true' />
            </span>
            <p className='text-sm text-muted-foreground'>No tenés notificaciones</p>
          </div>
        ) : (
          <ul className='max-h-[60vh] divide-y overflow-y-auto'>
            {notifications.map((notification) => {
              const renderActions = ACTION_RENDERERS[notification.type];
              const unread = !notification.read_at;
              return (
                <li
                  key={notification.id}
                  className={cn(
                    'px-4 py-3 text-sm',
                    unread && 'bg-brand-soft/50'
                  )}
                  onClick={() => { if (unread && !renderActions) markRead(notification.id); }}
                >
                  <div className='flex items-start gap-2 min-w-0'>
                    {unread && (
                      <span className='mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary' aria-hidden='true' />
                    )}
                    <div className='min-w-0 flex-1'>
                      <p className='font-medium break-words'>{notification.title}</p>
                      {notification.body && (
                        <p className='text-muted-foreground break-words'>{notification.body}</p>
                      )}
                      <p className='text-xs text-muted-foreground mt-1'>
                        {formatRelative(notification.created_at)}
                      </p>
                      {renderActions && (
                        <div className='mt-2'>{renderActions(notification, helpers)}</div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
