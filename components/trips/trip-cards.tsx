'use client';

import { MoreVertical, Pencil, PieChart, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { TripMemberPreview, TripWithTotals } from '@/lib/trips-api';
import { formatTripMoney } from '@/lib/trips';
import {
  firstName,
  formatTripDateRange,
  peopleLabel,
  tripStatusLabel,
  type TripStatus,
} from '@/lib/trip-overview';
import { cn } from '@/lib/utils';

export type TripManageView = 'summary' | 'members' | 'edit' | 'delete';

const AVATAR_TONES = [
  'bg-primary text-primary-foreground',
  'bg-brand-soft text-primary',
  'bg-muted text-foreground',
];
const MAX_AVATARS = 4;

function MemberAvatars({ members }: { members: TripMemberPreview[] }): React.JSX.Element {
  const shown = members.slice(0, MAX_AVATARS);
  const extra = members.length - shown.length;
  return (
    <span className='flex shrink-0 items-center -space-x-2' aria-hidden='true'>
      {shown.map((m, i) => (
        <span
          key={m.id}
          className={cn(
            'flex h-8 w-8 items-center justify-center rounded-full border-2 border-card text-label',
            AVATAR_TONES[i % AVATAR_TONES.length]
          )}
        >
          {m.display_name.trim().charAt(0).toUpperCase()}
        </span>
      ))}
      {extra > 0 && (
        <span className='flex h-8 w-8 items-center justify-center rounded-full border-2 border-card bg-muted text-label tabular-nums text-muted-foreground'>
          +{extra}
        </span>
      )}
    </span>
  );
}

interface FeaturedTripCardProps {
  trip: TripWithTotals;
  status: TripStatus;
  today: string;
  canEdit: boolean;
  canDelete: boolean;
  onManage: (view: TripManageView) => void;
}

/** Stitch "Viaje activo" card: the selected trip with its total and its people. */
export function FeaturedTripCard({
  trip,
  status,
  today,
  canEdit,
  canDelete,
  onManage,
}: FeaturedTripCardProps): React.JSX.Element {
  const label = tripStatusLabel(status, true);
  const dates = formatTripDateRange(trip.start_date, trip.end_date, today);
  const meta = [dates, peopleLabel(trip.members.length)].filter(Boolean).join(' · ');
  const names = trip.members.map((m) => firstName(m.display_name)).join(', ');

  return (
    <article className='flex min-w-0 flex-col gap-3 rounded-md border border-brand-border bg-card p-4'>
      <div className='flex items-start justify-between gap-2'>
        <div className='flex min-w-0 flex-col'>
          {label && <span className='text-label text-primary'>{label}</span>}
          <h2 className='truncate text-title text-foreground'>{trip.name}</h2>
          <span className='truncate text-label text-muted-foreground'>{meta}</span>
        </div>
        <div className='flex shrink-0 items-start'>
          <p className='pt-0.5 text-title tabular-nums text-foreground'>
            {formatTripMoney(trip.total_spent, trip.currency)}
          </p>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant='ghost' size='icon' className='-mr-2 -mt-2.5' aria-label='Opciones del viaje'>
                <MoreVertical className='h-5 w-5' aria-hidden='true' />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end'>
              <DropdownMenuItem onSelect={() => onManage('summary')}>
                <PieChart aria-hidden='true' />
                Resumen
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onManage('members')}>
                <Users aria-hidden='true' />
                Personas
              </DropdownMenuItem>
              {(canEdit || canDelete) && <DropdownMenuSeparator />}
              {canEdit && (
                <DropdownMenuItem onSelect={() => onManage('edit')}>
                  <Pencil aria-hidden='true' />
                  Editar viaje
                </DropdownMenuItem>
              )}
              {canDelete && (
                <DropdownMenuItem
                  onSelect={() => onManage('delete')}
                  className='text-destructive focus:text-destructive'
                >
                  <Trash2 aria-hidden='true' />
                  Eliminar viaje
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className='border-t pt-1'>
        <button
          type='button'
          onClick={() => onManage('members')}
          className='-mx-2 -mb-2 flex min-h-11 w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-md px-2 py-1 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        >
          <MemberAvatars members={trip.members} />
          <span className='min-w-0 truncate text-label text-muted-foreground'>
            {names || 'Sumá personas al viaje'}
          </span>
          <span className='sr-only'>. Ver personas del viaje</span>
        </button>
      </div>
    </article>
  );
}

interface TripListCardProps {
  trip: TripWithTotals;
  status: TripStatus;
  onSelect: () => void;
}

/** Compact card of a trip that is not selected ("Planificado · 4 personas"). */
export function TripListCard({ trip, status, onSelect }: TripListCardProps): React.JSX.Element {
  const meta = [tripStatusLabel(status, false), peopleLabel(trip.members.length)].filter(Boolean).join(' · ');
  return (
    <button
      type='button'
      onClick={onSelect}
      className='flex w-full min-w-0 items-center justify-between gap-2 rounded-md border bg-card p-3 text-left transition-colors hover:border-brand-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
    >
      <span className='flex min-w-0 flex-col'>
        <span className='truncate text-title-sm text-foreground'>{trip.name}</span>
        <span className='truncate text-label text-muted-foreground'>{meta}</span>
      </span>
      <span className='shrink-0 text-title-sm tabular-nums text-muted-foreground'>
        {formatTripMoney(trip.total_spent, trip.currency)}
      </span>
    </button>
  );
}
