'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
import { buildInvestmentUpdate } from '@/lib/investments/portfolio';
import type { Investment } from '@/types/database';

interface EditInvestmentDialogProps {
  investment: Investment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdate: (investmentId: string, updates: Partial<Investment>) => void;
}

/** Fields start from the investment each time the dialog opens (its content remounts on open). */
function EditInvestmentFields({
  investment,
  onCancel,
  onSave,
}: {
  investment: Investment;
  onCancel: () => void;
  onSave: (updates: Partial<Investment>) => void;
}) {
  const [description, setDescription] = useState(investment.description);
  const [amount, setAmount] = useState(investment.amount.toString());
  const [annualRate, setAnnualRate] = useState(investment.annual_rate?.toString() || '');
  const [maturityDate, setMaturityDate] = useState(investment.maturity_date || '');

  return (
    <>
      <div className='space-y-4 py-4'>
        <div className='space-y-2'>
          <Label htmlFor='edit-description'>Descripción</Label>
          <Input id='edit-description' value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>

        <div className='space-y-2'>
          <Label htmlFor='edit-amount'>Monto</Label>
          <NumericInput id='edit-amount' value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>

        <div className='grid gap-4 sm:grid-cols-2'>
          <div className='space-y-2'>
            <Label htmlFor='edit-rate'>TNA %</Label>
            <NumericInput id='edit-rate' value={annualRate} onChange={(e) => setAnnualRate(e.target.value)} />
          </div>

          <div className='space-y-2'>
            <Label htmlFor='edit-maturity'>Vencimiento</Label>
            <Input
              id='edit-maturity'
              type='date'
              value={maturityDate}
              onChange={(e) => setMaturityDate(e.target.value)}
            />
          </div>
        </div>
      </div>
      <DialogFooter>
        <Button variant='outline' onClick={onCancel}>
          Cancelar
        </Button>
        <Button onClick={() => onSave(buildInvestmentUpdate(investment, { description, amount, annualRate, maturityDate }))}>
          Guardar Cambios
        </Button>
      </DialogFooter>
    </>
  );
}

export function EditInvestmentDialog({ investment, open, onOpenChange, onUpdate }: EditInvestmentDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-[500px]'>
        <DialogHeader>
          <DialogTitle>Editar Inversión</DialogTitle>
          <DialogDescription>
            Modifica los detalles de la inversión. La ganancia estimada se recalculará automáticamente.
          </DialogDescription>
        </DialogHeader>
        {investment && (
          <EditInvestmentFields
            key={investment.id}
            investment={investment}
            onCancel={() => onOpenChange(false)}
            onSave={(updates) => {
              onUpdate(investment.id, updates);
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
