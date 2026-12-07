'use client';

import { useMemo, useState } from 'react';
import { CalendarCheck, CheckCircle2, CreditCard } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CreditCardOverviewNew } from '@/components/credit-card-overview-new';
import { useLiveCards } from '@/components/card-form';
import { buildCardTiles, buildMonthInstallments, cuotasMonth } from '@/lib/cuotas/card-installments';
import type { MoneyFields } from '@/lib/currency/money';
import type { CreditInstallment, CreditPurchase } from '@/types/database';
import { CardTile } from './card-tile';
import { HeaderActionButton } from './header-action-button';
import { MonthInstallmentList } from './month-installment-list';
import { NewPurchaseDialog, type NewCreditPurchase } from './new-purchase-dialog';
import { PayInstallmentDialog, type PayInstallmentTarget } from './pay-installment-dialog';
import { PayMonthDialog, type InstallmentWithPurchase } from './pay-month-dialog';
import { SubScreenHeader } from './sub-screen-header';

export interface TarjetasPanelProps {
  creditPurchases: CreditPurchase[];
  creditInstallments: CreditInstallment[];
  onAddCreditPurchase: (data: NewCreditPurchase) => void;
  /** `money` is only set when the user confirmed the rate of a foreign-currency installment. */
  onPayCreditInstallment: (installmentId: string, money?: MoneyFields) => void;
  onPayCreditInstallments: (installmentIds: string[]) => Promise<void>;
  onDeleteCreditPurchase: (purchaseId: string) => void;
  onUpdateCreditPurchase: (purchaseId: string, updates: Partial<CreditPurchase>) => void;
  onPushCreditPurchaseForward: (purchaseId: string) => void;
}

interface TarjetasPanelViewProps extends TarjetasPanelProps {
  /** "Ver compras" sub-screen; owned by the Cuotas screen so it can hide the segmented control. */
  purchasesOpen: boolean;
  onPurchasesOpenChange: (open: boolean) => void;
}

/** Tarjetas segment of the Stitch Cuotas screen: per-card tiles, "Cuotas del mes" and its actions. */
export function TarjetasPanel({
  creditPurchases,
  creditInstallments,
  onAddCreditPurchase,
  onPayCreditInstallment,
  onPayCreditInstallments,
  onDeleteCreditPurchase,
  onUpdateCreditPurchase,
  onPushCreditPurchaseForward,
  purchasesOpen,
  onPurchasesOpenChange,
}: TarjetasPanelViewProps) {
  const { cards } = useLiveCards();
  const [newPurchaseOpen, setNewPurchaseOpen] = useState(false);
  const [payMonthOpen, setPayMonthOpen] = useState(false);
  const [payTarget, setPayTarget] = useState<PayInstallmentTarget | null>(null);

  const { monthName } = cuotasMonth(new Date());
  const tiles = useMemo(
    () => buildCardTiles({ purchases: creditPurchases, installments: creditInstallments, cards }),
    [creditPurchases, creditInstallments, cards]
  );
  const rows = useMemo(
    () => buildMonthInstallments({ purchases: creditPurchases, installments: creditInstallments, cards }),
    [creditPurchases, creditInstallments, cards]
  );
  const unpaidInstallments = useMemo(
    () =>
      creditInstallments
        .filter((inst) => !inst.paid)
        .map((inst): InstallmentWithPurchase | null => {
          const purchase = creditPurchases.find((p) => p.id === inst.credit_purchase_id);
          return purchase ? { ...inst, credit_purchase: purchase } : null;
        })
        .filter((inst): inst is InstallmentWithPurchase => inst !== null),
    [creditPurchases, creditInstallments]
  );

  const payFromOverview = (installmentId: string): void => {
    const installment = unpaidInstallments.find((inst) => inst.id === installmentId);
    if (!installment) return;
    setPayTarget({
      installmentId: installment.id,
      description: installment.credit_purchase.description,
      installmentNumber: installment.installment_number,
      installmentsCount: installment.credit_purchase.installments,
      originalAmount: installment.original_amount,
      currency: installment.currency,
    });
  };

  const dialogs = (
    <>
      <NewPurchaseDialog open={newPurchaseOpen} onOpenChange={setNewPurchaseOpen} onSubmit={onAddCreditPurchase} />
      <PayMonthDialog
        open={payMonthOpen}
        onOpenChange={setPayMonthOpen}
        installments={unpaidInstallments}
        cards={cards}
        onPayInstallments={onPayCreditInstallments}
      />
      <PayInstallmentDialog target={payTarget} onClose={() => setPayTarget(null)} onPay={onPayCreditInstallment} />
    </>
  );

  const headerAction = <HeaderActionButton
      label='Nueva compra en cuotas'
      shortLabel='Nueva compra'
      onClick={() => setNewPurchaseOpen(true)}
    />;

  if (purchasesOpen) {
    return (
      <div className='space-y-4'>
        {headerAction}
        <SubScreenHeader
          title='Compras con tarjeta'
          subtitle='Visualiza el progreso de todas tus compras en cuotas'
          backLabel='Volver a Cuotas'
          onBack={() => onPurchasesOpenChange(false)}
        />
        <CreditCardOverviewNew
          purchases={creditPurchases}
          installments={creditInstallments}
          onDelete={onDeleteCreditPurchase}
          onUpdate={onUpdateCreditPurchase}
          onPushForward={onPushCreditPurchaseForward}
          onPayInstallment={payFromOverview}
        />
        {dialogs}
      </div>
    );
  }

  if (creditPurchases.length === 0) {
    return (
      <>
        {headerAction}
        <Card className='flex flex-col items-center gap-3 px-4 py-12 text-center'>
          <div className='flex h-14 w-14 items-center justify-center rounded-full bg-muted'>
            <CreditCard className='h-7 w-7 text-muted-foreground' aria-hidden='true' />
          </div>
          <h2 className='text-title text-foreground'>No hay compras con tarjeta registradas</h2>
          <p className='text-sm text-muted-foreground'>Las compras en cuotas aparecerán aquí</p>
          <Button onClick={() => setNewPurchaseOpen(true)}>Nueva compra en cuotas</Button>
        </Card>
        {dialogs}
      </>
    );
  }

  return (
    <div className='flex flex-col gap-4 lg:gap-6'>
      {headerAction}
      {tiles.length > 0 && (
        <section aria-label='Resumen por tarjeta' className='grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'>
          {tiles.map((tile) => (
            <CardTile key={tile.cardId ?? 'no-card'} tile={tile} monthName={monthName} />
          ))}
        </section>
      )}

      <section aria-labelledby='cuotas-del-mes-title' className='flex flex-col gap-2'>
        <div className='flex items-center justify-between gap-2'>
          <h2 id='cuotas-del-mes-title' className='text-headline-sm text-foreground'>
            Cuotas del mes
          </h2>
          <Button variant='link' className='h-11 px-1' onClick={() => onPurchasesOpenChange(true)}>
            Ver compras
          </Button>
        </div>

        {rows.length > 0 ? (
          <MonthInstallmentList rows={rows} onPay={setPayTarget} />
        ) : (
          <Card className='flex flex-col items-center gap-2 px-4 py-8 text-center'>
            <div className='flex h-12 w-12 items-center justify-center rounded-full bg-muted'>
              <CheckCircle2 className='h-6 w-6 text-success' aria-hidden='true' />
            </div>
            <p className='text-title text-foreground'>No hay cuotas para pagar en {monthName}</p>
            <p className='text-sm text-muted-foreground'>
              {unpaidInstallments.length > 0
                ? 'Tus próximas cuotas aparecen en Ver compras'
                : 'Todas tus cuotas están al día'}
            </p>
          </Card>
        )}

        {unpaidInstallments.length > 0 && (
          <Button variant='outline' className='w-full sm:w-auto sm:self-end' onClick={() => setPayMonthOpen(true)}>
            <CalendarCheck aria-hidden='true' />
            Pagar mes completo
          </Button>
        )}
      </section>
      {dialogs}
    </div>
  );
}
