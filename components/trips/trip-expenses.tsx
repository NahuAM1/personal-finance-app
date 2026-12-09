'use client';

import { useState } from 'react';
import { Lock, Pencil, Receipt, Trash2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';
import { Card, CardContent } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { OriginalAmount } from '@/components/currency/original-amount';
import { canManageExpense, formatTripMoney, type TripExpenseWithShares } from '@/lib/trips';
import { splitLabel } from '@/lib/trip-overview';
import * as tripsApi from '@/lib/trips-api';
import { useToast } from '@/hooks/use-toast';
import { TripExpenseForm } from './trip-expense-form';

interface TripExpensesProps {
  trip: Trip;
  members: TripMember[];
  expenses: TripExpenseWithShares[];
  currentMember: TripMember | null;
  currentUserId: string;
  onChanged: () => void;
}

interface ExpenseRowContentProps {
  expense: TripExpenseWithShares;
  trip: Trip;
  payerName: string;
  locked: boolean;
}

function ExpenseRowContent({ expense, trip, payerName, locked }: ExpenseRowContentProps): React.JSX.Element {
  const shareCount = expense.trip_expense_shares?.length || 0;
  return (
    <>
      <span className='flex min-w-0 flex-col'>
        <span className='truncate text-title-sm text-foreground'>{expense.description}</span>
        <span className='truncate text-label text-muted-foreground'>
          Pagó {payerName} · {splitLabel(shareCount)} ·{' '}
          {format(parseISO(expense.expense_date), 'dd MMM', { locale: es })}
          {expense.category ? ` · ${expense.category}` : null}
        </span>
      </span>
      <span className='flex shrink-0 items-center gap-1.5'>
        <span className='text-right text-title-sm tabular-nums text-foreground'>
          {formatTripMoney(Number(expense.amount), trip.currency)}
          <OriginalAmount
            originalAmount={Number(expense.original_amount)}
            currency={expense.currency}
            className='text-right'
            targetCurrency={trip.currency}
          />
        </span>
        {locked && (
          <span title='Tiene deudas saldadas: no se puede editar ni eliminar'>
            <Lock className='h-4 w-4 text-muted-foreground' aria-label='Gasto con deudas saldadas' />
          </span>
        )}
      </span>
    </>
  );
}

/** Stitch "Gastos de {viaje}": who paid, how it is split and the amount; tap a row to edit or delete it. */
export function TripExpenses({
  trip,
  members,
  expenses,
  currentMember,
  currentUserId,
  onChanged,
}: TripExpensesProps): React.JSX.Element {
  const { toast } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TripExpenseWithShares | null>(null);
  const [toDelete, setToDelete] = useState<TripExpenseWithShares | null>(null);
  const [deleting, setDeleting] = useState(false);

  const nameOf = (memberId: string) =>
    members.find((m) => m.id === memberId)?.display_name || 'Desconocido';

  const canAdd = members.some((m) => m.invite_status === 'accepted');

  const handleDelete = async (): Promise<void> => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await tripsApi.deleteTripExpense({ trip, expense: toDelete, members, currentUserId });
      toast({ title: 'Gasto eliminado' });
      setToDelete(null);
      onChanged();
    } catch (err) {
      toast({
        title: 'Error',
        description: err instanceof Error ? err.message : 'No se pudo eliminar el gasto',
        variant: 'destructive',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section aria-labelledby='trip-expenses-title' className='flex flex-col gap-2'>
      <div className='flex items-center justify-between gap-2'>
        <h2 id='trip-expenses-title' className='min-w-0 truncate text-headline-sm text-foreground'>
          Gastos de {trip.destination || trip.name}
        </h2>
        <button
          type='button'
          onClick={() => { setEditing(null); setFormOpen(true); }}
          disabled={!canAdd}
          className='-mr-2 inline-flex min-h-11 shrink-0 items-center rounded-md px-2 text-sm font-medium text-primary transition-colors hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50'
        >
          + Agregar gasto
        </button>
      </div>

      {expenses.length === 0 ? (
        <Card>
          <CardContent className='py-10 text-center sm:py-10'>
            <div className='mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted'>
              <Receipt className='h-6 w-6 text-muted-foreground' aria-hidden='true' />
            </div>
            <p className='text-sm text-muted-foreground'>
              Registrá el primer gasto del viaje.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className='min-w-0'>
          <ul className='divide-y'>
            {expenses.map((expense) => {
              const locked = tripsApi.hasSettledShares(expense);
              const canManage = canManageExpense({
                currentUserId,
                tripOwnerId: trip.created_by,
                expenseCreatedBy: expense.created_by,
              });
              const content = (
                <ExpenseRowContent
                  expense={expense}
                  trip={trip}
                  payerName={nameOf(expense.paid_by_member_id)}
                  locked={locked}
                />
              );

              if (locked || !canManage) {
                return (
                  <li key={expense.id} className='flex min-h-14 items-center justify-between gap-3 px-4 py-3'>
                    {content}
                  </li>
                );
              }

              return (
                <li key={expense.id}>
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <button
                        type='button'
                        className='flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
                      >
                        {content}
                        <span className='sr-only'>. Ver opciones del gasto</span>
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align='end'>
                      <DropdownMenuItem onSelect={() => { setEditing(expense); setFormOpen(true); }}>
                        <Pencil aria-hidden='true' />
                        Editar gasto
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => setToDelete(expense)}
                        className='text-destructive focus:text-destructive'
                      >
                        <Trash2 aria-hidden='true' />
                        Eliminar gasto
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {formOpen && (
        <TripExpenseForm
          trip={trip}
          members={members}
          currentMember={currentMember}
          currentUserId={currentUserId}
          expense={editing}
          onClose={() => setFormOpen(false)}
          onSaved={() => { setFormOpen(false); onChanged(); }}
        />
      )}

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => { if (!open) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar gasto</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Seguro que querés eliminar &quot;{toDelete?.description}&quot;?
              {toDelete?.transaction_id &&
                toDelete && members.find((m) => m.id === toDelete.paid_by_member_id)?.user_id === currentUserId &&
                ' También se eliminará el gasto asociado en tus transacciones.'}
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
    </section>
  );
}
