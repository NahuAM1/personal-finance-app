'use client';

import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TopBarAction } from '@/components/app-shell/top-bar-action';
import { InlineSpinner } from './inline-spinner';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { useTrips } from '@/hooks/use-trips';
import { useTripDetail } from '@/hooks/use-trip-detail';
import * as tripsApi from '@/lib/trips-api';
import { orderTrips } from '@/lib/trip-overview';
import { cn } from '@/lib/utils';
import { TripsList } from './trips-list';
import { TripDetail } from './trip-detail';
import { TripForm, type TripFormValues } from './trip-form';
import type { TripManageView } from './trip-cards';

interface TripsProps {
  /** Called when a trip action created/updated/deleted personal transactions. */
  onTransactionsChanged?: () => void;
}

export function Trips({ onTransactionsChanged }: TripsProps): React.JSX.Element {
  const { user } = useAuth();
  const { toast } = useToast();
  const { trips, loading, refetchTrips } = useTrips();
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [manage, setManage] = useState<TripManageView | null>(null);

  const today = format(new Date(), 'yyyy-MM-dd');
  const orderedTrips = useMemo(() => orderTrips(trips, today), [trips, today]);
  // Opens on the active trip (or the nearest planned one) until the user picks another.
  const selectedTrip = trips.find((t) => t.id === selectedTripId) ?? orderedTrips[0] ?? null;
  const detail = useTripDetail(selectedTrip, user?.id ?? '');

  const handleCreate = async (values: TripFormValues): Promise<void> => {
    if (!user) return;
    const trip = await tripsApi.createTrip(
      { ...values, created_by: user.id },
      {
        displayName: user.user_metadata?.full_name || user.email?.split('@')[0] || 'Yo',
        email: user.email ?? null,
      }
    );
    toast({ title: 'Viaje creado', description: `"${trip.name}" está listo` });
    setCreateOpen(false);
    await refetchTrips();
    setSelectedTripId(trip.id);
  };

  const handleTripRemoved = async (): Promise<void> => {
    await refetchTrips();
    setSelectedTripId(null);
  };

  const selectTrip = (tripId: string): void => {
    setManage(null);
    setSelectedTripId(tripId);
  };

  if (!user) return <InlineSpinner />;

  const showDetail = selectedTrip !== null;

  return (
    <div
      className={cn(
        'flex flex-col gap-4',
        showDetail && 'lg:grid lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-start lg:gap-6'
      )}
    >
      <TopBarAction>
        <Button variant='secondary' size='icon' onClick={() => setCreateOpen(true)} aria-label='Nuevo viaje'>
          <Plus className='h-5 w-5' aria-hidden='true' />
        </Button>
      </TopBarAction>

      {loading && trips.length === 0 ? (
        <InlineSpinner />
      ) : (
        <>
          <TripsList
            trips={orderedTrips}
            selected={selectedTrip}
            today={today}
            canEditSelected={detail.isAdmin}
            canDeleteSelected={detail.isCreator}
            onSelect={(trip) => selectTrip(trip.id)}
            onManage={setManage}
            onCreate={() => setCreateOpen(true)}
          />
          {selectedTrip && (
            <TripDetail
              key={selectedTrip.id}
              trip={selectedTrip}
              detail={detail}
              currentUserId={user.id}
              manage={manage}
              onManageChange={setManage}
              onTripChanged={refetchTrips}
              onTripRemoved={handleTripRemoved}
              onTransactionsChanged={onTransactionsChanged}
            />
          )}
        </>
      )}

      {createOpen && (
        <TripForm open={createOpen} onClose={() => setCreateOpen(false)} onSubmit={handleCreate} />
      )}
    </div>
  );
}
