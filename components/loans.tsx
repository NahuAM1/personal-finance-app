'use client';

import { useMemo, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { Loan, LoanPayment } from '@/types/database';
import type { LoanEditableFields, LoanRateOverride } from '@/lib/database-api';
import type { MoneyFields } from '@/lib/currency/money';
import { summarizeLoans, type LoanKind } from '@/lib/cuotas/loan-progress';
import { HeaderActionButton } from '@/components/cuotas/header-action-button';
import { LoanCard } from '@/components/cuotas/loan-card';
import { LoanDetail } from '@/components/cuotas/loan-detail';
import { NewLoanForm, type NewLoanData } from '@/components/cuotas/new-loan-form';

interface LoansProps {
  loans: Loan[];
  loanPayments: LoanPayment[];
  onAddLoan: (data: NewLoanData) => void;
  /** `money` is only set when the user edited the rate of a foreign-currency payment. */
  onPayLoanPayment: (paymentId: string, money?: MoneyFields) => void;
  onDeleteLoan: (loanId: string) => void;
  onUpdateLoan: (loanId: string, fields: LoanEditableFields, rate?: LoanRateOverride) => Promise<void>;
  onUpdateLoanPayment: (paymentId: string, fields: Pick<LoanPayment, 'amount' | 'due_date'>) => Promise<void>;
  mode?: LoanKind;
  /**
   * Loan whose detail is open. The Cuotas screen controls it to hide its segmented control while
   * the detail shows; without it the panel keeps the selection itself.
   */
  selectedLoanId?: string | null;
  onSelectLoan?: (loanId: string | null) => void;
}

/**
 * Préstamos and Planes de pago segments of the Stitch Cuotas screen: loan cards that open the
 * Préstamo detail, and the new loan form in a dialog opened from the top bar.
 */
export function Loans({
  loans,
  loanPayments,
  onAddLoan,
  onPayLoanPayment,
  onDeleteLoan,
  onUpdateLoan,
  onUpdateLoanPayment,
  mode = 'loans',
  selectedLoanId,
  onSelectLoan,
}: LoansProps) {
  const isPaymentPlanMode = mode === 'payment_plans';
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const [newLoanOpen, setNewLoanOpen] = useState(false);
  const selectedId = selectedLoanId !== undefined ? selectedLoanId : localSelectedId;
  const selectLoan = onSelectLoan ?? setLocalSelectedId;
  const today = new Date().toISOString().split('T')[0];

  const summaries = useMemo(() => summarizeLoans(loans, loanPayments, mode), [loans, loanPayments, mode]);
  const selected = summaries.find((summary) => summary.loan.id === selectedId) ?? null;

  if (selected) {
    return (
      <LoanDetail
        summary={selected}
        loanPayments={loanPayments}
        onBack={() => selectLoan(null)}
        onPayLoanPayment={onPayLoanPayment}
        onDeleteLoan={(loanId) => {
          onDeleteLoan(loanId);
          selectLoan(null);
        }}
        onUpdateLoan={onUpdateLoan}
        onUpdateLoanPayment={onUpdateLoanPayment}
      />
    );
  }

  const newLabel = isPaymentPlanMode ? 'Nuevo plan' : 'Nuevo préstamo';

  return (
    <div className='flex flex-col gap-3'>
      <HeaderActionButton label={newLabel} onClick={() => setNewLoanOpen(true)} />

      {summaries.length === 0 ? (
        <Card className='flex flex-col items-center gap-3 px-4 py-12 text-center'>
          <div className='flex h-14 w-14 items-center justify-center rounded-full bg-muted'>
            <ArrowLeftRight className='h-7 w-7 text-muted-foreground' aria-hidden='true' />
          </div>
          <h2 className='text-title text-foreground'>
            {isPaymentPlanMode ? 'No tienes planes de pago registrados' : 'No tienes prestamos registrados'}
          </h2>
          <p className='max-w-md text-sm text-muted-foreground'>
            {isPaymentPlanMode
              ? 'Registra planes de pago para hacer seguimiento de tus cuotas mensuales'
              : 'Registra prestamos dados o recibidos para hacer seguimiento de tus deudas y cobros'}
          </p>
          <Button onClick={() => setNewLoanOpen(true)}>{newLabel}</Button>
        </Card>
      ) : (
        <div className='grid gap-3 md:grid-cols-2 lg:gap-4'>
          {summaries.map((summary) => (
            <LoanCard
              key={summary.loan.id}
              summary={summary}
              today={today}
              onOpen={() => selectLoan(summary.loan.id)}
            />
          ))}
        </div>
      )}

      <Dialog open={newLoanOpen} onOpenChange={setNewLoanOpen}>
        <DialogContent className='sm:max-w-2xl'>
          <DialogHeader>
            <DialogTitle>{isPaymentPlanMode ? 'Registrar Nuevo Plan de Pago' : 'Registrar Nuevo Prestamo'}</DialogTitle>
            <DialogDescription>
              {isPaymentPlanMode
                ? 'Registra un plan de pago en cuotas (ej. auto, electrodoméstico)'
                : 'Registra un prestamo dado o recibido para hacer seguimiento'}
            </DialogDescription>
          </DialogHeader>
          <NewLoanForm
            isPaymentPlanMode={isPaymentPlanMode}
            onSubmit={(data) => {
              onAddLoan(data);
              setNewLoanOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
