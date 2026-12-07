'use client';

import { Plane, PlusCircle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { TripWithTotals } from '@/lib/trips-api';
import { tripStatus } from '@/lib/trip-overview';
import { FeaturedTripCard, TripListCard, type TripManageView } from './trip-cards';

interface TripsListProps {
  /** Trips already in display order. */
  trips: TripWithTotals[];
  selected: TripWithTotals | null;
  today: string;
  canEditSelected: boolean;
  canDeleteSelected: boolean;
  onSelect: (trip: TripWithTotals) => void;
  onManage: (view: TripManageView) => void;
  onCreate: () => void;
}

/** "Tus viajes": the selected trip as the featured card, the others as compact cards. */
export function TripsList({
  trips,
  selected,
  today,
  canEditSelected,
  canDeleteSelected,
  onSelect,
  onManage,
  onCreate,
}: TripsListProps): React.JSX.Element {
  if (trips.length === 0 || !selected) {
    return (
      <Card>
        <CardContent className='space-y-4 py-12 text-center sm:py-12'>
          <div className='mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-muted'>
            <Plane className='h-8 w-8 text-muted-foreground' aria-hidden='true' />
          </div>
          <div>
            <p className='text-title text-foreground'>Todavía no tenés viajes</p>
            <p className='text-sm text-muted-foreground'>
              Creá uno para registrar gastos compartidos y ver quién le debe a quién.
            </p>
          </div>
          <Button onClick={onCreate}>
            <PlusCircle className='h-4 w-4' />
            Crear viaje
          </Button>
        </CardContent>
      </Card>
    );
  }

  const others = trips.filter((t) => t.id !== selected.id);

  return (
    <section aria-label='Tus viajes' className='flex min-w-0 flex-col gap-2'>
      <FeaturedTripCard
        trip={selected}
        status={tripStatus(selected, today)}
        today={today}
        canEdit={canEditSelected}
        canDelete={canDeleteSelected}
        onManage={onManage}
      />
      {others.map((trip) => (
        <TripListCard
          key={trip.id}
          trip={trip}
          status={tripStatus(trip, today)}
          onSelect={() => onSelect(trip)}
        />
      ))}
    </section>
  );
}
