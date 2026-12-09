'use client';

import {
  Card,
  CardContent,
  CardHeader,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { format, isPast, isToday } from 'date-fns';
import { es } from 'date-fns/locale/es';
import type { Transaction } from '@/types/database';
import { CheckCircle2, Clock, AlertCircle, CreditCard, Calendar, ChevronDown } from 'lucide-react';
import { useCurrency } from '@/hooks/use-currency';

interface CreditCardOverviewProps {
  transactions: Transaction[];
}

interface PurchaseGroup {
  parentId: string;
  baseDescription: string;
  category: string;
  installments: Transaction[];
  totalPaid: number;
  totalPending: number;
  totalAmount: number;
  paidCount: number;
  totalCount: number;
  nextDueDate: string | null;
  isCompleted: boolean;
}

export function CreditCardOverview({ transactions }: CreditCardOverviewProps) {
  const { format: formatCurrency } = useCurrency();
  // Filter only credit transactions
  const creditTransactions = transactions.filter((t) => t.type === 'credit');

  // Group by parent_transaction_id
  const purchaseGroups: Record<string, PurchaseGroup> = {};

  creditTransactions.forEach((transaction) => {
    const parentId = transaction.parent_transaction_id || transaction.id;

    if (!purchaseGroups[parentId]) {
      const baseDescription = transaction.description.split(' - Cuota ')[0];

      purchaseGroups[parentId] = {
        parentId,
        baseDescription,
        category: transaction.category,
        installments: [],
        totalPaid: 0,
        totalPending: 0,
        totalAmount: 0,
        paidCount: 0,
        totalCount: transaction.installments || 1,
        nextDueDate: null,
        isCompleted: false,
      };
    }

    purchaseGroups[parentId].installments.push(transaction);
    purchaseGroups[parentId].totalAmount += transaction.amount;

    if (transaction.paid) {
      purchaseGroups[parentId].totalPaid += transaction.amount;
      purchaseGroups[parentId].paidCount += 1;
    } else {
      purchaseGroups[parentId].totalPending += transaction.amount;

      // Find next due date (earliest unpaid)
      if (
        transaction.due_date &&
        (!purchaseGroups[parentId].nextDueDate ||
          new Date(transaction.due_date) < new Date(purchaseGroups[parentId].nextDueDate!))
      ) {
        purchaseGroups[parentId].nextDueDate = transaction.due_date;
      }
    }
  });

  // Convert to array and sort by next due date
  const purchaseGroupsArray = Object.values(purchaseGroups)
    .map((group) => ({
      ...group,
      isCompleted: group.paidCount === group.totalCount,
    }))
    .sort((a, b) => {
      // Completed purchases go last
      if (a.isCompleted && !b.isCompleted) return 1;
      if (!a.isCompleted && b.isCompleted) return -1;

      // Sort by next due date
      if (!a.nextDueDate) return 1;
      if (!b.nextDueDate) return -1;

      return new Date(a.nextDueDate).getTime() - new Date(b.nextDueDate).getTime();
    });

  if (purchaseGroupsArray.length === 0) {
    return (
      <Card>
        <div className='flex flex-col items-center px-4 py-12 text-center'>
          <div className='mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted'>
            <CreditCard className='h-8 w-8 text-muted-foreground' aria-hidden='true' />
          </div>
          <h3 className='mb-1 text-title text-foreground'>
            No hay compras con tarjeta registradas
          </h3>
          <p className='text-sm text-muted-foreground'>
            Las compras en cuotas aparecerán aquí
          </p>
        </div>
      </Card>
    );
  }

  return (
    <div className='space-y-4'>
      <div>
        <h2 className='text-headline-sm text-foreground'>Compras con Tarjeta de Crédito</h2>
        <p className='text-sm text-muted-foreground'>
          Visualiza el progreso de todas tus compras en cuotas
        </p>
      </div>

      <div className='grid gap-4 md:grid-cols-2'>
        {purchaseGroupsArray.map((purchase) => {
          const progressPercentage = (purchase.paidCount / purchase.totalCount) * 100;
          const hasOverdueInstallment = purchase.installments.some(
            (inst) => !inst.paid && inst.due_date && isPast(new Date(inst.due_date)) && !isToday(new Date(inst.due_date))
          );

          return (
            <Card key={purchase.parentId} className='min-w-0'>
              <CardHeader>
                <div className='flex items-start justify-between gap-3'>
                  <div className='min-w-0 flex-1'>
                    <h3 className='break-words text-title text-foreground'>
                      {purchase.baseDescription}
                    </h3>
                    <p className='mt-0.5 text-label text-muted-foreground'>
                      <span>{purchase.category}</span>
                    </p>
                  </div>
                  {purchase.isCompleted ? (
                    <Badge variant='success' className='shrink-0'>
                      <CheckCircle2 className='h-3 w-3' aria-hidden='true' />
                      Completado
                    </Badge>
                  ) : hasOverdueInstallment ? (
                    <Badge variant='destructive' className='shrink-0'>
                      <AlertCircle className='h-3 w-3' aria-hidden='true' />
                      Vencida
                    </Badge>
                  ) : (
                    <Badge variant='secondary' className='shrink-0'>
                      <Clock className='h-3 w-3' aria-hidden='true' />
                      En progreso
                    </Badge>
                  )}
                </div>
              </CardHeader>

              <CardContent className='space-y-4'>
                {/* Progress bar */}
                <div className='space-y-1.5'>
                  <div className='flex items-center justify-between text-label'>
                    <span className='text-muted-foreground'>
                      Progreso
                    </span>
                    <span className='text-foreground tabular-nums'>
                      {purchase.paidCount}/{purchase.totalCount} cuotas
                    </span>
                  </div>
                  <Progress value={progressPercentage} className='h-1.5' />
                </div>

                {/* Financial summary */}
                <div className='grid grid-cols-3 gap-2'>
                  <div className='min-w-0 break-words'>
                    <div className='text-label text-muted-foreground'>
                      Total
                    </div>
                    <div className='text-sm font-semibold text-foreground tabular-nums'>
                      {formatCurrency(purchase.totalAmount)}
                    </div>
                  </div>
                  <div className='min-w-0 break-words'>
                    <div className='text-label text-muted-foreground'>
                      Pagado
                    </div>
                    <div className='text-sm font-semibold text-foreground tabular-nums'>
                      {formatCurrency(purchase.totalPaid)}
                    </div>
                  </div>
                  <div className='min-w-0 break-words'>
                    <div className='text-label text-muted-foreground'>
                      Pendiente
                    </div>
                    <div className='text-sm font-semibold text-foreground tabular-nums'>
                      {formatCurrency(purchase.totalPending)}
                    </div>
                  </div>
                </div>

                {/* Next installment info */}
                {!purchase.isCompleted && purchase.nextDueDate && (
                  <div className='flex items-center justify-between gap-3 rounded-md bg-muted px-3 py-2'>
                    <div className='flex items-center gap-2 text-sm text-muted-foreground'>
                      <Calendar className='h-4 w-4' aria-hidden='true' />
                      <span>Próxima cuota:</span>
                    </div>
                    <div
                      className={`text-sm font-semibold tabular-nums ${
                        hasOverdueInstallment ? 'text-destructive' : 'text-foreground'
                      }`}
                    >
                      {format(new Date(purchase.nextDueDate), "dd 'de' MMM", { locale: es })}
                    </div>
                  </div>
                )}

                {/* Installments list */}
                <details className='group'>
                  <summary className='flex min-h-11 cursor-pointer list-none items-center gap-1 text-label text-primary hover:underline [&::-webkit-details-marker]:hidden'>
                    Ver detalle de cuotas
                    <ChevronDown className='h-4 w-4 transition-transform group-open:rotate-180' aria-hidden='true' />
                  </summary>
                  <div className='mt-1 max-h-48 space-y-2 overflow-y-auto'>
                    {purchase.installments
                      .sort((a, b) => (a.current_installment || 0) - (b.current_installment || 0))
                      .map((installment) => {
                        const isOverdue =
                          !installment.paid &&
                          installment.due_date &&
                          isPast(new Date(installment.due_date)) &&
                          !isToday(new Date(installment.due_date));

                        return (
                          <div
                            key={installment.id}
                            className={`flex items-center justify-between gap-3 rounded-md px-3 py-2 text-label ${
                              installment.paid
                                ? 'bg-brand-soft text-success'
                                : isOverdue
                                ? 'bg-error-container text-error-on-container'
                                : 'bg-muted text-foreground'
                            }`}
                          >
                            <span className='flex items-center gap-1.5'>
                              {installment.paid ? (
                                <CheckCircle2 className='h-3.5 w-3.5' aria-hidden='true' />
                              ) : isOverdue ? (
                                <AlertCircle className='h-3.5 w-3.5' aria-hidden='true' />
                              ) : (
                                <Clock className='h-3.5 w-3.5' aria-hidden='true' />
                              )}
                              Cuota {installment.current_installment}
                            </span>
                            <div className='flex items-center gap-2'>
                              <span className='font-semibold tabular-nums'>
                                {formatCurrency(installment.amount)}
                              </span>
                              {installment.due_date && (
                                <span className='opacity-75 tabular-nums'>
                                  {format(new Date(installment.due_date), 'dd/MM/yy')}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </details>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
