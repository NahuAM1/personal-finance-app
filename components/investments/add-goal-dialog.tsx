'use client';

import type React from 'react';
import { useState } from 'react';
import { Car, GraduationCap, Home, PiggyBank, Plane } from 'lucide-react';
import { CurrencySelect } from '@/components/currency/currency-select';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCurrency } from '@/hooks/use-currency';
import type { ExpensePlan, OmitNew } from '@/types/database';

export type NewExpensePlan = OmitNew<ExpensePlan, 'id' | 'user_id' | 'deleted_at' | 'created_at' | 'updated_at'>;

export const PLAN_CATEGORIES = [
  { value: 'Viajes', label: 'Viajes', icon: Plane },
  { value: 'Vehículo', label: 'Vehículo', icon: Car },
  { value: 'Hogar', label: 'Hogar', icon: Home },
  { value: 'Educación', label: 'Educación', icon: GraduationCap },
  { value: 'Otros', label: 'Otros', icon: PiggyBank },
];

interface AddGoalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddPlan: (plan: NewExpensePlan) => void;
}

const emptyPlan = { name: '', targetAmount: '', currency: null as string | null, deadline: '', category: '' };

/** "Crear nueva meta de ahorro" form, the former Nuevo Plan dialog. */
export function AddGoalDialog({ open, onOpenChange, onAddPlan }: AddGoalDialogProps) {
  const { baseCurrency } = useCurrency();
  const [newPlan, setNewPlan] = useState(emptyPlan);

  const handleAddPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlan.name || !newPlan.targetAmount || !newPlan.deadline || !newPlan.category) return;

    onAddPlan({
      name: newPlan.name,
      target_amount: Number.parseFloat(newPlan.targetAmount),
      currency: newPlan.currency ?? baseCurrency,
      current_amount: 0,
      deadline: newPlan.deadline,
      category: newPlan.category,
    });

    setNewPlan(emptyPlan);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Crear Nueva Meta de Ahorro</DialogTitle>
          <DialogDescription>Planifica un gasto futuro importante como un viaje o compra grande</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleAddPlan} className='space-y-4'>
          <div className='space-y-2'>
            <Label htmlFor='plan-name'>Nombre del Plan</Label>
            <Input
              id='plan-name'
              placeholder='ej. Vacaciones en Bariloche'
              value={newPlan.name}
              onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })}
              required
            />
          </div>
          <div className='space-y-2'>
            <Label htmlFor='plan-category'>Categoría</Label>
            <Select
              value={newPlan.category}
              onValueChange={(value) => setNewPlan({ ...newPlan, category: value })}
              required
            >
              <SelectTrigger id='plan-category'>
                <SelectValue placeholder='Selecciona una categoría' />
              </SelectTrigger>
              <SelectContent>
                {PLAN_CATEGORIES.map((category) => (
                  <SelectItem key={category.value} value={category.value}>
                    <div className='flex items-center gap-2'>
                      <category.icon className='h-4 w-4 text-muted-foreground' />
                      {category.label}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className='min-w-0 space-y-2'>
            <Label htmlFor='plan-amount'>Monto Estimado</Label>
            <div className='grid grid-cols-[minmax(0,1fr)_auto] gap-2'>
              <NumericInput
                id='plan-amount'
                name='plan-amount'
                placeholder='0.00'
                value={newPlan.targetAmount}
                onChange={(e) => setNewPlan({ ...newPlan, targetAmount: e.target.value })}
                required
                min={0}
                autoComplete='off'
                className='min-w-0 tabular-nums'
              />
              <CurrencySelect
                id='plan-currency'
                value={newPlan.currency ?? baseCurrency}
                onChange={(value) => setNewPlan({ ...newPlan, currency: value })}
                className='w-[104px]'
                aria-label='Moneda del plan'
              />
            </div>
          </div>
          <div className='space-y-2'>
            <Label htmlFor='plan-deadline'>Fecha Objetivo</Label>
            <Input
              id='plan-deadline'
              type='date'
              value={newPlan.deadline}
              onChange={(e) => setNewPlan({ ...newPlan, deadline: e.target.value })}
              required
            />
          </div>
          <Button type='submit' size='lg' className='w-full'>
            Crear Plan
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
