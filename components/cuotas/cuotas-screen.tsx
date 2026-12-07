'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Loans } from '@/components/loans';
import type { LoanEditableFields, LoanRateOverride } from '@/lib/database-api';
import type { MoneyFields } from '@/lib/currency/money';
import type { Loan, LoanPayment } from '@/types/database';
import type { NewLoanData } from './new-loan-form';
import { TarjetasPanel, type TarjetasPanelProps } from './tarjetas-panel';

type Segment = 'tarjetas' | 'prestamos' | 'planes';

const SEGMENTS: readonly Segment[] = ['tarjetas', 'prestamos', 'planes'];

function isSegment(value: string): value is Segment {
  return SEGMENTS.some((segment) => segment === value);
}

export interface CuotasScreenProps extends TarjetasPanelProps {
  loans: Loan[];
  loanPayments: LoanPayment[];
  onAddLoan: (data: NewLoanData) => void;
  /** `money` is only set when the user confirmed the rate of a foreign-currency payment. */
  onPayLoanPayment: (paymentId: string, money?: MoneyFields) => void;
  onDeleteLoan: (loanId: string) => void;
  onUpdateLoan: (loanId: string, fields: LoanEditableFields, rate?: LoanRateOverride) => Promise<void>;
  onUpdateLoanPayment: (paymentId: string, fields: Pick<LoanPayment, 'amount' | 'due_date'>) => Promise<void>;
}

/**
 * Cuotas screen rebuilt from the Stitch export: Tarjetas / Préstamos / Planes de pago segments,
 * with "Ver compras" and the Préstamo detail as sub-screens that hide the segmented control.
 */
export function CuotasScreen({
  loans,
  loanPayments,
  onAddLoan,
  onPayLoanPayment,
  onDeleteLoan,
  onUpdateLoan,
  onUpdateLoanPayment,
  ...tarjetas
}: CuotasScreenProps) {
  const [segment, setSegment] = useState<Segment>('tarjetas');
  const [purchasesOpen, setPurchasesOpen] = useState(false);
  const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null);

  const loanDetailOpen = selectedLoanId !== null && loans.some((loan) => loan.id === selectedLoanId);
  const subScreenOpen = (segment === 'tarjetas' && purchasesOpen) || (segment !== 'tarjetas' && loanDetailOpen);

  const openSubScreen = (): void => {
    // A sub-screen starts at the top, like the app's tab changes.
    window.scrollTo({ top: 0 });
  };

  const loansProps = {
    loans,
    loanPayments,
    onAddLoan,
    onPayLoanPayment,
    onDeleteLoan,
    onUpdateLoan,
    onUpdateLoanPayment,
    selectedLoanId,
    onSelectLoan: (loanId: string | null): void => {
      setSelectedLoanId(loanId);
      openSubScreen();
    },
  };

  return (
    <Tabs
      value={segment}
      onValueChange={(value) => {
        if (isSegment(value)) setSegment(value);
      }}
      className='flex flex-col gap-4'
    >
      {!subScreenOpen && (
        <TabsList aria-label='Tipo de cuotas' className='grid w-full grid-cols-3 lg:max-w-md'>
          <TabsTrigger value='tarjetas' className='whitespace-normal px-1.5 text-label leading-tight'>
            Tarjetas
          </TabsTrigger>
          <TabsTrigger value='prestamos' className='whitespace-normal px-1.5 text-label leading-tight'>
            Préstamos
          </TabsTrigger>
          <TabsTrigger value='planes' className='whitespace-normal px-1.5 text-label leading-tight'>
            Planes de pago
          </TabsTrigger>
        </TabsList>
      )}

      <TabsContent value='tarjetas' className='mt-0'>
        <TarjetasPanel
          {...tarjetas}
          purchasesOpen={purchasesOpen}
          onPurchasesOpenChange={(open) => {
            setPurchasesOpen(open);
            openSubScreen();
          }}
        />
      </TabsContent>

      <TabsContent value='prestamos' className='mt-0'>
        <Loans {...loansProps} mode='loans' />
      </TabsContent>

      <TabsContent value='planes' className='mt-0'>
        <Loans {...loansProps} mode='payment_plans' />
      </TabsContent>
    </Tabs>
  );
}
