'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Receipt, SearchX } from 'lucide-react';
import { useTransactions } from '@/hooks/use-transactions';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import { TopBarAction } from '@/components/app-shell/top-bar-action';
import { MovementFilters } from '@/components/history/movement-filters';
import { MovementDayList } from '@/components/history/movement-day-list';
import { MovementTable } from '@/components/history/movement-table';
import {
  filterMovements,
  groupMovementsByDay,
  listMovementMonths,
  type MovementTypeFilter,
} from '@/lib/movements';
import { canEditMovement } from '@/lib/movement-edit';
import type { Investment, Transaction } from '@/types/database';

/** Day groups rendered per "Ver más movimientos" step, so long histories stay fast. */
const DAYS_PER_PAGE = 10;

interface HistoryProps {
  onTransactionDeleted?: () => void;
  investments?: Investment[];
  /** Opens the Nuevo movimiento sheet ("+" in the top bar). */
  onAddMovement?: () => void;
  /** Opens the sheet in edit mode for an income or expense. */
  onEditMovement?: (transaction: Transaction) => void;
  /** Change it to refetch the list, for example after a movement is created or edited elsewhere. */
  refreshKey?: number;
}

/** Movimientos screen (Stitch): search, type and month chips, day groups with totals, swipe actions. */
export function History({
  onTransactionDeleted,
  investments = [],
  onAddMovement,
  onEditMovement,
  refreshKey,
}: HistoryProps = {}) {
  const { toast } = useToast();
  const { transactions, loading, error, deleteTransaction, refetch } = useTransactions();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [transactionToDelete, setTransactionToDelete] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<MovementTypeFilter>('all');
  const [month, setMonth] = useState<string | null>(null);
  const [visibleDays, setVisibleDays] = useState(DAYS_PER_PAGE);
  const [swipedId, setSwipedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const deferredQuery = useDeferredValue(query);
  const today = new Date();

  // Refetch when the parent signals a change made outside this screen (create or edit in the sheet).
  const lastRefreshKey = useRef(refreshKey);
  useEffect(() => {
    if (lastRefreshKey.current === refreshKey) return;
    lastRefreshKey.current = refreshKey;
    void refetch();
  }, [refreshKey, refetch]);

  const months = useMemo(() => listMovementMonths(transactions), [transactions]);

  const groups = useMemo(
    () =>
      groupMovementsByDay(
        filterMovements(transactions, { query: deferredQuery, type: typeFilter, month })
      ),
    [transactions, deferredQuery, typeFilter, month]
  );

  const visibleGroups = groups.slice(0, visibleDays);
  const filteredCount = groups.reduce((sum, group) => sum + group.movements.length, 0);
  const filtersActive = query.trim() !== '' || typeFilter !== 'all' || month !== null;
  const canEdit = (transaction: Transaction) =>
    Boolean(onEditMovement) && canEditMovement(transaction);

  const resetListState = () => {
    setVisibleDays(DAYS_PER_PAGE);
    setSwipedId(null);
    setExpandedId(null);
  };

  const handleQueryChange = (value: string) => {
    setQuery(value);
    resetListState();
  };

  const handleTypeChange = (value: MovementTypeFilter) => {
    setTypeFilter(value);
    resetListState();
  };

  const handleMonthChange = (value: string | null) => {
    setMonth(value);
    resetListState();
  };

  const clearFilters = () => {
    setQuery('');
    setTypeFilter('all');
    setMonth(null);
    resetListState();
  };

  const handleDelete = async () => {
    if (!transactionToDelete) return;

    try {
      await deleteTransaction(transactionToDelete);
      toast({
        title: 'Éxito',
        description: 'Transacción eliminada correctamente',
      });
      setDeleteDialogOpen(false);
      setTransactionToDelete(null);

      // Call the callback to reload credit installments data
      if (onTransactionDeleted) {
        onTransactionDeleted();
      }
    } catch (err) {
      toast({
        title: 'Error',
        description: 'No se pudo eliminar la transacción',
        variant: 'destructive',
      });
      console.error('Error deleting transaction:', err);
    }
  };

  const openDeleteDialog = (id: string) => {
    setSwipedId(null);
    setTransactionToDelete(id);
    setDeleteDialogOpen(true);
  };

  const handleEdit = (transaction: Transaction) => {
    setSwipedId(null);
    onEditMovement?.(transaction);
  };

  const handleToggleExpanded = (id: string) => {
    setSwipedId(null);
    setExpandedId((current) => (current === id ? null : id));
  };

  const addAction = onAddMovement ? (
    <TopBarAction>
      <button
        type='button'
        onClick={onAddMovement}
        aria-label='Nuevo movimiento'
        className='inline-flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-primary transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      >
        <Plus className='h-[22px] w-[22px]' aria-hidden='true' />
      </button>
    </TopBarAction>
  ) : null;

  // A refetch keeps the current list on screen; the loading and error cards only replace an empty list.
  if (loading && transactions.length === 0) {
    return (
      <>
        {addAction}
        <Card>
          <CardContent className='py-10 text-center' role='status'>
            <p className='text-sm text-muted-foreground'>Cargando movimientos...</p>
          </CardContent>
        </Card>
      </>
    );
  }

  if (error && transactions.length === 0) {
    return (
      <>
        {addAction}
        <Card>
          <CardContent className='py-10 text-center' role='alert'>
            <p className='text-sm text-destructive'>{error}</p>
          </CardContent>
        </Card>
      </>
    );
  }

  return (
    <>
      {addAction}
      <div className='flex flex-col gap-4'>
        {transactions.length === 0 ? (
          <Card>
            <CardContent className='flex flex-col items-center gap-3 py-10 text-center sm:py-12'>
              <span className='flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground'>
                <Receipt className='h-6 w-6' aria-hidden='true' />
              </span>
              <p className='text-title text-foreground'>No hay movimientos registrados</p>
              <p className='text-sm text-muted-foreground'>
                Registrá tu primer gasto o ingreso para verlo acá.
              </p>
              {onAddMovement && (
                <Button onClick={onAddMovement} className='mt-1'>
                  <Plus className='h-4 w-4' aria-hidden='true' />
                  Nuevo movimiento
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <>
            <MovementFilters
              query={query}
              onQueryChange={handleQueryChange}
              type={typeFilter}
              onTypeChange={handleTypeChange}
              month={month}
              months={months}
              onMonthChange={handleMonthChange}
              today={today}
            />

            {error && (
              <p role='alert' className='rounded-md bg-error-container px-4 py-3 text-sm text-error-on-container'>
                {error}
              </p>
            )}

            <p className='sr-only' aria-live='polite'>
              {filtersActive ? `${filteredCount} movimientos encontrados` : ''}
            </p>

            {groups.length === 0 ? (
              <Card>
                <CardContent className='flex flex-col items-center gap-3 py-10 text-center'>
                  <span className='flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground'>
                    <SearchX className='h-6 w-6' aria-hidden='true' />
                  </span>
                  <p className='text-title text-foreground'>No hay movimientos que coincidan</p>
                  <p className='text-sm text-muted-foreground'>
                    Probá con otra búsqueda o cambiá los filtros.
                  </p>
                  <Button variant='outline' onClick={clearFilters} className='mt-1'>
                    Limpiar filtros
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <>
                <MovementDayList
                  groups={visibleGroups}
                  investments={investments}
                  today={today}
                  canEdit={canEdit}
                  swipedId={swipedId}
                  expandedId={expandedId}
                  onSwipedChange={setSwipedId}
                  onToggleExpanded={handleToggleExpanded}
                  onEdit={handleEdit}
                  onDelete={openDeleteDialog}
                />
                <MovementTable
                  groups={visibleGroups}
                  investments={investments}
                  today={today}
                  canEdit={canEdit}
                  onEdit={handleEdit}
                  onDelete={openDeleteDialog}
                />
              </>
            )}

            {groups.length > visibleDays && (
              <div className='flex flex-col items-center gap-2'>
                <p className='text-label text-muted-foreground tabular-nums'>
                  Mostrando {visibleGroups.length} de {groups.length} días
                </p>
                <Button
                  variant='outline'
                  onClick={() => setVisibleDays((current) => current + DAYS_PER_PAGE)}
                  className='w-full lg:w-auto'
                >
                  Ver más movimientos
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Estás seguro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. Se eliminará permanentemente esta transacción de tu historial.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className='bg-destructive text-destructive-foreground hover:bg-destructive/90'
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
