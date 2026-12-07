'use client';

import { useMemo, useState } from 'react';
import { Edit2, Plus, Trash2, TrendingUp } from 'lucide-react';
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
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EditInvestmentDialog } from '@/components/investments/edit-investment-dialog';
import { HoldingDetail } from '@/components/investments/holding-detail';
import { HoldingsList } from '@/components/investments/holdings-list';
import { sortHoldings } from '@/lib/investments/portfolio';
import type { Investment } from '@/types/database';

export interface HoldingsSectionProps {
  investments: Investment[];
  onDelete: (investmentId: string) => void;
  onUpdate: (investmentId: string, updates: Partial<Investment>) => void;
  /** Opens the Liquidar form with this investment selected. */
  onLiquidate?: (investmentId: string) => void;
  /** Opens the Nueva form from the empty state. */
  onCreate?: () => void;
}

type OpenDialog = 'detail' | 'edit' | 'delete' | null;

/** Holdings of the Ver panel: the compact list, the holding detail and its edit/delete/liquidate actions. */
export function HoldingsSection({ investments, onDelete, onUpdate, onLiquidate, onCreate }: HoldingsSectionProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);

  const sorted = useMemo(() => sortHoldings(investments), [investments]);
  const selected = investments.find((inv) => inv.id === selectedId) ?? null;

  const closeDialog = (open: boolean) => {
    if (!open) setOpenDialog(null);
  };

  const confirmDelete = () => {
    if (selectedId) {
      onDelete(selectedId);
      setOpenDialog(null);
      setSelectedId(null);
    }
  };

  if (investments.length === 0) {
    return (
      <div className='flex flex-col items-center rounded-md border bg-card px-4 py-10 text-center'>
        <span className='mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground'>
          <TrendingUp className='h-7 w-7' aria-hidden='true' />
        </span>
        <h3 className='mb-1 text-title text-foreground'>No hay inversiones registradas</h3>
        <p className='text-sm text-muted-foreground'>Las inversiones aparecerán aquí</p>
        {onCreate && (
          <Button className='mt-4' onClick={onCreate}>
            <Plus className='h-4 w-4' aria-hidden='true' />
            Registrar inversión
          </Button>
        )}
      </div>
    );
  }

  return (
    <>
      <HoldingsList
        investments={sorted}
        onSelect={(investmentId) => {
          setSelectedId(investmentId);
          setOpenDialog('detail');
        }}
      />

      <Dialog open={openDialog === 'detail'} onOpenChange={closeDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Detalle de la inversión</DialogTitle>
            <DialogDescription className='sr-only'>
              Capital, ganancia, fechas y acciones de la inversión
            </DialogDescription>
          </DialogHeader>
          {selected && <HoldingDetail investment={selected} />}
          {selected && !selected.is_liquidated && (
            <DialogFooter>
              <Button variant='ghost' className='text-destructive' onClick={() => setOpenDialog('delete')}>
                <Trash2 className='h-4 w-4' aria-hidden='true' />
                Eliminar
              </Button>
              <Button variant='outline' onClick={() => setOpenDialog('edit')}>
                <Edit2 className='h-4 w-4' aria-hidden='true' />
                Editar
              </Button>
              {onLiquidate && (
                <Button
                  onClick={() => {
                    setOpenDialog(null);
                    onLiquidate(selected.id);
                  }}
                >
                  Liquidar
                </Button>
              )}
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      <EditInvestmentDialog
        investment={selected}
        open={openDialog === 'edit'}
        onOpenChange={closeDialog}
        onUpdate={onUpdate}
      />

      <AlertDialog open={openDialog === 'delete'} onOpenChange={closeDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Estás seguro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. La inversión será eliminada permanentemente.
              {selected?.is_liquidated && ' La transacción de ingreso relacionada también será eliminada.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className={buttonVariants({ variant: 'destructive' })}>
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
