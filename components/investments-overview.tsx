'use client';

import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Button, buttonVariants } from '@/components/ui/button';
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
import { format, differenceInDays, isPast, isToday } from 'date-fns';
import { es } from 'date-fns/locale';
import type { Investment } from '@/types/database';
import { TrendingUp, Calendar, DollarSign, CheckCircle2, Clock, Percent, Trash2, Edit2 } from 'lucide-react';
import { useCurrency } from '@/hooks/use-currency';
import { OriginalAmount } from '@/components/currency/original-amount';
import { cn } from '@/lib/utils';

interface InvestmentsOverviewProps {
  investments: Investment[];
  onDelete: (investmentId: string) => void;
  onUpdate: (investmentId: string, updates: Partial<Investment>) => void;
}

const investmentTypeLabels: Record<string, string> = {
  plazo_fijo: 'Plazo Fijo',
  fci: 'FCI',
  bonos: 'Bonos',
  acciones: 'Acciones',
  crypto: 'Crypto',
  letras: 'Letras',
  cedears: 'CEDEARs',
  cauciones: 'Cauciones',
  fondos_comunes_inversion: 'Fondos Comunes de Inversión',
  compra_divisas: 'Compra de Divisas',
};

const cryptoIcons: Record<string, string> = {
  BTC: 'https://etoro-cdn.etorostatic.com/market-avatars/btc/150x150.png',
  ETH: 'https://etoro-cdn.etorostatic.com/market-avatars/eth-usd/150x150.png',
  SOL: 'https://etoro-cdn.etorostatic.com/market-avatars/100063/150x150.png',
  XRP: 'https://etoro-cdn.etorostatic.com/market-avatars/100003/150x150.png',
  ADA: 'https://etoro-cdn.etorostatic.com/market-avatars/100017/150x150.png',
  XLM: 'https://etoro-cdn.etorostatic.com/market-avatars/100020/150x150.png',
  BNB: 'https://etoro-cdn.etorostatic.com/market-avatars/100030/150x150.png',
  DOGE: 'https://etoro-cdn.etorostatic.com/market-avatars/100043/150x150.png',
  LINK: 'https://etoro-cdn.etorostatic.com/market-avatars/100040/150x150.png',
  USDC: 'https://etoro-cdn.etorostatic.com/market-avatars/100444/150x150.png',
};

// Allocation donut colors: one chart token per slice, legend dots use the matching background.
const allocationStrokes = ['stroke-chart-1', 'stroke-chart-2', 'stroke-chart-3', 'stroke-chart-4', 'stroke-chart-5'];
const allocationDots = ['bg-chart-1', 'bg-chart-2', 'bg-chart-3', 'bg-chart-4', 'bg-chart-5'];
const ALLOCATION_SLICES = allocationStrokes.length;

/** Maturity figures of one investment, computed exactly as the former card did. */
function getMaturityInfo(investment: Investment) {
  const daysElapsed = differenceInDays(
    new Date(),
    new Date(investment.start_date)
  );
  const isMatured = investment.maturity_date
    ? isPast(new Date(investment.maturity_date)) && !isToday(new Date(investment.maturity_date))
    : false;
  const daysUntilMaturity = investment.maturity_date
    ? differenceInDays(new Date(investment.maturity_date), new Date())
    : null;

  const totalDays = investment.maturity_date
    ? differenceInDays(
        new Date(investment.maturity_date),
        new Date(investment.start_date)
      )
    : null;
  const progressPercentage =
    totalDays && totalDays > 0 ? Math.min((daysElapsed / totalDays) * 100, 100) : 0;

  return { daysElapsed, isMatured, daysUntilMaturity, totalDays, progressPercentage };
}

function getMaturityMessage(daysUntilMaturity: number, isMatured: boolean) {
  return daysUntilMaturity > 0
    ? `Faltan ${daysUntilMaturity} días para el vencimiento`
    : isMatured
    ? '¡Ya venció! Puedes liquidarla'
    : 'Vence hoy';
}

function StatusBadge({ investment, isMatured }: { investment: Investment; isMatured: boolean }) {
  if (investment.is_liquidated) {
    return (
      <Badge variant='success'>
        <CheckCircle2 className='h-3 w-3' />
        Liquidada
      </Badge>
    );
  }
  if (isMatured) {
    return (
      <Badge variant='warning'>
        <TrendingUp className='h-3 w-3' />
        Vencida
      </Badge>
    );
  }
  return (
    <Badge variant='secondary'>
      <Clock className='h-3 w-3' />
      Activa
    </Badge>
  );
}

function HoldingIcon({ investment }: { investment: Investment }) {
  if (investment.investment_type === 'crypto' && investment.currency && cryptoIcons[investment.currency]) {
    return (
      <img
        src={cryptoIcons[investment.currency]}
        alt={investment.currency}
        className='h-10 w-10 shrink-0 rounded-full'
      />
    );
  }
  const Icon = investment.investment_type === 'compra_divisas' ? DollarSign : TrendingUp;
  return (
    <span
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
        investment.is_liquidated ? 'bg-muted text-muted-foreground' : 'bg-brand-soft text-primary'
      )}
      aria-hidden='true'
    >
      <Icon className='h-5 w-5' />
    </span>
  );
}

export function InvestmentsOverview({ investments, onDelete, onUpdate }: InvestmentsOverviewProps) {
  const { baseCurrency, format: formatCurrency } = useCurrency();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [investmentToDelete, setInvestmentToDelete] = useState<string | null>(null);
  const [investmentToEdit, setInvestmentToEdit] = useState<Investment | null>(null);

  // Edit form state
  const [editDescription, setEditDescription] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editAnnualRate, setEditAnnualRate] = useState('');
  const [editMaturityDate, setEditMaturityDate] = useState('');

  // Sort: Active first, then by start date
  const sortedInvestments = [...investments].sort((a, b) => {
    if (a.is_liquidated && !b.is_liquidated) return 1;
    if (!a.is_liquidated && b.is_liquidated) return -1;
    return new Date(b.start_date).getTime() - new Date(a.start_date).getTime();
  });

  const handleDeleteClick = (investment: Investment) => {
    setInvestmentToDelete(investment.id);
    setDeleteDialogOpen(true);
  };

  const handleEditClick = (investment: Investment) => {
    setInvestmentToEdit(investment);
    setEditDescription(investment.description);
    setEditAmount(investment.amount.toString());
    setEditAnnualRate(investment.annual_rate?.toString() || '');
    setEditMaturityDate(investment.maturity_date || '');
    setEditDialogOpen(true);
  };

  const confirmDelete = () => {
    if (investmentToDelete) {
      onDelete(investmentToDelete);
      setDeleteDialogOpen(false);
      setInvestmentToDelete(null);
    }
  };

  const confirmEdit = () => {
    if (!investmentToEdit) return;

    const updates: Partial<Investment> = {
      description: editDescription,
      amount: Number.parseFloat(editAmount),
      annual_rate: editAnnualRate ? Number.parseFloat(editAnnualRate) : null,
      maturity_date: editMaturityDate || null,
    };

    // Recalculate estimated return if dates and rate are available
    if (editAnnualRate && editMaturityDate && investmentToEdit.start_date) {
      const principal = Number.parseFloat(editAmount);
      const rate = Number.parseFloat(editAnnualRate) / 100;
      const days = differenceInDays(new Date(editMaturityDate), new Date(investmentToEdit.start_date));

      if (days > 0) {
        updates.estimated_return = principal * rate * (days / 365);
      }
    }

    onUpdate(investmentToEdit.id, updates);
    setEditDialogOpen(false);
    setInvestmentToEdit(null);
  };

  if (investments.length === 0) {
    return (
      <Card>
        <CardContent className='pt-4 sm:pt-5'>
          <div className='flex flex-col items-center py-12 text-center'>
            <span className='mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted text-muted-foreground'>
              <TrendingUp className='h-8 w-8' />
            </span>
            <h3 className='mb-2 text-title text-foreground'>
              No hay inversiones registradas
            </h3>
            <p className='text-sm text-muted-foreground'>
              Las inversiones aparecerán aquí
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  // Calculate totals
  const activeInvestments = investments.filter((inv) => !inv.is_liquidated);
  const totalInvested = activeInvestments.reduce((sum, inv) => sum + inv.amount, 0);
  const totalEstimatedReturns = activeInvestments.reduce(
    (sum, inv) => sum + inv.estimated_return,
    0
  );

  // Allocation of the active capital by investment type (presentation only). The
  // chart has five color tokens, so the smallest types are grouped into "Otros".
  const allocationByType = Object.entries(
    activeInvestments.reduce<Record<string, number>>((acc, inv) => {
      acc[inv.investment_type] = (acc[inv.investment_type] ?? 0) + inv.amount;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]);
  const allocation =
    allocationByType.length > ALLOCATION_SLICES
      ? [
          ...allocationByType.slice(0, ALLOCATION_SLICES - 1).map(([type, value]) => ({
            label: investmentTypeLabels[type] ?? type,
            value,
          })),
          {
            label: 'Otros',
            value: allocationByType
              .slice(ALLOCATION_SLICES - 1)
              .reduce((sum, [, value]) => sum + value, 0),
          },
        ]
      : allocationByType.map(([type, value]) => ({
          label: investmentTypeLabels[type] ?? type,
          value,
        }));
  const allocationSlices = allocation.reduce<
    { label: string; percent: number; offset: number }[]
  >((slices, item) => {
    const percent = totalInvested > 0 ? (item.value / totalInvested) * 100 : 0;
    const previous = slices[slices.length - 1];
    const offset = previous ? previous.offset + previous.percent : 0;
    return [...slices, { label: item.label, percent, offset }];
  }, []);

  /** Gain or loss line of an investment, with the same copy the former card used. */
  const getReturnSummary = (investment: Investment) => {
    if (investment.investment_type === 'compra_divisas' && investment.currency && investment.exchange_rate) {
      if (!investment.is_liquidated) return null;
      const actualReturn = investment.actual_return || 0;
      return {
        label: actualReturn >= 0 ? 'Ganancia' : 'Pérdida',
        text: `${actualReturn >= 0 ? '+' : ''}${formatCurrency(actualReturn)}`,
        positive: actualReturn >= 0,
      };
    }
    const value = investment.is_liquidated ? investment.actual_return || 0 : investment.estimated_return;
    return {
      label: investment.is_liquidated ? 'Ganancia Real' : 'Ganancia Est.',
      text: `+${formatCurrency(value)}`,
      positive: value >= 0,
    };
  };

  /** Bottom-line total of an investment, with the same rules the former card used. */
  const getTotalSummary = (investment: Investment) => {
    if (investment.investment_type === 'compra_divisas' && investment.is_liquidated) {
      const value = investment.amount + (investment.actual_return || 0);
      return {
        label: 'Total Liquidado:',
        value,
        tone: value >= investment.amount ? 'text-success' : 'text-destructive',
      };
    }
    if (investment.investment_type === 'compra_divisas') {
      return { label: 'Capital Invertido:', value: investment.amount, tone: 'text-foreground' };
    }
    return {
      label: `Total ${investment.is_liquidated ? 'Liquidado' : 'Esperado'}:`,
      value: investment.amount + (investment.is_liquidated ? investment.actual_return || 0 : investment.estimated_return),
      tone: 'text-foreground',
    };
  };

  const isCurrencyHolding = (investment: Investment) =>
    Boolean(investment.investment_type === 'compra_divisas' && investment.currency && investment.exchange_rate);

  const renderInvestedAmount = (investment: Investment) => (
    <>
      {formatCurrency(investment.amount)}
      {investment.investment_type !== 'compra_divisas' && investment.investment_type !== 'crypto' && (
        <OriginalAmount originalAmount={investment.original_amount} currency={investment.currency} />
      )}
    </>
  );

  const renderActions = (investment: Investment) =>
    !investment.is_liquidated && (
      <div className='flex shrink-0 items-center'>
        <Button
          variant='ghost'
          size='icon'
          aria-label='Editar'
          onClick={() => handleEditClick(investment)}
        >
          <Edit2 className='h-4 w-4' />
        </Button>
        <Button
          variant='ghost'
          size='icon'
          aria-label='Eliminar'
          onClick={() => handleDeleteClick(investment)}
        >
          <Trash2 className='h-4 w-4 text-destructive' />
        </Button>
      </div>
    );

  return (
    <div className='space-y-4'>
      <div className='space-y-1'>
        <h2 className='text-headline text-foreground'>Portafolio de Inversiones</h2>
        <p className='text-sm text-muted-foreground'>
          Visualiza todas tus inversiones activas y liquidadas
        </p>
      </div>

      {/* Portfolio summary: hero amount next to the allocation donut */}
      {activeInvestments.length > 0 && (
        <Card>
          <CardContent className='grid gap-6 pt-4 sm:pt-5 lg:grid-cols-2'>
            <div className='flex min-w-0 flex-col gap-4'>
              <div className='min-w-0'>
                <div className='text-label text-muted-foreground'>
                  Capital Invertido
                </div>
                <div className='mt-1 break-words text-display-mobile text-foreground tabular-nums lg:text-display'>
                  {formatCurrency(totalInvested)}
                </div>
              </div>
              <div className='flex flex-wrap items-center gap-2'>
                <Badge variant='success' className='tabular-nums'>
                  +{formatCurrency(totalEstimatedReturns)}
                </Badge>
                <span className='text-label text-muted-foreground'>
                  Ganancia Estimada
                </span>
              </div>
              <div className='flex items-center justify-between gap-3 border-t pt-3'>
                <span className='text-label text-muted-foreground'>
                  Inversiones Activas
                </span>
                <span className='text-title-sm text-foreground tabular-nums'>
                  {activeInvestments.length}
                </span>
              </div>
            </div>

            <div className='flex items-center gap-6 border-t pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0'>
              <svg viewBox='0 0 36 36' className='h-24 w-24 shrink-0 -rotate-90 lg:h-32 lg:w-32' aria-hidden='true'>
                <circle cx='18' cy='18' r='15.9155' fill='none' strokeWidth='4' className='stroke-muted' />
                {allocationSlices.map((slice, index) =>
                  slice.percent > 0 ? (
                    <circle
                      key={slice.label}
                      cx='18'
                      cy='18'
                      r='15.9155'
                      fill='none'
                      strokeWidth='4'
                      strokeDasharray={`${slice.percent} ${100 - slice.percent}`}
                      strokeDashoffset={-slice.offset}
                      className={allocationStrokes[index]}
                    />
                  ) : null
                )}
              </svg>
              <ul className='min-w-0 flex-1 space-y-2'>
                {allocationSlices.map((slice, index) => (
                  <li key={slice.label} className='flex items-center justify-between gap-3'>
                    <span className='flex min-w-0 items-center gap-2'>
                      <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', allocationDots[index])} aria-hidden='true' />
                      <span className='truncate text-sm text-foreground'>{slice.label}</span>
                    </span>
                    <span className='text-label text-foreground tabular-nums'>
                      {Math.round(slice.percent)}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Holdings: mobile list */}
      <Card className='md:hidden'>
        <ul className='divide-y'>
          {sortedInvestments.map((investment) => {
            const { daysElapsed, isMatured, daysUntilMaturity, totalDays, progressPercentage } =
              getMaturityInfo(investment);
            const returnSummary = getReturnSummary(investment);
            const totalSummary = getTotalSummary(investment);

            return (
              <li key={investment.id} className='space-y-3 px-4 py-4'>
                <div className='flex items-start gap-3'>
                  <HoldingIcon investment={investment} />
                  <div className='min-w-0 flex-1'>
                    <div className='break-words text-title-sm text-foreground'>
                      {investment.description}
                    </div>
                    <div className='mt-1 flex flex-wrap items-center gap-2'>
                      <span className='text-label text-muted-foreground'>
                        {investmentTypeLabels[investment.investment_type]}
                      </span>
                      <StatusBadge investment={investment} isMatured={isMatured} />
                    </div>
                  </div>
                  {renderActions(investment)}
                </div>

                {/* Progress bar for maturity */}
                {investment.maturity_date && !investment.is_liquidated && (
                  <div className='space-y-2'>
                    <div className='flex items-center justify-between text-label'>
                      <span className='text-muted-foreground'>
                        Progreso
                      </span>
                      <span className='text-foreground tabular-nums'>
                        {daysElapsed} / {totalDays} días
                      </span>
                    </div>
                    <Progress value={progressPercentage} className='h-2' />
                  </div>
                )}

                {/* Financial details */}
                <div className='grid grid-cols-2 gap-2'>
                  {isCurrencyHolding(investment) ? (
                    <>
                      <div className='min-w-0 rounded-md bg-muted p-3'>
                        <div className='mb-1 text-label text-muted-foreground'>
                          Invertido ({baseCurrency})
                        </div>
                        <div className='text-title-sm text-foreground tabular-nums'>
                          {renderInvestedAmount(investment)}
                        </div>
                      </div>
                      <div className='min-w-0 rounded-md bg-muted p-3'>
                        <div className='mb-1 text-label text-muted-foreground'>
                          Unidades {investment.currency}
                        </div>
                        <div className='text-title-sm text-foreground tabular-nums'>
                          {(investment.amount / investment.exchange_rate).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className='min-w-0 rounded-md bg-muted p-3'>
                      <div className='mb-1 text-label text-muted-foreground'>
                        Capital
                      </div>
                      <div className='text-title-sm text-foreground tabular-nums'>
                        {formatCurrency(investment.amount)}
                      </div>
                    </div>
                  )}
                  {returnSummary && (
                    <div className='min-w-0 rounded-md bg-muted p-3'>
                      <div className='mb-1 text-label text-muted-foreground'>
                        {returnSummary.label}
                      </div>
                      <div
                        className={cn(
                          'text-title-sm tabular-nums',
                          returnSummary.positive ? 'text-success' : 'text-destructive'
                        )}
                      >
                        {returnSummary.text}
                      </div>
                    </div>
                  )}
                </div>

                {/* Dates and rates */}
                <dl className='space-y-2 text-sm'>
                  {isCurrencyHolding(investment) && (
                    <div className='flex items-center justify-between gap-3'>
                      <dt className='flex items-center gap-1 text-muted-foreground'>
                        <DollarSign className='h-3 w-3' />
                        TC Compra:
                      </dt>
                      <dd className='font-medium text-foreground tabular-nums'>
                        {formatCurrency(investment.exchange_rate)}
                      </dd>
                    </div>
                  )}

                  <div className='flex items-center justify-between gap-3'>
                    <dt className='flex items-center gap-1 text-muted-foreground'>
                      <Calendar className='h-3 w-3' />
                      Inicio:
                    </dt>
                    <dd className='font-medium text-foreground tabular-nums'>
                      {format(new Date(investment.start_date), 'dd/MM/yyyy')}
                    </dd>
                  </div>

                  {investment.maturity_date && (
                    <div className='flex items-center justify-between gap-3'>
                      <dt className='flex items-center gap-1 text-muted-foreground'>
                        <Calendar className='h-3 w-3' />
                        {investment.is_liquidated ? 'Vencimiento:' : 'Vence:'}
                      </dt>
                      <dd
                        className={cn(
                          'font-medium tabular-nums',
                          isMatured && !investment.is_liquidated ? 'font-semibold text-warning' : 'text-foreground'
                        )}
                      >
                        {format(new Date(investment.maturity_date), 'dd/MM/yyyy')}
                        {isMatured && !investment.is_liquidated && ' ✓'}
                      </dd>
                    </div>
                  )}

                  {investment.is_liquidated && investment.liquidation_date && (
                    <div className='flex items-center justify-between gap-3'>
                      <dt className='flex items-center gap-1 text-muted-foreground'>
                        <CheckCircle2 className='h-3 w-3' />
                        Liquidada:
                      </dt>
                      <dd className='font-medium text-success tabular-nums'>
                        {format(new Date(investment.liquidation_date), 'dd/MM/yyyy')}
                      </dd>
                    </div>
                  )}

                  {/* TNA if available */}
                  {investment.annual_rate && (
                    <div className='flex items-center justify-between gap-3'>
                      <dt className='flex items-center gap-1 text-muted-foreground'>
                        <Percent className='h-3 w-3' />
                        TNA:
                      </dt>
                      <dd className='font-semibold text-foreground tabular-nums'>{investment.annual_rate}%</dd>
                    </div>
                  )}
                </dl>

                {/* Days until maturity for active investments */}
                {!investment.is_liquidated && investment.maturity_date && daysUntilMaturity !== null && (
                  <div
                    className={cn(
                      'rounded-md px-3 py-2 text-center text-label',
                      isMatured ? 'bg-warning-container text-warning-on-container' : 'bg-muted text-muted-foreground'
                    )}
                  >
                    {getMaturityMessage(daysUntilMaturity, isMatured)}
                  </div>
                )}

                {/* Total return */}
                <div className='flex items-center justify-between gap-3 border-t pt-3'>
                  <span className='text-sm font-semibold text-muted-foreground'>
                    {totalSummary.label}
                  </span>
                  <span className={cn('text-headline-sm tabular-nums', totalSummary.tone)}>
                    {formatCurrency(totalSummary.value)}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      {/* Holdings: desktop table */}
      <Card className='hidden overflow-hidden md:block'>
        <div className='overflow-x-auto'>
          <table className='w-full text-sm'>
            <thead className='border-b bg-muted text-label text-muted-foreground'>
              <tr>
                <th className='px-4 py-3 text-left font-medium'>Inversión</th>
                <th className='px-4 py-3 text-left font-medium'>Vencimiento</th>
                <th className='px-4 py-3 text-right font-medium'>TNA</th>
                <th className='px-4 py-3 text-right font-medium'>Capital</th>
                <th className='px-4 py-3 text-right font-medium'>Ganancia</th>
                <th className='px-4 py-3 text-right font-medium'>Total</th>
                <th className='px-2 py-3'>
                  <span className='sr-only'>Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody className='divide-y'>
              {sortedInvestments.map((investment) => {
                const { daysElapsed, isMatured, daysUntilMaturity, totalDays, progressPercentage } =
                  getMaturityInfo(investment);
                const returnSummary = getReturnSummary(investment);
                const totalSummary = getTotalSummary(investment);

                return (
                  <tr key={investment.id} className='align-top transition-colors hover:bg-muted/50'>
                    <td className='px-4 py-3'>
                      <div className='flex items-start gap-3'>
                        <HoldingIcon investment={investment} />
                        <div className='min-w-0'>
                          <div className='break-words text-title-sm text-foreground'>
                            {investment.description}
                          </div>
                          <div className='mt-1 flex flex-wrap items-center gap-2'>
                            <span className='text-label text-muted-foreground'>
                              {investmentTypeLabels[investment.investment_type]}
                            </span>
                            <StatusBadge investment={investment} isMatured={isMatured} />
                          </div>
                          <div className='mt-1 text-label text-muted-foreground tabular-nums'>
                            Inicio: {format(new Date(investment.start_date), 'dd/MM/yyyy')}
                          </div>
                          {isCurrencyHolding(investment) && (
                            <div className='mt-1 text-label text-muted-foreground tabular-nums'>
                              Unidades {investment.currency}:{' '}
                              {(investment.amount / investment.exchange_rate).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                              {' · '}TC Compra: {formatCurrency(investment.exchange_rate)}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className='px-4 py-3'>
                      {investment.maturity_date ? (
                        <div className='space-y-2'>
                          <div
                            className={cn(
                              'font-medium tabular-nums',
                              isMatured && !investment.is_liquidated ? 'font-semibold text-warning' : 'text-foreground'
                            )}
                          >
                            {format(new Date(investment.maturity_date), 'dd/MM/yyyy')}
                            {isMatured && !investment.is_liquidated && ' ✓'}
                          </div>
                          {!investment.is_liquidated && (
                            <div className='w-32 space-y-1'>
                              <Progress value={progressPercentage} className='h-1.5' />
                              <div className='text-label text-muted-foreground tabular-nums'>
                                {daysElapsed} / {totalDays} días
                              </div>
                            </div>
                          )}
                          {!investment.is_liquidated && daysUntilMaturity !== null && (
                            <div
                              className={cn(
                                'text-label',
                                isMatured ? 'text-warning' : 'text-muted-foreground'
                              )}
                            >
                              {getMaturityMessage(daysUntilMaturity, isMatured)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className='text-muted-foreground'>-</span>
                      )}
                      {investment.is_liquidated && investment.liquidation_date && (
                        <div className='mt-1 text-label text-success tabular-nums'>
                          Liquidada: {format(new Date(investment.liquidation_date), 'dd/MM/yyyy')}
                        </div>
                      )}
                    </td>
                    <td className='px-4 py-3 text-right tabular-nums'>
                      {investment.annual_rate ? (
                        <span className='font-semibold text-foreground'>{investment.annual_rate}%</span>
                      ) : (
                        <span className='text-muted-foreground'>-</span>
                      )}
                    </td>
                    <td className='px-4 py-3 text-right font-medium text-foreground tabular-nums'>
                      {isCurrencyHolding(investment)
                        ? renderInvestedAmount(investment)
                        : formatCurrency(investment.amount)}
                    </td>
                    <td className='px-4 py-3 text-right tabular-nums'>
                      {returnSummary ? (
                        <>
                          <div
                            className={cn(
                              'font-semibold',
                              returnSummary.positive ? 'text-success' : 'text-destructive'
                            )}
                          >
                            {returnSummary.text}
                          </div>
                          <div className='text-label text-muted-foreground'>{returnSummary.label}</div>
                        </>
                      ) : (
                        <span className='text-muted-foreground'>-</span>
                      )}
                    </td>
                    <td className={cn('px-4 py-3 text-right text-title-sm tabular-nums', totalSummary.tone)}>
                      {formatCurrency(totalSummary.value)}
                    </td>
                    <td className='px-2 py-1.5 text-right'>
                      {renderActions(investment)}
                    </td>
                  </tr>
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
              Esta acción no se puede deshacer. La inversión será eliminada permanentemente.
              {investmentToDelete && investments.find(inv => inv.id === investmentToDelete)?.is_liquidated &&
                ' La transacción de ingreso relacionada también será eliminada.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className={buttonVariants({ variant: 'destructive' })}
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
            <DialogTitle>Editar Inversión</DialogTitle>
            <DialogDescription>
              Modifica los detalles de la inversión. La ganancia estimada se recalculará automáticamente.
            </DialogDescription>
          </DialogHeader>
          <div className='space-y-4 py-4'>
            <div className='space-y-2'>
              <Label htmlFor='edit-description'>Descripción</Label>
              <Input
                id='edit-description'
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </div>

            <div className='space-y-2'>
              <Label htmlFor='edit-amount'>Monto</Label>
              <NumericInput
                id='edit-amount'
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
              />
            </div>

            <div className='grid gap-4 sm:grid-cols-2'>
              <div className='space-y-2'>
                <Label htmlFor='edit-rate'>TNA %</Label>
                <NumericInput
                  id='edit-rate'
                  value={editAnnualRate}
                  onChange={(e) => setEditAnnualRate(e.target.value)}
                />
              </div>

              <div className='space-y-2'>
                <Label htmlFor='edit-maturity'>Vencimiento</Label>
                <Input
                  id='edit-maturity'
                  type='date'
                  value={editMaturityDate}
                  onChange={(e) => setEditMaturityDate(e.target.value)}
                />
              </div>
            </div>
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
    </div>
  );
}
