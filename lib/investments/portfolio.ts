import { differenceInDays } from 'date-fns';
import type { Investment } from '@/types/database';

export const INVESTMENT_TYPE_LABELS: Record<Investment['investment_type'], string> = {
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

/** Allocation donut slices: the chart has five color tokens, so smaller types collapse into "Otros". */
export const ALLOCATION_SLICES = 5;

export interface AllocationSlice {
  label: string;
  /** Share of the active capital, 0-100. */
  percent: number;
  /** Sum of the previous slices' percents, used as the donut dash offset. */
  offset: number;
}

export interface PortfolioSummary {
  activeCount: number;
  totalInvested: number;
  totalEstimatedReturns: number;
  allocation: AllocationSlice[];
}

const typeLabel = (type: string): string =>
  INVESTMENT_TYPE_LABELS[type as Investment['investment_type']] ?? type;

/** Totals and allocation of the active (not liquidated) investments. */
export function summarizePortfolio(investments: Investment[]): PortfolioSummary {
  const active = investments.filter((inv) => !inv.is_liquidated);
  const totalInvested = active.reduce((sum, inv) => sum + inv.amount, 0);
  const totalEstimatedReturns = active.reduce((sum, inv) => sum + inv.estimated_return, 0);

  const byType = Object.entries(
    active.reduce<Record<string, number>>((acc, inv) => {
      acc[inv.investment_type] = (acc[inv.investment_type] ?? 0) + inv.amount;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]);

  const grouped =
    byType.length > ALLOCATION_SLICES
      ? [
          ...byType.slice(0, ALLOCATION_SLICES - 1).map(([type, value]) => ({ label: typeLabel(type), value })),
          {
            label: 'Otros',
            value: byType.slice(ALLOCATION_SLICES - 1).reduce((sum, [, value]) => sum + value, 0),
          },
        ]
      : byType.map(([type, value]) => ({ label: typeLabel(type), value }));

  const allocation = grouped.reduce<AllocationSlice[]>((slices, item) => {
    const percent = totalInvested > 0 ? (item.value / totalInvested) * 100 : 0;
    const previous = slices[slices.length - 1];
    const offset = previous ? previous.offset + previous.percent : 0;
    return [...slices, { label: item.label, percent, offset }];
  }, []);

  return { activeCount: active.length, totalInvested, totalEstimatedReturns, allocation };
}

/** Active holdings first, then the most recent start date first. */
export function sortHoldings(investments: Investment[]): Investment[] {
  return [...investments].sort((a, b) => {
    if (a.is_liquidated && !b.is_liquidated) return 1;
    if (!a.is_liquidated && b.is_liquidated) return -1;
    return new Date(b.start_date).getTime() - new Date(a.start_date).getTime();
  });
}

/** Value shown on a holding row: the expected or liquidated total, as the former card's bottom line. */
export function getHoldingValue(investment: Investment): number {
  if (investment.investment_type === 'compra_divisas') {
    return investment.is_liquidated ? investment.amount + (investment.actual_return || 0) : investment.amount;
  }
  return (
    investment.amount + (investment.is_liquidated ? investment.actual_return || 0 : investment.estimated_return)
  );
}

export type HoldingStatus = 'active' | 'matured' | 'liquidated';

/** `today` is the local calendar day as `yyyy-MM-dd`; a holding matures once its maturity day has passed. */
export function getHoldingStatus(investment: Investment, today: string): HoldingStatus {
  if (investment.is_liquidated) return 'liquidated';
  if (investment.maturity_date && investment.maturity_date.slice(0, 10) < today) return 'matured';
  return 'active';
}

export interface HoldingSubtitle {
  text: string;
  tone: 'default' | 'warning' | 'muted';
}

interface SubtitleOptions {
  /** Local calendar day as `yyyy-MM-dd`. */
  today: string;
  /** Formats a stored date (`yyyy-MM-dd`) for the row, e.g. "20 dic". */
  formatDate: (isoDate: string) => string;
}

const formatRate = (rate: number) =>
  rate.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

const formatUnits = (units: number) => units.toLocaleString('es-AR', { minimumFractionDigits: 2 });

/** Secondary line of a holding row: "TNA 37,0% · Vence 20 dic", like the Stitch holdings list. */
export function getHoldingSubtitle(investment: Investment, { today, formatDate }: SubtitleOptions): HoldingSubtitle {
  const status = getHoldingStatus(investment, today);
  const type = typeLabel(investment.investment_type);

  if (status === 'liquidated') {
    const parts = [type];
    if (investment.liquidation_date) parts.push(`Liquidada ${formatDate(investment.liquidation_date)}`);
    return { text: parts.join(' · '), tone: 'muted' };
  }

  const parts: string[] = [];
  if (investment.annual_rate) parts.push(`TNA ${formatRate(investment.annual_rate)}%`);
  if (investment.investment_type === 'compra_divisas' && investment.currency && investment.exchange_rate) {
    parts.push(`${formatUnits(investment.amount / investment.exchange_rate)} ${investment.currency}`);
  }
  if (investment.maturity_date) {
    const maturityDay = investment.maturity_date.slice(0, 10);
    if (status === 'matured') parts.push(`Venció ${formatDate(maturityDay)}`);
    else if (maturityDay === today) parts.push('Vence hoy');
    else parts.push(`Vence ${formatDate(maturityDay)}`);
  }

  return {
    text: parts.length > 0 ? parts.join(' · ') : type,
    tone: status === 'matured' ? 'warning' : 'default',
  };
}

export interface InvestmentEditFields {
  description: string;
  amount: string;
  annualRate: string;
  maturityDate: string;
}

/** Changes saved by the edit dialog; the estimated return is recomputed when rate and term allow it. */
export function buildInvestmentUpdate(investment: Investment, fields: InvestmentEditFields): Partial<Investment> {
  const updates: Partial<Investment> = {
    description: fields.description,
    amount: Number.parseFloat(fields.amount),
    annual_rate: fields.annualRate ? Number.parseFloat(fields.annualRate) : null,
    maturity_date: fields.maturityDate || null,
  };

  if (fields.annualRate && fields.maturityDate && investment.start_date) {
    const principal = Number.parseFloat(fields.amount);
    const rate = Number.parseFloat(fields.annualRate) / 100;
    const days = differenceInDays(new Date(fields.maturityDate), new Date(investment.start_date));
    if (days > 0) {
      updates.estimated_return = principal * rate * (days / 365);
    }
  }

  return updates;
}
