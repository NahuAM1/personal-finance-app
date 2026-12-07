'use client';

import { differenceInCalendarDays, format, parseISO, startOfToday } from 'date-fns';
import { Calendar, CheckCircle2, Clock, DollarSign, Percent, TrendingUp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { useCurrency } from '@/hooks/use-currency';
import { INVESTMENT_TYPE_LABELS } from '@/lib/investments/portfolio';
import { cn } from '@/lib/utils';
import type { Investment } from '@/types/database';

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

/**
 * Maturity figures of one investment. Dates are read as local calendar days (parseISO), like the
 * holdings row, so a holding due today is not shown as past due and both show the same day.
 */
function getMaturityInfo(investment: Investment) {
  const today = startOfToday();
  const daysElapsed = differenceInCalendarDays(today, parseISO(investment.start_date));
  const daysUntilMaturity = investment.maturity_date
    ? differenceInCalendarDays(parseISO(investment.maturity_date), today)
    : null;
  const isMatured = daysUntilMaturity !== null && daysUntilMaturity < 0;
  const totalDays = investment.maturity_date
    ? differenceInCalendarDays(parseISO(investment.maturity_date), parseISO(investment.start_date))
    : null;
  const progressPercentage = totalDays && totalDays > 0 ? Math.min((daysElapsed / totalDays) * 100, 100) : 0;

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
      <img src={cryptoIcons[investment.currency]} alt={investment.currency} className='h-10 w-10 shrink-0 rounded-full' />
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

const isCurrencyHolding = (investment: Investment) =>
  Boolean(investment.investment_type === 'compra_divisas' && investment.currency && investment.exchange_rate);

/** Full detail of one holding (the former investment card), shown when a holding row is tapped. */
export function HoldingDetail({ investment }: { investment: Investment }) {
  const { baseCurrency, format: formatCurrency } = useCurrency();
  const { daysElapsed, isMatured, daysUntilMaturity, totalDays, progressPercentage } = getMaturityInfo(investment);

  const returnSummary = (() => {
    if (isCurrencyHolding(investment)) {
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
  })();

  const totalSummary = (() => {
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
      value:
        investment.amount + (investment.is_liquidated ? investment.actual_return || 0 : investment.estimated_return),
      tone: 'text-foreground',
    };
  })();

  return (
    <div className='space-y-3'>
      <div className='flex items-start gap-3'>
        <HoldingIcon investment={investment} />
        <div className='min-w-0 flex-1'>
          <div className='break-words text-title-sm text-foreground'>{investment.description}</div>
          <div className='mt-1 flex flex-wrap items-center gap-2'>
            <span className='text-label text-muted-foreground'>
              {INVESTMENT_TYPE_LABELS[investment.investment_type]}
            </span>
            <StatusBadge investment={investment} isMatured={isMatured} />
          </div>
        </div>
      </div>

      {investment.maturity_date && !investment.is_liquidated && (
        <div className='space-y-2'>
          <div className='flex items-center justify-between text-label'>
            <span className='text-muted-foreground'>Progreso</span>
            <span className='text-foreground tabular-nums'>
              {daysElapsed} / {totalDays} días
            </span>
          </div>
          <Progress value={progressPercentage} className='h-2' />
        </div>
      )}

      <div className='grid grid-cols-2 gap-2'>
        {isCurrencyHolding(investment) ? (
          <>
            <div className='min-w-0 rounded-md bg-muted p-3'>
              <div className='mb-1 text-label text-muted-foreground'>Invertido ({baseCurrency})</div>
              <div className='text-title-sm text-foreground tabular-nums'>{formatCurrency(investment.amount)}</div>
            </div>
            <div className='min-w-0 rounded-md bg-muted p-3'>
              <div className='mb-1 text-label text-muted-foreground'>Unidades {investment.currency}</div>
              <div className='text-title-sm text-foreground tabular-nums'>
                {(investment.amount / investment.exchange_rate).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </div>
            </div>
          </>
        ) : (
          <div className='min-w-0 rounded-md bg-muted p-3'>
            <div className='mb-1 text-label text-muted-foreground'>Capital</div>
            <div className='text-title-sm text-foreground tabular-nums'>{formatCurrency(investment.amount)}</div>
          </div>
        )}
        {returnSummary && (
          <div className='min-w-0 rounded-md bg-muted p-3'>
            <div className='mb-1 text-label text-muted-foreground'>{returnSummary.label}</div>
            <div
              className={cn('text-title-sm tabular-nums', returnSummary.positive ? 'text-success' : 'text-destructive')}
            >
              {returnSummary.text}
            </div>
          </div>
        )}
      </div>

      <dl className='space-y-2 text-sm'>
        {isCurrencyHolding(investment) && (
          <div className='flex items-center justify-between gap-3'>
            <dt className='flex items-center gap-1 text-muted-foreground'>
              <DollarSign className='h-3 w-3' />
              TC Compra:
            </dt>
            <dd className='font-medium text-foreground tabular-nums'>{formatCurrency(investment.exchange_rate)}</dd>
          </div>
        )}

        <div className='flex items-center justify-between gap-3'>
          <dt className='flex items-center gap-1 text-muted-foreground'>
            <Calendar className='h-3 w-3' />
            Inicio:
          </dt>
          <dd className='font-medium text-foreground tabular-nums'>
            {format(parseISO(investment.start_date), 'dd/MM/yyyy')}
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
              {format(parseISO(investment.maturity_date), 'dd/MM/yyyy')}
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
              {format(parseISO(investment.liquidation_date), 'dd/MM/yyyy')}
            </dd>
          </div>
        )}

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

      <div className='flex items-center justify-between gap-3 border-t pt-3'>
        <span className='text-sm font-semibold text-muted-foreground'>{totalSummary.label}</span>
        <span className={cn('text-headline-sm tabular-nums', totalSummary.tone)}>
          {formatCurrency(totalSummary.value)}
        </span>
      </div>
    </div>
  );
}
