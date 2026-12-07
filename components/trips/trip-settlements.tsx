'use client';

import { useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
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
import type { Trip, TripMember } from '@/types/database';
import {
  canSettleDebt,
  formatTripMoney,
  type DebtSettlement,
  type TripExpenseWithShares,
} from '@/lib/trips';
import * as tripsApi from '@/lib/trips-api';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

interface TripSettlementsProps {
  trip: Trip;
  members: TripMember[];
  expenses: TripExpenseWithShares[];
  settlements: DebtSettlement[];
  currentUserId: string;
  onSettled: () => void;
}

/** Stitch "Quién le debe a quién": pending debts per pair, each settled with "Liquidar". */
export function TripSettlements({
  trip,
  members,
  expenses,
  settlements,
  currentUserId,
  onSettled,
}: TripSettlementsProps): React.JSX.Element {
  const { toast } = useToast();
  const [confirm, setConfirm] = useState<DebtSettlement | null>(null);
  const [settling, setSettling] = useState(false);

  const money = (n: number) => formatTripMoney(n, trip.currency);
  const nameOf = (id: string) => members.find((m) => m.id === id)?.display_name || 'Desconocido';
  const currentMember = members.find((m) => m.user_id === currentUserId);
  const canSettle = (s: DebtSettlement): boolean =>
    canSettleDebt({
      currentUserId,
      tripOwnerId: trip.created_by,
      currentMemberId: currentMember?.id ?? null,
      settlement: s,
    });

  const describeEffect = (s: DebtSettlement): string => {
    if (currentMember?.id === s.fromMemberId) {
      return `Se registrará un gasto de ${money(s.amount)} ("Saldo de deuda") en tus transacciones.`;
    }
    if (currentMember?.id === s.toMemberId) {
      return `Se registrará un ingreso de ${money(s.amount)} ("Cobro de deuda") en tus transacciones.`;
    }
    return 'Se marcará la deuda como saldada.';
  };

  const handleSettle = async (): Promise<void> => {
    if (!confirm) return;
    setSettling(true);
    try {
      await tripsApi.settleDebt({ trip, settlement: confirm, expenses, members, currentUserId });
      toast({ title: 'Deuda saldada', description: 'La transferencia quedó registrada' });
      setConfirm(null);
      onSettled();
    } catch (err) {
      toast({
        title: 'Error',
        description: err instanceof Error ? err.message : 'No se pudo saldar la deuda',
        variant: 'destructive',
      });
    } finally {
      setSettling(false);
    }
  };

  return (
    <section aria-labelledby='trip-settlements-title' className='flex flex-col gap-2'>
      <h2 id='trip-settlements-title' className='text-headline-sm text-foreground'>
        Quién le debe a quién
      </h2>

      {settlements.length === 0 ? (
        <Card className='flex items-center gap-3 px-4 py-3'>
          <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft'>
            <CheckCircle2 className='h-5 w-5 text-primary' aria-hidden='true' />
          </span>
          <p className='text-sm text-muted-foreground'>No hay deudas pendientes</p>
        </Card>
      ) : (
        <Card className='min-w-0'>
          <ul className='divide-y'>
            {settlements.map((s) => (
              <li
                key={`${s.fromMemberId}-${s.toMemberId}`}
                className='flex min-h-[60px] items-center justify-between gap-2 px-4 py-3'
              >
                <span className='min-w-0 truncate text-title-sm text-foreground'>
                  {nameOf(s.fromMemberId)} → {nameOf(s.toMemberId)}
                </span>
                <div className='flex shrink-0 items-center gap-2'>
                  <span className='text-title-sm tabular-nums text-primary'>{money(s.amount)}</span>
                  {canSettle(s) && (
                    <button
                      type='button'
                      onClick={() => setConfirm(s)}
                      disabled={settling}
                      aria-label={`Liquidar deuda de ${nameOf(s.fromMemberId)} con ${nameOf(s.toMemberId)}`}
                      className={cn(
                        'inline-flex min-h-9 items-center rounded-full border border-brand-border bg-brand-soft px-3 text-label text-primary transition-colors hover:bg-brand-soft/70',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50'
                      )}
                    >
                      Liquidar
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => { if (!open) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Liquidar deuda</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm && (
                <>
                  {nameOf(confirm.fromMemberId)} le paga <strong>{money(confirm.amount)}</strong> a{' '}
                  {nameOf(confirm.toMemberId)}.
                  <br />
                  <br />
                  {describeEffect(confirm)}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={settling}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={settling}
              onClick={(e) => { e.preventDefault(); handleSettle(); }}
            >
              {settling && <Loader2 className='h-4 w-4 animate-spin' aria-hidden='true' />}
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
