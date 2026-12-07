'use client';

import { useState, useMemo } from 'react';
import { useTransactions } from '@/hooks/use-transactions';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Trash2,
  ChevronLeft,
  ChevronRight,
  ArrowDownLeft,
  ArrowUpRight,
  CreditCard,
  Receipt,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useToast } from '@/hooks/use-toast';
import { useCurrency } from '@/hooks/use-currency';
import { OriginalAmount } from '@/components/currency/original-amount';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import type { Investment } from '@/types/database';

interface HistoryProps {
  onTransactionDeleted?: () => void;
  investments?: Investment[];
}

export function History({ onTransactionDeleted, investments = [] }: HistoryProps = {}) {
  const { toast } = useToast();
  const { transactions, loading, error, deleteTransaction } = useTransactions();
  const { format: formatCurrency } = useCurrency();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [transactionToDelete, setTransactionToDelete] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  type HistoryTransaction = (typeof transactions)[number];

  const groupedTransactions = useMemo(() => {
    const groups: Record<string, typeof transactions> = {};

    transactions
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .forEach((transaction) => {
        const date = format(parseISO(transaction.date), 'yyyy-MM-dd');
        if (!groups[date]) {
          groups[date] = [];
        }
        groups[date].push(transaction);
      });

    return Object.entries(groups).sort(([a], [b]) => b.localeCompare(a));
  }, [transactions]);

  const totalPages = Math.ceil(groupedTransactions.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedGroups = groupedTransactions.slice(startIndex, endIndex);

  const handleDelete = async () => {
    if (!transactionToDelete) return;

    try {
      await deleteTransaction(transactionToDelete);
      toast({
        title: 'Éxito',
        description: 'Transacción eliminada correctamente',
      });
      setDeleteDialogOpen(false);
      setTransactionToDelete(null);

      // Call the callback to reload credit installments data
      if (onTransactionDeleted) {
        onTransactionDeleted();
      }
    } catch (err) {
      toast({
        title: 'Error',
        description: 'No se pudo eliminar la transacción',
        variant: 'destructive',
      });
      console.error('Error deleting transaction:', err);
    }
  };

  const openDeleteDialog = (id: string) => {
    setTransactionToDelete(id);
    setDeleteDialogOpen(true);
  };

  const getTypeLabel = (type: string) => {
    switch (type) {
      case 'income':
        return 'Ingreso';
      case 'expense':
        return 'Gasto';
      case 'credit':
        return 'Crédito';
      default:
        return type;
    }
  };

  // Amount color: income is positive (success), expenses and credit stay neutral.
  const getTypeColor = (type: string) => {
    switch (type) {
      case 'income':
        return 'text-success';
      case 'expense':
      case 'credit':
        return 'text-foreground';
      default:
        return '';
    }
  };

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'income':
        return ArrowDownLeft;
      case 'credit':
        return CreditCard;
      default:
        return ArrowUpRight;
    }
  };

  const getTypeIconCircle = (type: string) =>
    type === 'income' ? 'bg-brand-soft text-primary' : 'bg-muted text-foreground';

  // Sum of the investments that were active at the transaction date
  const getActiveInvestmentsAt = (date: string) => {
    const transactionDate = new Date(date);
    return investments
      .filter((inv) => {
        const invStartDate = new Date(inv.start_date);
        const invEndDate = inv.liquidation_date ? new Date(inv.liquidation_date) : new Date();
        return invStartDate <= transactionDate && transactionDate <= invEndDate && !inv.is_liquidated;
      })
      .reduce((sum, inv) => sum + inv.amount, 0);
  };

  const renderTypeIcon = (type: string) => {
    const TypeIcon = getTypeIcon(type);
    return (
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${getTypeIconCircle(type)}`}
      >
        <TypeIcon className='h-5 w-5' aria-hidden='true' />
      </span>
    );
  };

  // Balance Total and liquid balance (Balance Total - active investments at that point)
  const renderBalances = (transaction: HistoryTransaction) => {
    if (transaction.balance_total === null) {
      return (
        <span className='italic text-subtle'>
          Balances no disponibles (transacción legacy)
        </span>
      );
    }

    const liquidBalanceAtTransaction =
      transaction.balance_total - getActiveInvestmentsAt(transaction.date);

    return (
      <>
        <span>
          Balance Total:{' '}
          <span
            className={`font-medium tabular-nums ${
              transaction.balance_total >= 0 ? 'text-success' : 'text-destructive'
            }`}
          >
            {formatCurrency(transaction.balance_total)}
          </span>
        </span>
        <span>•</span>
        <span>
          Balance Líquido:{' '}
          <span
            className={`font-medium tabular-nums ${
              liquidBalanceAtTransaction >= 0 ? 'text-info' : 'text-destructive'
            }`}
          >
            {formatCurrency(liquidBalanceAtTransaction)}
          </span>
        </span>
      </>
    );
  };

  const renderAmount = (transaction: HistoryTransaction) => (
    <>
      <span
        className={`block whitespace-nowrap text-title-sm tabular-nums ${getTypeColor(
          transaction.type
        )}`}
      >
        {transaction.type === 'expense' || transaction.type === 'credit' ? '-' : '+'}{' '}
        {formatCurrency(transaction.amount)}
      </span>
      <OriginalAmount
        originalAmount={transaction.original_amount}
        currency={transaction.currency}
        className='text-right'
      />
    </>
  );

  const renderDeleteButton = (transaction: HistoryTransaction) => (
    <Button
      variant='ghost'
      size='icon'
      onClick={() => openDeleteDialog(transaction.id)}
      className='shrink-0 text-destructive hover:bg-error-container hover:text-error-on-container'
      aria-label='Eliminar transacción'
    >
      <Trash2 className='h-4 w-4' aria-hidden="true" />
    </Button>
  );

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Historial de Transacciones</CardTitle>
          <CardDescription>Cargando transacciones...</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Historial de Transacciones</CardTitle>
          <CardDescription className='text-destructive'>{error}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <>
      <div className='flex flex-col gap-4'>
        <div className='flex flex-col gap-1 px-1'>
          <h2 className='text-headline text-foreground'>Historial de Transacciones</h2>
          <p className='text-sm text-muted-foreground'>
            {transactions.length === 0
              ? 'No hay transacciones registradas'
              : `${transactions.length} transacciones encontradas`}
          </p>
        </div>

        {groupedTransactions.length === 0 && (
          <Card>
            <CardContent className='flex flex-col items-center gap-3 py-10 text-center sm:py-12'>
              <span className='flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground'>
                <Receipt className='h-6 w-6' aria-hidden='true' />
              </span>
              <p className='text-title text-foreground'>No hay transacciones registradas</p>
            </CardContent>
          </Card>
        )}

        {/* Mobile: day groups with list rows */}
        {groupedTransactions.length > 0 && (
          <div className='flex flex-col gap-4 md:hidden'>
            {paginatedGroups.map(([dateKey, dayTransactions]) => (
              <section key={dateKey} className='flex flex-col gap-2'>
                <h3 className='px-1 text-title-sm text-foreground'>
                  {format(parseISO(dateKey), "d 'de' MMMM 'de' yyyy", { locale: es })}
                </h3>

                <Card className='overflow-hidden'>
                  <ul className='divide-y'>
                    {dayTransactions.map((transaction) => (
                      <li key={transaction.id} className='min-h-14 px-4 py-3'>
                        <div className='flex items-center gap-3'>
                          {renderTypeIcon(transaction.type)}
                          <div className='min-w-0 flex-1'>
                            <p className='break-words text-title-sm text-foreground'>
                              {transaction.description}
                            </p>
                            <p className='break-words text-label text-muted-foreground'>
                              {getTypeLabel(transaction.type)} · {transaction.category}
                            </p>
                            {transaction.installments && (
                              <p className='text-label text-muted-foreground'>
                                Cuota {transaction.current_installment} de{' '}
                                {transaction.installments}
                              </p>
                            )}
                          </div>
                          <div className='shrink-0 text-right'>{renderAmount(transaction)}</div>
                        </div>
                        <div className='mt-1 flex items-center justify-between gap-2 pl-[3.25rem]'>
                          <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-label text-muted-foreground'>
                            {renderBalances(transaction)}
                          </div>
                          {renderDeleteButton(transaction)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              </section>
            ))}
          </div>
        )}

        {/* Desktop: the same rows as a table */}
        {groupedTransactions.length > 0 && (
          <Card className='hidden overflow-hidden md:block'>
            <div className='overflow-x-auto'>
              <table className='w-full text-sm'>
                <thead>
                  <tr className='border-b bg-muted/50'>
                    <th scope='col' className='h-11 whitespace-nowrap px-4 text-left text-label text-muted-foreground'>
                      Fecha
                    </th>
                    <th scope='col' className='h-11 px-4 text-left text-label text-muted-foreground'>
                      Descripción
                    </th>
                    <th scope='col' className='h-11 px-4 text-left text-label text-muted-foreground'>
                      Categoría
                    </th>
                    <th scope='col' className='h-11 px-4 text-right text-label text-muted-foreground'>
                      Monto
                    </th>
                    <th scope='col' className='h-11 px-4 text-right text-label text-muted-foreground'>
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody className='divide-y'>
                  {paginatedGroups.flatMap(([dateKey, dayTransactions]) =>
                    dayTransactions.map((transaction) => (
                      <tr key={transaction.id} className='transition-colors hover:bg-muted/50'>
                        <td className='whitespace-nowrap px-4 py-3 align-middle tabular-nums text-muted-foreground'>
                          {format(parseISO(dateKey), 'd MMM yyyy', { locale: es })}
                        </td>
                        <td className='px-4 py-3 align-middle'>
                          <div className='flex items-center gap-3'>
                            {renderTypeIcon(transaction.type)}
                            <div className='min-w-0'>
                              <p className='break-words text-title-sm text-foreground'>
                                {transaction.description}
                              </p>
                              <p className='text-label text-muted-foreground'>
                                {getTypeLabel(transaction.type)}
                                {transaction.installments && (
                                  <>
                                    {' · '}Cuota {transaction.current_installment} de{' '}
                                    {transaction.installments}
                                  </>
                                )}
                              </p>
                              <div className='mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-label text-muted-foreground'>
                                {renderBalances(transaction)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className='px-4 py-3 align-middle'>
                          <Badge variant='secondary'>{transaction.category}</Badge>
                        </td>
                        <td className='px-4 py-3 text-right align-middle'>
                          {renderAmount(transaction)}
                        </td>
                        <td className='px-2 py-1.5 text-right align-middle'>
                          {renderDeleteButton(transaction)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {totalPages > 1 && (
          <div className='flex items-center justify-between gap-3 px-1'>
            <p className='text-label text-muted-foreground tabular-nums'>
              Página {currentPage} de {totalPages}
            </p>
            <div className='flex items-center gap-2'>
              <Button
                variant='outline'
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
                aria-label='Página anterior'
              >
                <ChevronLeft className='h-4 w-4' aria-hidden="true" />
                Anterior
              </Button>
              <Button
                variant='outline'
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
                aria-label='Página siguiente'
              >
                Siguiente
                <ChevronRight className='h-4 w-4' aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Estás seguro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. Se eliminará permanentemente esta transacción de tu historial.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className='bg-destructive text-destructive-foreground hover:bg-destructive/90'
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
