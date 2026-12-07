'use client';

import type React from 'react';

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
import { Textarea } from '@/components/ui/textarea';
import { Info } from 'lucide-react';
import { format, addMonths } from 'date-fns';
import type { CreditPurchase, CreditInstallment, OmitNew } from '@/types/database';
import { AmountWithCurrencyInput } from '@/components/currency/amount-with-currency-input';
import { useMoneyInput } from '@/hooks/use-money-input';
import { useCurrency } from '@/hooks/use-currency';
import { buildMoneyFields, roundAmount } from '@/lib/currency/money';
import { parseDecimal } from '@/lib/currency/money-input';
import { toast } from 'sonner';
import { CardSelect, useLiveCards } from '@/components/card-form';

interface CreditCardFormProps {
  onSubmit: (data: {
    purchase: OmitNew<CreditPurchase, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
    installments: OmitNew<CreditInstallment, 'id' | 'credit_purchase_id' | 'created_at' | 'updated_at'>[];
  }) => void;
}

const creditCategories = [
  'Tecnología',
  'Electrodomésticos',
  'Muebles',
  'Ropa',
  'Viajes',
  'Educación',
  'Salud',
  'Auto',
  'Otros',
];

export function CreditCardForm({ onSubmit }: CreditCardFormProps) {
  const { state: money, setState: setMoney, toFields, reset: resetMoney, baseCurrency } = useMoneyInput();
  const { format: formatCurrency } = useCurrency();
  const [installments, setInstallments] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [cardId, setCardId] = useState<string | null>(null);
  const { cards, loading: cardsLoading } = useLiveCards();

  const purchaseDate = format(new Date(), 'yyyy-MM-dd');
  const currency = money.currency ?? baseCurrency;
  const totalOriginal = parseDecimal(money.amount);
  const monthlyOriginal =
    Number.isFinite(totalOriginal) && installments
      ? roundAmount(totalOriginal / Number.parseInt(installments))
      : 0;
  const monthlyAmount = monthlyOriginal.toFixed(2);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!money.amount || !installments || !category || !description) return;

    const totalMoney = toFields();
    if (!totalMoney) {
      toast.error('Ingresá un monto y una cotización válidos');
      return;
    }

    const numInstallments = Number.parseInt(installments);
    // The provisional rate is frozen until each installment is paid.
    const monthlyMoney = buildMoneyFields({
      originalAmount: monthlyOriginal,
      currency: totalMoney.currency,
      base: totalMoney.base_currency,
      rate: totalMoney.exchange_rate,
      source: totalMoney.rate_source,
    });
    const today = new Date();

    // Create the purchase object
    const purchase: OmitNew<CreditPurchase, 'id' | 'user_id' | 'created_at' | 'updated_at'> = {
      description,
      category,
      total_amount: totalMoney.amount,
      currency: totalMoney.currency,
      original_amount: totalMoney.original_amount,
      exchange_rate: totalMoney.exchange_rate,
      rate_source: totalMoney.rate_source,
      base_currency: totalMoney.base_currency,
      installments: numInstallments,
      monthly_amount: monthlyMoney.amount,
      start_date: format(today, 'yyyy-MM-dd'),
      card_id: cardId,
    };

    // Create array of installments
    const installmentsData: OmitNew<CreditInstallment, 'id' | 'credit_purchase_id' | 'created_at' | 'updated_at'>[] = Array.from(
      { length: numInstallments },
      (_, index) => {
        const installmentNumber = index + 1;
        // Siempre establecer el día 29 de cada mes como fecha de vencimiento
        const dueDate = addMonths(today, index);
        dueDate.setDate(29);

        return {
          installment_number: installmentNumber,
          due_date: format(dueDate, 'yyyy-MM-dd'),
          ...monthlyMoney,
          paid: false,
          paid_date: null,
          transaction_id: null,
        };
      }
    );

    onSubmit({ purchase, installments: installmentsData });

    resetMoney();
    setInstallments('');
    setCategory('');
    setDescription('');
    setCardId(null);
  };

  return (
    <div className='space-y-6'>
      <div className='flex gap-3 rounded-md bg-muted p-4'>
        <Info className='mt-0.5 h-5 w-5 shrink-0 text-primary' aria-hidden='true' />
        <div className='min-w-0'>
          <h3 className='text-title-sm text-foreground'>
            ¿Cómo funciona?
          </h3>
          <p className='mt-1 text-sm text-muted-foreground'>
            Registra una compra en cuotas y se crearán automáticamente todas las cuotas futuras.
            Luego podrás pagar cada cuota desde “Cuotas del mes”.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className='space-y-4'>
        <div className='grid gap-4 md:grid-cols-2'>
          <AmountWithCurrencyInput
            idPrefix='total'
            label='Monto Total'
            value={money}
            onChange={setMoney}
            date={purchaseDate}
          />

          <div className='space-y-2'>
            <Label htmlFor='installments'>Cantidad de Cuotas</Label>
            <Select
              value={installments}
              onValueChange={setInstallments}
              required
            >
              <SelectTrigger id='installments'>
                <SelectValue placeholder='Selecciona cuotas' />
              </SelectTrigger>
              <SelectContent>
                {[1, 3, 6, 9, 12, 18, 24, 36].map((num) => (
                  <SelectItem key={num} value={num.toString()}>
                    {num} {num === 1 ? 'cuota' : 'cuotas'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className='grid gap-4 md:grid-cols-2'>
          <div className='min-w-0 space-y-2'>
            <Label htmlFor='credit-category'>Categoría</Label>
            <Select value={category} onValueChange={setCategory} required>
              <SelectTrigger id='credit-category'>
                <SelectValue placeholder='Selecciona una categoría' />
              </SelectTrigger>
              <SelectContent>
                {creditCategories.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className='min-w-0 space-y-2'>
            <Label htmlFor='credit-card'>Tarjeta (opcional)</Label>
            <CardSelect id='credit-card' cards={cards} value={cardId} onChange={setCardId} />
            {!cardsLoading && cards.length === 0 && (
              <p className='text-label text-muted-foreground'>
                Todavía no cargaste tarjetas. Podés cargarlas en tu perfil, en “Mis tarjetas”.
              </p>
            )}
          </div>
        </div>

        <div className='space-y-2'>
          <Label htmlFor='credit-description'>Descripción</Label>
          <Textarea
            id='credit-description'
            name='credit-description'
            placeholder='Describe la compra…'
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
            autoComplete='off'
          />
        </div>

        {money.amount && installments && (
          <div className='rounded-md border border-brand-border bg-card p-4 text-center'>
            <div className='text-label text-muted-foreground'>
              {installments === '1' ? 'Pago único' : 'Cuota mensual'}
            </div>
            <div className='mt-1 break-words text-headline text-foreground tabular-nums'>
              {formatCurrency(monthlyOriginal, currency)}
            </div>
            <div className='text-sm text-muted-foreground'>
              {installments === '1' ? 'pago en 1 cuota' : `durante ${installments} meses`}
            </div>
          </div>
        )}

        <Button type='submit' size='lg' className='w-full'>
          Registrar Compra en Cuotas
        </Button>
      </form>
    </div>
  );
}
