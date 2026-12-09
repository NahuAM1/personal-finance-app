'use client';

import { Fragment, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { Label } from '@/components/ui/label';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { format, isPast, isToday, addMonths, parseISO, getMonth, getYear } from 'date-fns';
import { es } from 'date-fns/locale/es';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  CreditCard,
  Calendar,
  Trash2,
  Edit2,
  ChevronsRight,
  ChevronDown,
} from 'lucide-react';
import { useCurrency } from '@/hooks/use-currency';
import { OriginalAmount } from '@/components/currency/original-amount';
import type { CreditPurchase, CreditInstallment } from '@/types/database';
import { roundAmount } from '@/lib/currency/money';
import { CardSelect, useLiveCards } from '@/components/card-form';
import { formatCardLabel } from '@/lib/cards';

type CreditPurchaseData = CreditPurchase;
type CreditInstallmentData = CreditInstallment;

interface PurchaseWithInstallments {
  purchase: CreditPurchaseData;
  installments: CreditInstallmentData[];
}

interface CreditCardOverviewNewProps {
  purchases: CreditPurchaseData[];
  installments: CreditInstallmentData[];
  onDelete: (purchaseId: string) => void;
  onUpdate: (purchaseId: string, updates: Partial<CreditPurchaseData>) => void;
  onPushForward: (purchaseId: string) => void;
  /** Pays one unpaid installment from the installment detail (the caller confirms it). */
  onPayInstallment?: (installmentId: string) => void;
}

export function CreditCardOverviewNew({
  purchases,
  installments,
  onDelete,
  onUpdate,
  onPushForward,
  onPayInstallment,
}: CreditCardOverviewNewProps) {
  const { format: formatCurrency } = useCurrency();
  const { cards } = useLiveCards();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [pushDialogOpen, setPushDialogOpen] = useState(false);
  const [purchaseToDelete, setPurchaseToDelete] = useState<string | null>(null);
  const [purchaseToEdit, setPurchaseToEdit] = useState<CreditPurchaseData | null>(null);
  const [purchaseToPush, setPurchaseToPush] = useState<string | null>(null);

  const today = new Date();
  const currentMonth = getMonth(today);
  const currentYear = getYear(today);
  const nextMonthDate = addMonths(today, 1);
  const nextMonth = getMonth(nextMonthDate);
  const nextYear = getYear(nextMonthDate);
  const currentMonthLabel = format(today, 'MMMM', { locale: es });
  const nextMonthLabel = format(nextMonthDate, 'MMMM', { locale: es });

  // Edit form state
  const [editDescription, setEditDescription] = useState('');
  const [editTotalAmount, setEditTotalAmount] = useState('');
  const [editCardId, setEditCardId] = useState<string | null>(null);

  const editCardOnly: boolean =
    purchaseToEdit !== null &&
    installments.some((inst) => inst.credit_purchase_id === purchaseToEdit.id && inst.paid);

  const cardLabelFor = (cardId: string | null): string | null => {
    if (cardId === null) return null;
    const card = cards.find((item) => item.id === cardId);
    return card ? formatCardLabel(card) : null;
  };

  const handleDeleteClick = (purchase: CreditPurchaseData) => {
    setPurchaseToDelete(purchase.id);
    setDeleteDialogOpen(true);
  };

  const handleEditClick = (purchase: CreditPurchaseData) => {
    setPurchaseToEdit(purchase);
    setEditDescription(purchase.description);
    // The total is edited in the purchase currency; the stored rate converts it to the base.
    setEditTotalAmount(purchase.original_amount.toString());
    setEditCardId(purchase.card_id);
    setEditDialogOpen(true);
  };

  const handlePushClick = (purchaseId: string) => {
    setPurchaseToPush(purchaseId);
    setPushDialogOpen(true);
  };

  const confirmPush = () => {
    if (purchaseToPush) {
      onPushForward(purchaseToPush);
      setPushDialogOpen(false);
      setPurchaseToPush(null);
    }
  };

  const confirmDelete = () => {
    if (purchaseToDelete) {
      onDelete(purchaseToDelete);
      setDeleteDialogOpen(false);
      setPurchaseToDelete(null);
    }
  };

  const confirmEdit = () => {
    if (!purchaseToEdit) return;

    const cardChanged: boolean = editCardId !== purchaseToEdit.card_id;

    if (editCardOnly) {
      if (cardChanged) onUpdate(purchaseToEdit.id, { card_id: editCardId });
      setEditDialogOpen(false);
      return;
    }

    const newOriginalTotal = Number.parseFloat(editTotalAmount);
    const rate = purchaseToEdit.exchange_rate;
    const monthlyOriginal = roundAmount(newOriginalTotal / purchaseToEdit.installments);

    const updates: Partial<CreditPurchaseData> = {
      description: editDescription,
      original_amount: newOriginalTotal,
      total_amount: roundAmount(newOriginalTotal * rate),
      monthly_amount: roundAmount(monthlyOriginal * rate),
    };
    if (cardChanged) updates.card_id = editCardId;

    onUpdate(purchaseToEdit.id, updates);
    setEditDialogOpen(false);
  };

  // Group installments by purchase
  const purchasesWithInstallments: PurchaseWithInstallments[] = purchases.map(purchase => ({
    purchase,
    installments: installments.filter(inst => inst.credit_purchase_id === purchase.id)
      .sort((a, b) => a.installment_number - b.installment_number)
  }));

  // Calculate stats for each purchase
  const enrichedPurchases = purchasesWithInstallments.map(({ purchase, installments: purchaseInstallments }) => {
    const paidCount = purchaseInstallments.filter(inst => inst.paid).length;
    const totalPaid = purchaseInstallments
      .filter(inst => inst.paid)
      .reduce((sum, inst) => sum + inst.amount, 0);
    const totalPending = purchaseInstallments
      .filter(inst => !inst.paid)
      .reduce((sum, inst) => sum + inst.amount, 0);
    const nextUnpaid = purchaseInstallments.find(inst => !inst.paid);
    const hasOverdue = purchaseInstallments.some(
      inst => !inst.paid && isPast(new Date(inst.due_date)) && !isToday(new Date(inst.due_date))
    );
    const isCompleted = paidCount === purchase.installments;

    const currentMonthTotal = purchaseInstallments
      .filter(inst => !inst.paid)
      .filter(inst => {
        const due = parseISO(inst.due_date);
        return getMonth(due) === currentMonth && getYear(due) === currentYear;
      })
      .reduce((sum, inst) => sum + inst.amount, 0);

    const nextMonthTotal = purchaseInstallments
      .filter(inst => !inst.paid)
      .filter(inst => {
        const due = parseISO(inst.due_date);
        return getMonth(due) === nextMonth && getYear(due) === nextYear;
      })
      .reduce((sum, inst) => sum + inst.amount, 0);

    return {
      purchase,
      installments: purchaseInstallments,
      paidCount,
      totalPaid,
      totalPending,
      currentMonthTotal,
      nextMonthTotal,
      nextDueDate: nextUnpaid?.due_date || null,
      hasOverdue,
      isCompleted,
    };
  }).sort((a, b) => {
    // Completed purchases go last
    if (a.isCompleted && !b.isCompleted) return 1;
    if (!a.isCompleted && b.isCompleted) return -1;

    // Sort by next due date
    if (!a.nextDueDate) return 1;
    if (!b.nextDueDate) return -1;

    return new Date(a.nextDueDate).getTime() - new Date(b.nextDueDate).getTime();
  });

  // Aggregate totals across all purchases
  const totalCurrentMonth = enrichedPurchases.reduce(
    (sum, p) => sum + p.currentMonthTotal,
    0
  );
  const totalNextMonth = enrichedPurchases.reduce(
    (sum, p) => sum + p.nextMonthTotal,
    0
  );
  const totalPendingAll = enrichedPurchases.reduce(
    (sum, p) => sum + p.totalPending,
    0
  );

  type EnrichedPurchase = (typeof enrichedPurchases)[number];

  // Presentation only: overdue dates read as danger, dates with an unpaid installment this month as warning.
  const dueDateTone = (data: EnrichedPurchase): string =>
    data.hasOverdue ? 'text-destructive' : data.currentMonthTotal > 0 ? 'text-warning' : 'text-foreground';

  const renderStatusBadge = (data: EnrichedPurchase) =>
    data.isCompleted ? (
      <Badge variant='success' className='shrink-0'>
        <CheckCircle2 className='h-3 w-3' aria-hidden='true' />
        Completado
      </Badge>
    ) : data.hasOverdue ? (
      <Badge variant='destructive' className='shrink-0'>
        <AlertCircle className='h-3 w-3' aria-hidden='true' />
        Vencida
      </Badge>
    ) : (
      <Badge variant='secondary' className='shrink-0'>
        <Clock className='h-3 w-3' aria-hidden='true' />
        En progreso
      </Badge>
    );

  const renderMeta = (data: EnrichedPurchase, cardLabel: string | null) => (
    <p className='mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1 text-label text-muted-foreground'>
      <span>{data.purchase.category}</span>
      {cardLabel && (
        <>
          <span aria-hidden='true'>·</span>
          <span className='flex min-w-0 items-center gap-1 break-words'>
            <CreditCard className='h-3 w-3 shrink-0' aria-hidden='true' />
            {cardLabel}
          </span>
        </>
      )}
    </p>
  );

  const renderActions = (data: EnrichedPurchase) => (
    <div className='flex items-center justify-end gap-1'>
      {!data.isCompleted && (
        <Button
          variant='ghost'
          size='icon'
          onClick={() => handlePushClick(data.purchase.id)}
          title='Mover cuotas pendientes al mes siguiente'
          aria-label='Mover cuotas pendientes al mes siguiente'
        >
          <ChevronsRight className='h-4 w-4 text-primary' />
        </Button>
      )}
      <Button
        variant='ghost'
        size='icon'
        onClick={() => handleEditClick(data.purchase)}
        title={data.paidCount === 0 ? 'Editar compra' : 'Cambiar tarjeta'}
        aria-label={data.paidCount === 0 ? 'Editar compra' : 'Cambiar tarjeta'}
      >
        <Edit2 className='h-4 w-4' />
      </Button>
      {!data.isCompleted && (
        <Button
          variant='ghost'
          size='icon'
          onClick={() => handleDeleteClick(data.purchase)}
          aria-label='Eliminar'
          className='text-destructive hover:bg-error-container hover:text-error-on-container'
        >
          <Trash2 className='h-4 w-4' />
        </Button>
      )}
    </div>
  );

  const renderInstallmentDetails = (data: EnrichedPurchase) => (
    <details className='group'>
      <summary className='flex min-h-11 cursor-pointer list-none items-center gap-1 text-label text-primary hover:underline [&::-webkit-details-marker]:hidden'>
        Ver detalle de cuotas
        <ChevronDown className='h-4 w-4 transition-transform group-open:rotate-180' aria-hidden='true' />
      </summary>
      <div className='mt-1 max-h-48 space-y-2 overflow-y-auto'>
        {data.installments.map((installment) => {
          const isOverdue =
            !installment.paid &&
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
              <span className='flex shrink-0 items-center gap-1.5'>
                {installment.paid ? (
                  <CheckCircle2 className='h-3.5 w-3.5' aria-hidden='true' />
                ) : isOverdue ? (
                  <AlertCircle className='h-3.5 w-3.5' aria-hidden='true' />
                ) : (
                  <Clock className='h-3.5 w-3.5' aria-hidden='true' />
                )}
                Cuota {installment.installment_number}
              </span>
              <div className='flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-0.5'>
                <span className='text-right font-semibold tabular-nums'>
                  {formatCurrency(installment.amount)}
                  <OriginalAmount originalAmount={installment.original_amount} currency={installment.currency} className='text-right' />
                </span>
                <span className='opacity-75 tabular-nums'>
                  {format(new Date(installment.due_date), 'dd/MM/yy')}
                </span>
                {installment.paid && installment.paid_date && (
                  <span className='opacity-75 tabular-nums'>
                    ✓ {format(new Date(installment.paid_date), 'dd/MM/yy')}
                  </span>
                )}
                {!installment.paid && onPayInstallment && (
                  <Button
                    variant='secondary'
                    size='sm'
                    onClick={() => onPayInstallment(installment.id)}
                    aria-label={`Pagar cuota ${installment.installment_number} de ${data.purchase.description}`}
                    className='h-9 px-3 text-label'
                  >
                    Pagar
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );

  if (enrichedPurchases.length === 0) {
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
      <section aria-label='Resumen de compras con tarjeta' className='space-y-3'>
        <div className='grid grid-cols-2 gap-3 lg:grid-cols-3'>
          <Card className='col-span-2 min-w-0 p-4 lg:col-span-1'>
            <p className='text-label text-muted-foreground'>
              Total este mes ({currentMonthLabel})
            </p>
            <p className='mt-1 break-words text-headline text-foreground tabular-nums'>
              {formatCurrency(totalCurrentMonth)}
            </p>
          </Card>
          <Card className='min-w-0 p-4'>
            <p className='text-label text-muted-foreground'>
              Total mes próximo ({nextMonthLabel})
            </p>
            <p className='mt-1 break-words text-title text-foreground tabular-nums lg:text-headline'>
              {formatCurrency(totalNextMonth)}
            </p>
          </Card>
          <Card className='min-w-0 p-4'>
            <p className='text-label text-muted-foreground'>
              Total pendiente
            </p>
            <p className='mt-1 break-words text-title text-foreground tabular-nums lg:text-headline'>
              {formatCurrency(totalPendingAll)}
            </p>
          </Card>
        </div>
      </section>

      {/* Mobile: purchases as a list */}
      <Card className='md:hidden'>
        <ul className='divide-y'>
          {enrichedPurchases.map((data) => {
            const progressPercentage = (data.paidCount / data.purchase.installments) * 100;
            const cardLabel = cardLabelFor(data.purchase.card_id);

            return (
              <li key={data.purchase.id} className='space-y-3 px-4 py-4'>
                <div className='flex items-start justify-between gap-3'>
                  <div className='min-w-0 flex-1'>
                    <h3 className='break-words text-title-sm text-foreground'>
                      {data.purchase.description}
                    </h3>
                    {renderMeta(data, cardLabel)}
                  </div>
                  {renderStatusBadge(data)}
                </div>

                {/* Progress bar */}
                <div className='space-y-1.5'>
                  <div className='flex items-center justify-between text-label'>
                    <span className='text-muted-foreground'>Progreso</span>
                    <span className='text-foreground tabular-nums'>
                      {data.paidCount}/{data.purchase.installments} cuotas
                    </span>
                  </div>
                  <Progress value={progressPercentage} className='h-1.5' />
                </div>

                {/* Financial summary */}
                <div className='grid grid-cols-3 gap-2'>
                  <div className='min-w-0 break-words'>
                    <div className='text-label text-muted-foreground'>Total</div>
                    <div className='text-sm font-semibold text-foreground tabular-nums'>
                      {formatCurrency(data.purchase.total_amount)}
                      <OriginalAmount originalAmount={data.purchase.original_amount} currency={data.purchase.currency} />
                    </div>
                  </div>
                  <div className='min-w-0 break-words'>
                    <div className='text-label text-muted-foreground'>Pagado</div>
                    <div className='text-sm font-semibold text-foreground tabular-nums'>
                      {formatCurrency(data.totalPaid)}
                    </div>
                  </div>
                  <div className='min-w-0 break-words'>
                    <div className='text-label text-muted-foreground'>Pendiente</div>
                    <div className='text-sm font-semibold text-foreground tabular-nums'>
                      {formatCurrency(data.totalPending)}
                    </div>
                  </div>
                </div>

                {/* This month / Next month summary */}
                {!data.isCompleted && (
                  <div className='grid grid-cols-2 gap-2'>
                    <div className='min-w-0 break-words'>
                      <div className='text-label text-muted-foreground'>
                        Este mes ({currentMonthLabel})
                      </div>
                      <div className='text-sm font-semibold text-foreground tabular-nums'>
                        {formatCurrency(data.currentMonthTotal)}
                      </div>
                    </div>
                    <div className='min-w-0 break-words'>
                      <div className='text-label text-muted-foreground'>
                        Mes próximo ({nextMonthLabel})
                      </div>
                      <div className='text-sm font-semibold text-foreground tabular-nums'>
                        {formatCurrency(data.nextMonthTotal)}
                      </div>
                    </div>
                  </div>
                )}

                {/* Next installment info */}
                {!data.isCompleted && data.nextDueDate && (
                  <div className='flex items-center justify-between gap-3 rounded-md bg-muted px-3 py-2'>
                    <div className='flex items-center gap-2 text-sm text-muted-foreground'>
                      <Calendar className='h-4 w-4' aria-hidden='true' />
                      <span>Próxima cuota:</span>
                    </div>
                    <div className={`text-sm font-semibold tabular-nums ${dueDateTone(data)}`}>
                      {format(new Date(data.nextDueDate), "dd 'de' MMM", { locale: es })}
                    </div>
                  </div>
                )}

                {/* Installments list */}
                {renderInstallmentDetails(data)}

                {renderActions(data)}
              </li>
            );
          })}
        </ul>
      </Card>

      {/* Tablet and desktop: purchases as a table */}
      <Card className='hidden overflow-hidden md:block'>
        <div className='overflow-x-auto'>
          <table className='w-full text-sm'>
            <thead>
              <tr className='border-b bg-muted text-left text-label text-muted-foreground'>
                <th scope='col' className='px-4 py-3 font-medium'>Compra</th>
                <th scope='col' className='px-3 py-3 font-medium'>Progreso</th>
                <th scope='col' className='px-3 py-3 font-medium'>Próxima cuota</th>
                <th scope='col' className='px-3 py-3 text-right font-medium'>
                  Este mes ({currentMonthLabel})
                </th>
                <th scope='col' className='px-3 py-3 text-right font-medium'>
                  Mes próximo ({nextMonthLabel})
                </th>
                <th scope='col' className='px-3 py-3 text-right font-medium'>Pendiente</th>
                <th scope='col' className='px-3 py-3'>
                  <span className='sr-only'>Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {enrichedPurchases.map((data) => {
                const progressPercentage = (data.paidCount / data.purchase.installments) * 100;
                const cardLabel = cardLabelFor(data.purchase.card_id);

                return (
                  <Fragment key={data.purchase.id}>
                    <tr className='align-top'>
                      <td className='px-4 pt-3'>
                        <div className='min-w-[9rem] space-y-1.5'>
                          <div>
                            <p className='break-words text-title-sm text-foreground'>
                              {data.purchase.description}
                            </p>
                            {renderMeta(data, cardLabel)}
                          </div>
                          {renderStatusBadge(data)}
                        </div>
                      </td>
                      <td className='px-3 pt-3'>
                        <div className='w-28 space-y-1.5 pt-1'>
                          <Progress value={progressPercentage} className='h-1.5' />
                          <p className='text-label text-muted-foreground tabular-nums'>
                            {data.paidCount}/{data.purchase.installments} cuotas
                          </p>
                        </div>
                      </td>
                      <td className='whitespace-nowrap px-3 pt-3'>
                        {!data.isCompleted && data.nextDueDate && (
                          <span className={`font-semibold tabular-nums ${dueDateTone(data)}`}>
                            {format(new Date(data.nextDueDate), "dd 'de' MMM", { locale: es })}
                          </span>
                        )}
                      </td>
                      <td className='whitespace-nowrap px-3 pt-3 text-right tabular-nums text-foreground'>
                        {!data.isCompleted && formatCurrency(data.currentMonthTotal)}
                      </td>
                      <td className='whitespace-nowrap px-3 pt-3 text-right tabular-nums text-foreground'>
                        {!data.isCompleted && formatCurrency(data.nextMonthTotal)}
                      </td>
                      <td className='whitespace-nowrap px-3 pt-3 text-right'>
                        <p className='font-semibold text-foreground tabular-nums'>
                          {formatCurrency(data.totalPending)}
                        </p>
                        <p className='text-label text-muted-foreground tabular-nums'>
                          Pagado {formatCurrency(data.totalPaid)}
                        </p>
                        <p className='text-label text-muted-foreground tabular-nums'>
                          Total {formatCurrency(data.purchase.total_amount)}
                        </p>
                        <OriginalAmount originalAmount={data.purchase.original_amount} currency={data.purchase.currency} className='text-right' />
                      </td>
                      <td className='px-3 pt-1.5'>
                        {renderActions(data)}
                      </td>
                    </tr>
                    <tr className='border-b last:border-b-0'>
                      <td colSpan={7} className='px-4 pb-2'>
                        {renderInstallmentDetails(data)}
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Estás seguro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. La compra y todas sus cuotas serán eliminadas permanentemente.
              {purchaseToDelete && (() => {
                const purchase = purchases.find(p => p.id === purchaseToDelete);
                const relatedInstallments = installments.filter(i => i.credit_purchase_id === purchaseToDelete);
                const paidCount = relatedInstallments.filter(i => i.paid).length;
                return paidCount > 0 ? ` Las ${paidCount} transacciones pagadas también serán eliminadas.` : '';
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className='bg-destructive text-destructive-foreground hover:bg-destructive/90'
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Edit Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className='sm:max-w-[500px]'>
          <DialogHeader>
            <DialogTitle>Editar Compra</DialogTitle>
            <DialogDescription>
              {editCardOnly
                ? 'Esta compra ya tiene cuotas pagadas, así que solo podés cambiar la tarjeta.'
                : 'Modifica los detalles de la compra. El monto mensual se recalculará automáticamente.'}
            </DialogDescription>
          </DialogHeader>
          <div className='space-y-4 py-4'>
            {!editCardOnly && (
              <>
                <div className='space-y-2'>
                  <Label htmlFor='edit-description'>Descripción</Label>
                  <Input
                    id='edit-description'
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />
                </div>

                <div className='space-y-2'>
                  <Label htmlFor='edit-total'>Monto Total{purchaseToEdit ? ` (${purchaseToEdit.currency})` : ''}</Label>
                  <NumericInput
                    id='edit-total'
                    value={editTotalAmount}
                    onChange={(e) => setEditTotalAmount(e.target.value)}
                  />
                  {purchaseToEdit && editTotalAmount && (
                    <p className='text-label text-muted-foreground tabular-nums'>
                      Cuota mensual: {formatCurrency(Number.parseFloat(editTotalAmount) / purchaseToEdit.installments, purchaseToEdit.currency)}
                    </p>
                  )}
                </div>
              </>
            )}

            <div className='space-y-2'>
              <Label htmlFor='edit-card'>Tarjeta</Label>
              <CardSelect id='edit-card' cards={cards} value={editCardId} onChange={setEditCardId} />
            </div>

            {!editCardOnly && (
              <div className='rounded-md bg-warning-container p-3'>
                <p className='text-label text-warning-on-container'>
                  <strong>Nota:</strong> Solo puedes editar compras que no tengan cuotas pagadas.
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant='outline' onClick={() => setEditDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={confirmEdit}>
              Guardar Cambios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Push Forward Confirmation Dialog */}
      <AlertDialog open={pushDialogOpen} onOpenChange={setPushDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Mover cuotas un mes hacia adelante?</AlertDialogTitle>
            <AlertDialogDescription>
              Cada cuota pendiente de esta compra se moverá un mes hacia adelante.
              Las cuotas ya pagadas no se modifican. Esta acción se puede repetir.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmPush}>
              Mover cuotas
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
