'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { format } from 'date-fns';
import { es } from 'date-fns/locale/es';
import type { Transaction } from '@/types/database';
import { CheckCircle2, Calendar, CreditCard, Info } from 'lucide-react';
import { useCurrency } from '@/hooks/use-currency';

interface CreditPaymentFormProps {
  transactions: Transaction[];
  onPayInstallment: (installmentId: string) => void;
}

export function CreditPaymentForm({ transactions, onPayInstallment }: CreditPaymentFormProps) {
  const { format: formatCurrency } = useCurrency();
  const [selectedInstallment, setSelectedInstallment] = useState('');

  // Filter only unpaid credit transactions
  const unpaidInstallments = transactions.filter(
    (t) => t.type === 'credit' && t.paid === false
  );

  // Group installments by parent_transaction_id
  const groupedInstallments = unpaidInstallments.reduce((acc, transaction) => {
    const parentId = transaction.parent_transaction_id || transaction.id;
    if (!acc[parentId]) {
      acc[parentId] = [];
    }
    acc[parentId].push(transaction);
    return acc;
  }, {} as Record<string, Transaction[]>);

  const handlePayment = () => {
    if (!selectedInstallment) return;
    onPayInstallment(selectedInstallment);
    setSelectedInstallment('');
  };

  const selectedTransaction = unpaidInstallments.find(
    (t) => t.id === selectedInstallment
  );

  if (unpaidInstallments.length === 0) {
    return (
      <div className='flex flex-col items-center px-4 py-10 text-center'>
        <div className='mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-brand-soft'>
          <CheckCircle2 className='h-8 w-8 text-success' aria-hidden='true' />
        </div>
        <h3 className='mb-1 text-title text-foreground'>
          ¡No hay cuotas pendientes!
        </h3>
        <p className='text-sm text-muted-foreground'>
          Todas tus cuotas están al día
        </p>
      </div>
    );
  }

  return (
    <div className='space-y-6'>
      <div className='flex gap-3 rounded-md bg-muted p-4'>
        <Info className='mt-0.5 h-5 w-5 shrink-0 text-primary' aria-hidden='true' />
        <div className='min-w-0'>
          <h3 className='text-title-sm text-foreground'>
            Registro Manual de Pagos
          </h3>
          <p className='mt-1 text-sm text-muted-foreground'>
            Selecciona la cuota que deseas marcar como pagada
          </p>
        </div>
      </div>

      <div className='space-y-4'>
        <div className='space-y-2'>
          <Label htmlFor='installment-select'>Selecciona una cuota</Label>
          <Select
            value={selectedInstallment}
            onValueChange={setSelectedInstallment}
          >
            <SelectTrigger id='installment-select'>
              <SelectValue placeholder='Elige la cuota a pagar' />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(groupedInstallments).map(([parentId, installments]) => {
                // Get base description (remove "- Cuota X/Y" part)
                const baseDescription = installments[0].description.split(' - Cuota ')[0];

                return (
                  <div key={parentId}>
                    <div className='bg-muted px-2 py-1.5 text-label text-muted-foreground'>
                      {baseDescription}
                    </div>
                    {installments.map((installment) => {
                      const isOverdue = installment.due_date && new Date(installment.due_date) < new Date();

                      return (
                        <SelectItem key={installment.id} value={installment.id}>
                          <div className='flex items-center justify-between gap-2'>
                            <span>
                              Cuota {installment.current_installment}/{installment.installments}
                            </span>
                            <span className='font-semibold tabular-nums'>{formatCurrency(installment.amount)}</span>
                            {installment.due_date && (
                              <span className={`text-xs tabular-nums ${isOverdue ? 'text-destructive font-semibold' : 'text-muted-foreground'}`}>
                                {format(new Date(installment.due_date), 'dd/MM/yyyy')}
                                {isOverdue && ' ⚠️'}
                              </span>
                            )}
                          </div>
                        </SelectItem>
                      );
                    })}
                  </div>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        {selectedTransaction && (
          <div className='space-y-3 rounded-md bg-muted p-4'>
            <div className='flex items-start justify-between gap-3'>
              <span className='shrink-0 text-sm text-muted-foreground'>
                Compra:
              </span>
              <span className='min-w-0 break-words text-right font-medium text-foreground'>
                {selectedTransaction.description.split(' - Cuota ')[0]}
              </span>
            </div>

            <div className='flex items-center justify-between gap-3'>
              <span className='flex shrink-0 items-center gap-1 text-sm text-muted-foreground'>
                <CreditCard className='h-4 w-4' aria-hidden='true' />
                Cuota:
              </span>
              <span className='font-medium text-foreground tabular-nums'>
                {selectedTransaction.current_installment} de {selectedTransaction.installments}
              </span>
            </div>

            <div className='flex items-center justify-between gap-3'>
              <span className='flex shrink-0 items-center gap-1 text-sm text-muted-foreground'>
                <Calendar className='h-4 w-4' aria-hidden='true' />
                Vencimiento:
              </span>
              <span className='text-right font-medium text-foreground'>
                {selectedTransaction.due_date &&
                  format(new Date(selectedTransaction.due_date), "dd 'de' MMMM, yyyy", { locale: es })}
              </span>
            </div>

            <div className='border-t pt-3'>
              <div className='flex items-center justify-between gap-3'>
                <span className='shrink-0 text-sm font-semibold text-muted-foreground'>
                  Monto a pagar:
                </span>
                <span className='min-w-0 break-words text-right text-headline text-foreground tabular-nums'>
                  {formatCurrency(selectedTransaction.amount)}
                </span>
              </div>
            </div>

            <div className='text-label text-muted-foreground'>
              Categoría: {selectedTransaction.category}
            </div>
          </div>
        )}

        <Button
          onClick={handlePayment}
          disabled={!selectedInstallment}
          size='lg'
          className='w-full'
        >
          <CheckCircle2 className='h-4 w-4' aria-hidden='true' />
          Marcar como Pagada
        </Button>
      </div>
    </div>
  );
}
