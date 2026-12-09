'use client';

import { useEffect, useMemo, useState } from 'react';
import { addMonths, format, getMonth, getYear, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';
import { useCurrency } from '@/hooks/use-currency';
import { useCurrentRates } from '@/hooks/use-current-rates';
import { useCards } from '@/hooks/use-cards';
import {
  getBalanceEvolution,
  getBudgetDistribution,
  getMonthlyTrends,
  type BalancePoint,
  type BudgetSlice,
  type MonthlyTrendPoint,
} from '@/lib/chart-transforms';
import { computeExpectedMonthSpend, type ExpectedMonthSpend } from '@/lib/expected-spend';
import { buildUpcomingPayments, type UpcomingPayment } from '@/lib/dashboard/upcoming-payments';
import { toCategoryShares, type CategoryShare } from '@/lib/dashboard/category-shares';
import { periodShortLabel } from '@/lib/dashboard/dates';
import type {
  CreditInstallment,
  CreditPurchase,
  ExpensePlan,
  Investment,
  Loan,
  LoanPayment,
  Service,
  Transaction,
} from '@/types/database';

export type FormatAmount = (amount: number, currency?: string) => string;

export const MONTH_NAMES: readonly string[] = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const RECENT_MOVEMENTS: number = 4;
const SHOW_AMOUNTS_KEY: string = 'showAmounts';

export interface DashboardDataInput {
  transactions: Transaction[];
  expensePlans: ExpensePlan[];
  creditPurchases: CreditPurchase[];
  creditInstallments: CreditInstallment[];
  investments: Investment[];
  loans: Loan[];
  loanPayments: LoanPayment[];
  services: Service[];
}

export interface InstallmentMonthTotals {
  currentLabel: string;
  current: number;
  nextLabel: string;
  next: number;
}

export interface CategoryAmount {
  category: string;
  amount: number;
}

function isSpending(transaction: Transaction): boolean {
  return transaction.type === 'expense' || transaction.type === 'credit';
}

function sumAmounts(transactions: readonly Transaction[]): number {
  return transactions.reduce((sum: number, transaction: Transaction) => sum + transaction.amount, 0);
}

function unpaidInstallmentsOfMonth(installments: readonly CreditInstallment[], month: Date): number {
  return installments
    .filter((installment: CreditInstallment) => {
      if (installment.paid) return false;
      const due: Date = parseISO(installment.due_date);
      return getMonth(due) === getMonth(month) && getYear(due) === getYear(month);
    })
    .reduce((sum: number, installment: CreditInstallment) => sum + installment.amount, 0);
}

function readShowAmounts(): boolean {
  if (typeof window === 'undefined') return true;
  const saved: string | null = localStorage.getItem(SHOW_AMOUNTS_KEY);
  return saved !== null ? JSON.parse(saved) : true;
}

/** Every figure of the Inicio screen, plus the period filter and the persisted hide-amounts toggle. */
export function useDashboardData(input: DashboardDataInput) {
  const { transactions, expensePlans, creditPurchases, creditInstallments, investments, loans, loanPayments, services } = input;
  const today: Date = new Date();

  // Period filter (month and year of the summary tiles and the category charts).
  const [selectedMonth, setSelectedMonth] = useState<number>(getMonth(today));
  const [selectedYear, setSelectedYear] = useState<number>(getYear(today));
  const years: number[] = Array.from({ length: 10 }, (_, index: number) => getYear(today) - 5 + index);

  // Hide-amounts toggle, persisted between visits.
  const [showAmounts, setShowAmounts] = useState<boolean>(readShowAmounts);
  useEffect(() => {
    localStorage.setItem(SHOW_AMOUNTS_KEY, JSON.stringify(showAmounts));
  }, [showAmounts]);
  const toggleAmounts = (): void => setShowAmounts((previous: boolean) => !previous);

  const { baseCurrency, format: formatCurrency } = useCurrency();
  const formatAmount: FormatAmount = (amount: number, currency: string = baseCurrency): string =>
    showAmounts ? formatCurrency(amount, currency) : `${currency} ****`;
  const formatCompactAmount = (amount: number): string =>
    showAmounts ? formatCurrency(amount, baseCurrency, { compact: true }) : `${baseCurrency} ****`;

  // Savings plans live in their own currency: reserve them in the base currency at today's rate.
  const planRates: Record<string, number> = useCurrentRates(expensePlans.map((plan: ExpensePlan) => plan.currency));
  const { cards } = useCards();

  const monthTransactions: Transaction[] = useMemo(
    () =>
      transactions.filter((transaction: Transaction) => {
        const date: Date = parseISO(transaction.date);
        return getMonth(date) === selectedMonth && getYear(date) === selectedYear;
      }),
    [transactions, selectedMonth, selectedYear],
  );
  const monthSpending: Transaction[] = useMemo(() => monthTransactions.filter(isSpending), [monthTransactions]);

  const monthIncome: number = sumAmounts(monthTransactions.filter((transaction: Transaction) => transaction.type === 'income'));
  const monthExpenses: number = sumAmounts(monthSpending);

  // Balances (all time).
  const balance: number =
    sumAmounts(transactions.filter((transaction: Transaction) => transaction.type === 'income')) -
    sumAmounts(transactions.filter(isSpending));
  const investedTotal: number = investments
    .filter((investment: Investment) => !investment.is_liquidated)
    .reduce((sum: number, investment: Investment) => sum + investment.amount, 0);
  const plannedSavingsTotal: number = expensePlans.reduce(
    (sum: number, plan: ExpensePlan) => sum + plan.current_amount * (planRates[plan.currency] ?? 0),
    0,
  );
  const lentTotal: number = loans
    .filter((loan: Loan) => loan.loan_type === 'given' && loan.status === 'active')
    .reduce((sum: number, loan: Loan) => sum + loan.total_amount, 0);
  // Liquid balance = total balance - active investments - money reserved in savings plans.
  const liquidBalance: number = balance - investedTotal - plannedSavingsTotal;

  // Expected spend of the real current month (not affected by the period filter).
  const expectedSpend: ExpectedMonthSpend = useMemo(
    () => computeExpectedMonthSpend({ creditInstallments, services, transactions, loans, loanPayments }, new Date()),
    [creditInstallments, services, transactions, loans, loanPayments],
  );

  const upcomingPayments: UpcomingPayment[] = useMemo(
    () =>
      buildUpcomingPayments(
        { creditInstallments, creditPurchases, cards, services, transactions, loans, loanPayments },
        new Date(),
      ),
    [creditInstallments, creditPurchases, cards, services, transactions, loans, loanPayments],
  );

  // Unpaid installments of the real current and next month (not affected by the period filter).
  const nextMonth: Date = addMonths(today, 1);
  const installmentTotals: InstallmentMonthTotals = {
    currentLabel: format(today, 'MMMM', { locale: es }),
    current: unpaidInstallmentsOfMonth(creditInstallments, today),
    nextLabel: format(nextMonth, 'MMMM', { locale: es }),
    next: unpaidInstallmentsOfMonth(creditInstallments, nextMonth),
  };

  const budgetDistribution: BudgetSlice[] = useMemo(() => getBudgetDistribution(monthSpending), [monthSpending]);
  const categoryShares: CategoryShare[] = useMemo(() => toCategoryShares(budgetDistribution), [budgetDistribution]);
  const categoryAmounts: CategoryAmount[] = budgetDistribution.map((slice: BudgetSlice) => ({
    category: slice.name,
    amount: slice.value,
  }));
  const monthlyTrends: MonthlyTrendPoint[] = useMemo(() => getMonthlyTrends(transactions, 6), [transactions]);
  const balanceEvolution: BalancePoint[] = useMemo(
    () => getBalanceEvolution(transactions, 60, investments),
    [transactions, investments],
  );

  return {
    today,
    baseCurrency,
    period: {
      month: selectedMonth,
      year: selectedYear,
      years,
      setMonth: setSelectedMonth,
      setYear: setSelectedYear,
      monthName: MONTH_NAMES[selectedMonth],
      shortLabel: periodShortLabel(selectedMonth, selectedYear, today),
    },
    amounts: {
      show: showAmounts,
      toggle: toggleAmounts,
      format: formatAmount,
      formatCompact: formatCompactAmount,
    },
    balance,
    liquidBalance,
    investedTotal,
    lentTotal,
    plannedSavingsTotal,
    monthIncome,
    monthExpenses,
    expectedSpend,
    expectedSpendMonthName: MONTH_NAMES[getMonth(today)],
    upcomingPayments,
    installmentTotals,
    recentTransactions: transactions.slice(0, RECENT_MOVEMENTS),
    categoryShares,
    categoryTotal: monthExpenses,
    categoryAmounts,
    budgetDistribution,
    monthlyTrends,
    balanceEvolution,
    activeInvestments: investments.filter((investment: Investment) => !investment.is_liquidated),
    activeLoans: loans.filter((loan: Loan) => loan.status === 'active'),
  };
}

export type DashboardData = ReturnType<typeof useDashboardData>;
