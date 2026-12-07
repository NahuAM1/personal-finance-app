'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CreditCardForm } from '@/components/credit-card-form';
import type { CreditInstallment, CreditPurchase, OmitNew } from '@/types/database';

export interface NewCreditPurchase {
  purchase: OmitNew<CreditPurchase, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
  installments: OmitNew<CreditInstallment, 'id' | 'credit_purchase_id' | 'created_at' | 'updated_at'>[];
}

interface NewPurchaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: NewCreditPurchase) => void;
}

/** "+ Nueva compra en cuotas": the card purchase form in a bottom sheet (centered modal from sm). */
export function NewPurchaseDialog({ open, onOpenChange, onSubmit }: NewPurchaseDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>Nueva compra en cuotas</DialogTitle>
          <DialogDescription>Registra una nueva compra en cuotas</DialogDescription>
        </DialogHeader>
        <CreditCardForm
          onSubmit={(data) => {
            onSubmit(data);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
