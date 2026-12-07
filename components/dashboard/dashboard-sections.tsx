'use client';

import { format, parseISO } from 'date-fns';
import { Landmark, PiggyBank, TrendingUp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { EmptyState } from '@/components/dashboard/empty-state';
import type { FormatAmount } from '@/hooks/use-dashboard-data';
import type { ExpensePlan, Investment, Loan } from '@/types/database';

const INVESTMENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  plazo_fijo: 'Plazo Fijo',
  fci: 'FCI',
  bonos: 'Bonos',
  acciones: 'Acciones',
  crypto: 'Crypto',
  letras: 'Letras',
  cedears: 'CEDEARs',
  cauciones: 'Cauciones',
  fondos_comunes_inversion: 'FCI',
  compra_divisas: 'Divisas',
};

/** "Metas de Ahorros": progress of every savings plan. */
export function SavingsGoalsCard({ plans, formatAmount }: { plans: ExpensePlan[]; formatAmount: FormatAmount }) {
  return (
    <Card className='min-w-0 overflow-hidden'>
      <CardHeader>
        <CardTitle>Metas de Ahorros</CardTitle>
        <CardDescription>Progreso de ahorro hacia tus metas</CardDescription>
      </CardHeader>
      <CardContent className='space-y-4'>
        {plans.length > 0 ? (
          plans.map((plan: ExpensePlan) => {
            const progress: number = plan.target_amount > 0 ? (plan.current_amount / plan.target_amount) * 100 : 0;
            return (
              <div key={plan.id} className='space-y-2'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <span className='min-w-0 truncate text-title-sm text-foreground'>{plan.name}</span>
                  <Badge variant='outline' className='shrink-0 tabular-nums text-xs'>
                    {formatAmount(plan.current_amount, plan.currency)} / {formatAmount(plan.target_amount, plan.currency)}
                  </Badge>
                </div>
                <Progress value={progress} className='h-2' />
                <div className='text-label text-muted-foreground tabular-nums'>{progress.toFixed(1)}% completado</div>
              </div>
            );
          })
        ) : (
          <EmptyState icon={PiggyBank}>No hay planes de gastos</EmptyState>
        )}
      </CardContent>
    </Card>
  );
}

/** "Inversiones Activas": every investment not liquidated yet. */
export function ActiveInvestmentsCard({
  investments,
  formatAmount,
}: {
  investments: Investment[];
  formatAmount: FormatAmount;
}) {
  const total: number = investments.reduce((sum: number, investment: Investment) => sum + investment.amount, 0);
  return (
    <Card className='min-w-0 overflow-hidden'>
      <CardHeader className='pb-3'>
        <CardTitle className='flex items-center justify-between gap-3'>
          <span className='min-w-0 truncate'>Inversiones Activas</span>
          <span className='shrink-0 text-sm font-normal text-muted-foreground tabular-nums'>{formatAmount(total)}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className='divide-y'>
        {investments.map((investment: Investment) => (
          <div key={investment.id} className='flex min-h-14 items-center justify-between gap-3 py-3'>
            <div className='flex min-w-0 items-center gap-3'>
              <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
                <TrendingUp className='h-5 w-5' aria-hidden='true' />
              </span>
              <div className='min-w-0'>
                <div className='truncate text-title-sm text-foreground'>{investment.description}</div>
                <div className='text-label text-muted-foreground'>
                  {INVESTMENT_TYPE_LABELS[investment.investment_type] ?? investment.investment_type}
                </div>
              </div>
            </div>
            <div className='shrink-0 text-right'>
              <div className='text-title-sm tabular-nums text-foreground'>{formatAmount(investment.amount)}</div>
              {investment.annual_rate !== null && (
                <div className='text-label text-muted-foreground'>{investment.annual_rate}% TNA</div>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function loanBadgeVariant(loanType: Loan['loan_type']): 'secondary' | 'default' | 'warning' {
  if (loanType === 'payment_plan') return 'secondary';
  return loanType === 'given' ? 'default' : 'warning';
}

function loanTypeLabel(loanType: Loan['loan_type']): string {
  if (loanType === 'payment_plan') return 'Plan de Pago';
  return loanType === 'given' ? 'Prestado' : 'Recibido';
}

/** "Préstamos Activos": every loan still active, given or received. */
export function ActiveLoansCard({ loans, formatAmount }: { loans: Loan[]; formatAmount: FormatAmount }) {
  return (
    <Card className='min-w-0 overflow-hidden'>
      <CardHeader className='pb-3'>
        <CardTitle>Préstamos Activos</CardTitle>
      </CardHeader>
      <CardContent className='divide-y'>
        {loans.map((loan: Loan) => (
          <div key={loan.id} className='flex min-h-14 items-center justify-between gap-3 py-3'>
            <div className='flex min-w-0 items-center gap-3'>
              <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground'>
                <Landmark className='h-5 w-5' aria-hidden='true' />
              </span>
              <div className='min-w-0'>
                <div className='truncate text-title-sm text-foreground'>{loan.counterparty_name}</div>
                <Badge variant={loanBadgeVariant(loan.loan_type)} className='mt-0.5 text-xs'>
                  {loanTypeLabel(loan.loan_type)}
                </Badge>
              </div>
            </div>
            <div className='shrink-0 text-right'>
              <div className='text-title-sm tabular-nums text-foreground'>{formatAmount(loan.total_amount)}</div>
              {loan.due_date && (
                <div className='text-label text-muted-foreground tabular-nums'>
                  {format(parseISO(loan.due_date), 'dd/MM/yyyy')}
                </div>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
