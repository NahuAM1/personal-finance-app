'use client';

import { useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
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
  balances: Map<string, number>;
  currentUserId: string;
  onSettled: () => void;
}

export function TripSettlements({
  trip,
  members,
  expenses,
  settlements,
  balances,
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
    <div className='grid grid-cols-1 gap-4 lg:grid-cols-2'>
      <Card className='min-w-0'>
        <CardHeader className='pb-2'>
          <CardTitle className='text-title'>Balance de cada persona</CardTitle>
        </CardHeader>
        <CardContent className='divide-y'>
          {members
            .filter((m) => balances.has(m.id))
            .map((m) => {
              const balance = balances.get(m.id) || 0;
              return (
                <div key={m.id} className='flex min-h-12 min-w-0 items-center justify-between gap-2 py-2 text-sm'>
                  <span className='truncate text-foreground'>{m.display_name}</span>
                  <span
                    className={cn(
                      'shrink-0 font-medium tabular-nums',
                      balance > 0.005 && 'text-success',
                      balance < -0.005 && 'text-destructive',
                      Math.abs(balance) <= 0.005 && 'text-muted-foreground'
                    )}
                  >
                    {balance > 0.005 ? 'le deben ' : balance < -0.005 ? 'debe ' : ''}
                    {Math.abs(balance) <= 0.005 ? 'al día' : money(Math.abs(balance))}
                  </span>
                </div>
              );
            })}
        </CardContent>
      </Card>

      <Card className='min-w-0'>
        <CardHeader className='pb-2'>
          <CardTitle className='text-title'>Transferencias pendientes</CardTitle>
        </CardHeader>
        <CardContent>
          {settlements.length === 0 ? (
            <div className='py-6 text-center'>
              <div className='mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft'>
                <CheckCircle2 className='h-6 w-6 text-primary' aria-hidden='true' />
              </div>
              <p className='text-sm text-muted-foreground'>No hay deudas pendientes</p>
            </div>
          ) : (
            <ul className='divide-y'>
              {settlements.map((s) => (
                <li
                  key={`${s.fromMemberId}-${s.toMemberId}`}
                  className='flex min-h-14 flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3'
                >
                  <div className='flex min-w-0 flex-1 items-center gap-2'>
                    <span className='truncate text-title-sm text-foreground'>{nameOf(s.fromMemberId)}</span>
                    <ArrowRight className='h-4 w-4 shrink-0 text-muted-foreground' aria-hidden='true' />
                    <span className='truncate text-title-sm text-foreground'>{nameOf(s.toMemberId)}</span>
                  </div>
                  <div className='flex items-center justify-between gap-3 sm:justify-end'>
                    <span className='text-title-sm tabular-nums text-foreground'>{money(s.amount)}</span>
                    {canSettle(s) && (
                      <Button
                        variant='secondary'
                        onClick={() => setConfirm(s)}
                        disabled={settling}
                        className='rounded-full'
                      >
                        Saldar
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirm !== null} onOpenChange={(open) => { if (!open) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Saldar deuda</AlertDialogTitle>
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
    </div>
  );
}
