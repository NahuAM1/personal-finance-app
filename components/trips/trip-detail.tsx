'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { InlineSpinner } from './inline-spinner';
import type { Trip } from '@/types/database';
import type { TripDetailData } from '@/hooks/use-trip-detail';
import * as tripsApi from '@/lib/trips-api';
import { formatTripDateRange } from '@/lib/trip-overview';
import { useToast } from '@/hooks/use-toast';
import { TripForm, type TripFormValues } from './trip-form';
import { TripSummary } from './trip-summary';
import { TripBalances } from './trip-balances';
import { TripExpenses } from './trip-expenses';
import { TripMembers } from './trip-members';
import { TripSettlements } from './trip-settlements';
import type { TripManageView } from './trip-cards';

interface TripDetailProps {
  trip: Trip;
  detail: TripDetailData;
  currentUserId: string;
  /** Which management sheet of the featured card is open. */
  manage: TripManageView | null;
  onManageChange: (view: TripManageView | null) => void;
  /** Refreshes the trips list (totals and people of the cards). */
  onTripChanged: () => void;
  /** The trip was deleted or the user left it. */
  onTripRemoved: () => Promise<void>;
  onTransactionsChanged?: () => void;
}

/**
 * Sections of the selected trip ("Quién le debe a quién", "Gastos de …") plus its
 * Resumen and Personas sheets and the edit and delete dialogs.
 */
export function TripDetail({
  trip,
  detail,
  currentUserId,
  manage,
  onManageChange,
  onTripChanged,
  onTripRemoved,
  onTransactionsChanged,
}: TripDetailProps): React.JSX.Element {
  const { toast } = useToast();
  const [deleting, setDeleting] = useState(false);
  const closeManage = (): void => onManageChange(null);

  const handleExpensesChanged = (): void => {
    detail.reload();
    onTripChanged();
    onTransactionsChanged?.();
  };

  const handleMembersChanged = (): void => {
    detail.reload();
    onTripChanged();
  };

  const handleEdit = async (values: TripFormValues): Promise<void> => {
    await tripsApi.updateTrip(trip.id, values);
    toast({ title: 'Viaje actualizado' });
    closeManage();
    onTripChanged();
  };

  const handleDelete = async (): Promise<void> => {
    setDeleting(true);
    try {
      await tripsApi.deleteTrip(trip.id);
      toast({ title: 'Viaje eliminado', description: `"${trip.name}" fue eliminado` });
      closeManage();
      await onTripRemoved();
    } catch {
      toast({ title: 'Error', description: 'No se pudo eliminar el viaje', variant: 'destructive' });
    } finally {
      setDeleting(false);
    }
  };

  const today = format(new Date(), 'yyyy-MM-dd');
  const tripMeta = [trip.destination, formatTripDateRange(trip.start_date, trip.end_date, today)]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className='flex min-w-0 flex-col gap-4'>
      {detail.loading ? (
        <InlineSpinner />
      ) : (
        <>
          <TripSettlements
            trip={trip}
            members={detail.members}
            expenses={detail.expenses}
            settlements={detail.settlements}
            currentUserId={currentUserId}
            onSettled={handleExpensesChanged}
          />
          <TripExpenses
            trip={trip}
            members={detail.members}
            expenses={detail.expenses}
            currentMember={detail.currentMember}
            currentUserId={currentUserId}
            onChanged={handleExpensesChanged}
          />
        </>
      )}

      <Dialog open={manage === 'summary'} onOpenChange={(open) => { if (!open) closeManage(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resumen de {trip.name}</DialogTitle>
            <DialogDescription>{tripMeta || 'Gastos del viaje por categoría y por persona.'}</DialogDescription>
          </DialogHeader>
          {detail.loading ? (
            <InlineSpinner />
          ) : (
            <div className='space-y-6'>
              <TripSummary trip={trip} summary={detail.summary} />
              <TripBalances trip={trip} members={detail.members} balances={detail.balances} />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={manage === 'members'} onOpenChange={(open) => { if (!open) closeManage(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Personas</DialogTitle>
            <DialogDescription>Invitá, sumá o quitá personas de &quot;{trip.name}&quot;.</DialogDescription>
          </DialogHeader>
          {detail.loading ? (
            <InlineSpinner />
          ) : (
            <TripMembers
              trip={trip}
              members={detail.members}
              currentUserId={currentUserId}
              isAdmin={detail.isAdmin}
              isCreator={detail.isCreator}
              onChanged={handleMembersChanged}
              onLeft={() => { closeManage(); onTripRemoved(); }}
            />
          )}
        </DialogContent>
      </Dialog>

      {manage === 'edit' && (
        <TripForm open trip={trip} onClose={closeManage} onSubmit={handleEdit} />
      )}

      <AlertDialog
        open={manage === 'delete'}
        onOpenChange={(open) => { if (!open && !deleting) closeManage(); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar viaje</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminarán &quot;{trip.name}&quot;, sus gastos y saldos para todas las personas. Los
              gastos ya registrados en tus transacciones personales se mantienen. Esta acción no se
              puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              disabled={deleting}
              onClick={(e) => { e.preventDefault(); handleDelete(); }}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
