'use client';

import { useChartPreferences } from '@/contexts/chart-preferences-context';
import { MONTH_NAMES, useDashboardData, type DashboardDataInput } from '@/hooks/use-dashboard-data';
import type { AppTab } from '@/components/app-shell/nav-items';
import type { UpcomingPayment } from '@/lib/dashboard/upcoming-payments';
import { BalanceHeroCard } from '@/components/dashboard/balance-hero-card';
import { QuickActionsRow, type QuickAction } from '@/components/dashboard/quick-actions-row';
import { MonthSummaryTiles } from '@/components/dashboard/month-summary-tiles';
import { PeriodPicker } from '@/components/dashboard/period-picker';
import { ExpectedSpendCard } from '@/components/dashboard/expected-spend-card';
import { UpcomingPaymentsRail } from '@/components/dashboard/upcoming-payments-rail';
import { RecentMovementsList } from '@/components/dashboard/recent-movements-list';
import { CategoryDonutCard } from '@/components/dashboard/category-donut-card';
import { BalanceEvolutionChart, MoreCharts } from '@/components/dashboard/dashboard-charts';
import { ActiveInvestmentsCard, ActiveLoansCard, SavingsGoalsCard } from '@/components/dashboard/dashboard-sections';

export type { QuickAction } from '@/components/dashboard/quick-actions-row';

interface DashboardProps extends DashboardDataInput {
  /** Opens the matching entry flow: new expense, new income, pay an installment or scan a receipt. */
  onQuickAction: (action: QuickAction) => void;
  /** Hides "Escanear ticket" when the user cannot use the receipt scanner. */
  canScanReceipt: boolean;
  onNavigate: (tab: AppTab) => void;
}

/** Inicio screen, rebuilt with the Stitch composition; the remaining charts and sections follow below. */
export function Dashboard({ onQuickAction, canScanReceipt, onNavigate, ...input }: DashboardProps) {
  const data = useDashboardData(input);
  const { preferences } = useChartPreferences();
  const { format: formatAmount, show: showAmounts } = data.amounts;

  const openPayment = (payment: UpcomingPayment): void => {
    onNavigate(payment.kind === 'service' ? 'servicios' : 'installments');
  };

  const showDonut: boolean = preferences.distribucionPresupuesto;
  const showInvestments: boolean = preferences.inversionesActivas && data.activeInvestments.length > 0;
  const showLoans: boolean = preferences.prestamosActivos && data.activeLoans.length > 0;
  const showSections: boolean = preferences.metasAhorros || showInvestments || showLoans;

  return (
    <div className='flex w-full min-w-0 flex-col gap-4 lg:gap-6'>
      {/* Balance, quick actions and month summary next to the expected spend on desktop */}
      <div className='grid min-w-0 gap-4 lg:grid-cols-2 lg:items-start lg:gap-6'>
        <div className='flex min-w-0 flex-col gap-4'>
          <BalanceHeroCard
            baseCurrency={data.baseCurrency}
            balance={data.balance}
            liquidBalance={data.liquidBalance}
            investedTotal={data.investedTotal}
            lentTotal={data.lentTotal}
            plannedSavingsTotal={data.plannedSavingsTotal}
            showAmounts={showAmounts}
            onToggleAmounts={data.amounts.toggle}
            formatAmount={formatAmount}
          />
          <QuickActionsRow canScanReceipt={canScanReceipt} onAction={onQuickAction} />
          <MonthSummaryTiles
            monthName={data.period.monthName}
            shortLabel={data.period.shortLabel}
            income={data.monthIncome}
            expenses={data.monthExpenses}
            formatAmount={formatAmount}
            periodControl={
              <PeriodPicker
                month={data.period.month}
                year={data.period.year}
                months={MONTH_NAMES}
                years={data.period.years}
                onMonthChange={data.period.setMonth}
                onYearChange={data.period.setYear}
              />
            }
          />
        </div>
        <ExpectedSpendCard
          monthName={data.expectedSpendMonthName}
          spend={data.expectedSpend}
          formatAmount={formatAmount}
        />
      </div>

      {preferences.proximosPagos && (
        <UpcomingPaymentsRail
          payments={data.upcomingPayments}
          installmentTotals={data.installmentTotals}
          today={data.today}
          showAmounts={showAmounts}
          formatAmount={formatAmount}
          onOpen={openPayment}
        />
      )}

      {/* Mobile keeps the Stitch order (recent movements, donut); desktop lifts the balance chart above them */}
      <div className='flex min-w-0 flex-col gap-4 lg:gap-6'>
        <div className={`order-1 grid min-w-0 gap-4 lg:order-2 lg:gap-6 ${showDonut ? 'lg:grid-cols-2 lg:items-start' : ''}`}>
          <RecentMovementsList
            transactions={data.recentTransactions}
            today={data.today}
            showAmounts={showAmounts}
            formatAmount={formatAmount}
            onSeeAll={() => onNavigate('history')}
          />
          {showDonut && (
            <CategoryDonutCard
              shares={data.categoryShares}
              periodLabel={data.period.monthName}
              totalLabel={data.amounts.formatCompact(data.categoryTotal)}
            />
          )}
        </div>
        {preferences.evolucionBalance && (
          <div className='order-2 min-w-0 lg:order-1'>
            <BalanceEvolutionChart points={data.balanceEvolution} />
          </div>
        )}
      </div>

      <MoreCharts
        preferences={preferences}
        periodLabel={`${data.period.monthName} ${data.period.year}`}
        categoryAmounts={data.categoryAmounts}
        distribution={data.budgetDistribution}
        monthlyTrends={data.monthlyTrends}
      />

      {showSections && (
        <div className='grid min-w-0 gap-4 lg:grid-cols-2 lg:items-start lg:gap-6'>
          {preferences.metasAhorros && <SavingsGoalsCard plans={input.expensePlans} formatAmount={formatAmount} />}
          {showInvestments && <ActiveInvestmentsCard investments={data.activeInvestments} formatAmount={formatAmount} />}
          {showLoans && <ActiveLoansCard loans={data.activeLoans} formatAmount={formatAmount} />}
        </div>
      )}
    </div>
  );
}
