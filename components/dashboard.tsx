'use client';

import { useState, useEffect, useMemo, type ReactNode } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { useChartPreferences } from '@/contexts/chart-preferences-context';
import { useCurrency } from '@/hooks/use-currency';
import { useCurrentRates } from '@/hooks/use-current-rates';
import { OriginalAmount } from '@/components/currency/original-amount';
import { getMonthlyTrends, getBudgetDistribution, getBalanceEvolution } from '@/lib/chart-transforms';
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  CreditCard,
  ArrowUpRight,
  ArrowDownLeft,
  Banknote,
  Calendar,
  Eye,
  EyeOff,
  Landmark,
  PiggyBank,
  Receipt,
  type LucideIcon,
} from 'lucide-react';
import { getMonth, getYear, format, parseISO, addMonths } from 'date-fns';
import { es } from 'date-fns/locale';
import { computeExpectedMonthSpend, type SpendBucket } from '@/lib/expected-spend';
import type { Transaction, ExpensePlan, CreditPurchase, CreditInstallment, Investment, Loan, LoanPayment, Service } from '@/types/database';

interface ChartTooltipEntry {
  name: string;
  value: number;
  color: string;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: ChartTooltipEntry[];
  label?: string;
}

const compactAmount = new Intl.NumberFormat('es-AR', { notation: 'compact', maximumFractionDigits: 1 });

/** Short axis labels such as "105,5 M" so 9-digit balances fit the chart gutter. */
function formatAxisAmount(value: number): string {
  return compactAmount.format(value);
}

function ChartTooltip({ active, payload, label }: ChartTooltipProps) {
  const { format: formatCurrency } = useCurrency();
  if (!active || !payload?.length) return null;
  return (
    <div className='rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-sm'>
      {label && (
        <p className='mb-1.5 text-label text-muted-foreground'>{label}</p>
      )}
      {payload.map((entry) => (
        <p key={entry.name} className='font-semibold leading-6 tabular-nums'>
          <span className='font-normal text-muted-foreground'>{entry.name}: </span>
          <span style={{ color: entry.color }}>{formatCurrency(entry.value)}</span>
        </p>
      ))}
    </div>
  );
}

interface StatTileProps {
  label: string;
  amount: string;
  icon: LucideIcon;
  /** Background and text color of the icon circle. */
  iconClassName?: string;
  /** Type scale of the amount. */
  amountClassName?: string;
  children?: ReactNode;
}

/**
 * Flat KPI tile: label, amount, optional captions and a tinted icon circle.
 * Class strings are composed without `cn` on purpose: tailwind-merge treats the custom
 * type-scale classes (text-label, text-headline...) as colors and would drop them.
 */
function StatTile({
  label,
  amount,
  icon: Icon,
  iconClassName = 'bg-brand-soft text-primary',
  amountClassName = 'text-title sm:text-headline-sm lg:text-headline',
  children,
}: StatTileProps) {
  return (
    <Card className='min-w-0'>
      <CardContent className='flex h-full flex-col gap-1 p-4 sm:p-5'>
        <div className='flex items-start justify-between gap-2'>
          <p className='min-w-0 break-words pt-1 text-label text-muted-foreground'>{label}</p>
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full sm:h-10 sm:w-10 ${iconClassName}`}>
            <Icon className='h-5 w-5' aria-hidden='true' />
          </span>
        </div>
        <p className={`break-words tabular-nums text-foreground ${amountClassName}`}>{amount}</p>
        {children}
      </CardContent>
    </Card>
  );
}

/** Centered empty state for the dashboard lists. */
function EmptyState({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className='flex flex-col items-center gap-2 py-6 text-center'>
      <span className='flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground'>
        <Icon className='h-5 w-5' aria-hidden='true' />
      </span>
      <p className='text-sm text-muted-foreground'>{children}</p>
    </div>
  );
}

interface DashboardProps {
  transactions: Transaction[];
  expensePlans: ExpensePlan[];
  creditPurchases: CreditPurchase[];
  creditInstallments: CreditInstallment[];
  investments: Investment[];
  loans: Loan[];
  loanPayments: LoanPayment[];
  services: Service[];
}

export function Dashboard({
  transactions,
  expensePlans,
  creditPurchases,
  creditInstallments,
  investments,
  loans,
  loanPayments,
  services,
}: DashboardProps) {
  const currentDate = new Date();
  const [selectedMonth, setSelectedMonth] = useState(getMonth(currentDate));
  const [selectedYear, setSelectedYear] = useState(getYear(currentDate));
  const [showAmounts, setShowAmounts] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('showAmounts');
      return saved !== null ? JSON.parse(saved) : true;
    }
    return true;
  });

  useEffect(() => {
    localStorage.setItem('showAmounts', JSON.stringify(showAmounts));
  }, [showAmounts]);

  const toggleAmounts = () => {
    setShowAmounts((prev: boolean) => !prev);
  };

  const { preferences } = useChartPreferences();

  const prefersReducedMotion =
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;

  // Chart colors are theme tokens, so they follow light and dark mode through CSS variables.
  const gridColor = 'hsl(var(--border))';
  const axisColor = 'hsl(var(--muted-foreground))';

  const CHART_COLORS = [
    'hsl(var(--chart-1))',
    'hsl(var(--chart-2))',
    'hsl(var(--chart-3))',
    'hsl(var(--chart-4))',
    'hsl(var(--chart-5))',
    'hsl(var(--chart-6))',
    'hsl(var(--chart-7))',
    'hsl(var(--chart-8))',
    'hsl(var(--chart-9))',
    'hsl(var(--chart-10))',
  ];

  const { baseCurrency, format: formatCurrency } = useCurrency();
  const formatAmount = (amount: number, currency: string = baseCurrency) => {
    return showAmounts ? formatCurrency(amount, currency) : `${currency} ****`;
  };
  // Savings plans live in their own currency: reserve them in the base currency at today's rate.
  const planRates = useCurrentRates(expensePlans.map((p) => p.currency));

  const months = [
    { value: 0, label: 'Enero' },
    { value: 1, label: 'Febrero' },
    { value: 2, label: 'Marzo' },
    { value: 3, label: 'Abril' },
    { value: 4, label: 'Mayo' },
    { value: 5, label: 'Junio' },
    { value: 6, label: 'Julio' },
    { value: 7, label: 'Agosto' },
    { value: 8, label: 'Septiembre' },
    { value: 9, label: 'Octubre' },
    { value: 10, label: 'Noviembre' },
    { value: 11, label: 'Diciembre' },
  ];

  const years = Array.from({ length: 10 }, (_, i) => getYear(currentDate) - 5 + i);

  const currentMonthTransactions = transactions.filter((t) => {
    const transactionDate = parseISO(t.date);
    return (
      getMonth(transactionDate) === selectedMonth &&
      getYear(transactionDate) === selectedYear
    );
  });

  const monthlyTrends = useMemo(() => getMonthlyTrends(transactions, 6), [transactions]);
  const budgetDistribution = useMemo(
    () => getBudgetDistribution(currentMonthTransactions.filter((t) => t.type === 'expense' || t.type === 'credit')),
    [currentMonthTransactions]
  );
  const balanceEvolution = useMemo(() => getBalanceEvolution(transactions, 60, investments), [transactions, investments]);

  const totalIncome = currentMonthTransactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);

  const totalExpenses = currentMonthTransactions
    .filter((t) => t.type === 'expense' || t.type === 'credit') 
    .reduce((sum, t) => sum + t.amount, 0);

  const cumulativeIncome = transactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);

  const cumulativeExpenses = transactions
    .filter((t) => t.type === 'expense' || t.type === 'credit') 
    .reduce((sum, t) => sum + t.amount, 0);

  const balance = cumulativeIncome - cumulativeExpenses;

  // Calculate active investments (money that's locked up)
  const activeInvestmentsTotal = investments
    .filter((inv) => !inv.is_liquidated)
    .reduce((sum, inv) => sum + inv.amount, 0);

  // Calculate money reserved in expense plans
  const totalPlannedSavings = expensePlans.reduce(
    (sum, plan) => sum + plan.current_amount * (planRates[plan.currency] ?? 0),
    0
  );

  // Calculate active loans given (money lent to others, not yet fully repaid)
  const activeLoansGivenTotal = loans
    .filter((loan) => loan.loan_type === 'given' && loan.status === 'active')
    .reduce((sum, loan) => sum + loan.total_amount, 0);

  // Liquid balance = Total balance - Active investments - Reserved in plans
  const liquidBalance = balance - activeInvestmentsTotal - totalPlannedSavings;

  const expensesByCategory = currentMonthTransactions
    .filter((t) => t.type === 'expense' || t.type === 'credit') 
    .reduce((acc, t) => {
      acc[t.category] = (acc[t.category] || 0) + t.amount;
      return acc;
    }, {} as Record<string, number>);

  const categoryData = Object.entries(expensesByCategory).map(
    ([category, amount]) => ({
      category,
      amount,
    })
  );

  const pieData = Object.entries(expensesByCategory).map(
    ([category, amount]) => ({
      name: category,
      value: amount,
    })
  );

  // Get next 5 unpaid installments ordered by due date
  const upcomingInstallments = creditInstallments
    .filter((inst) => !inst.paid)
    .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
    .slice(0, 5)
    .map((inst) => {
      const purchase = creditPurchases.find((p) => p.id === inst.credit_purchase_id);
      return {
        ...inst,
        purchase,
      };
    })
    .filter((inst) => inst.purchase); // Only include if purchase exists

  // Totals for current and next month installments (real-time, not affected by month filter)
  const realToday = new Date();
  const realCurrentMonth = getMonth(realToday);
  const realCurrentYear = getYear(realToday);
  const realNextMonthDate = addMonths(realToday, 1);
  const realNextMonth = getMonth(realNextMonthDate);
  const realNextYear = getYear(realNextMonthDate);
  const realCurrentMonthLabel = format(realToday, 'MMMM', { locale: es });
  const realNextMonthLabel = format(realNextMonthDate, 'MMMM', { locale: es });

  const currentMonthInstallmentsTotal = creditInstallments
    .filter((inst) => !inst.paid)
    .filter((inst) => {
      const due = parseISO(inst.due_date);
      return getMonth(due) === realCurrentMonth && getYear(due) === realCurrentYear;
    })
    .reduce((sum, inst) => sum + inst.amount, 0);

  const nextMonthInstallmentsTotal = creditInstallments
    .filter((inst) => !inst.paid)
    .filter((inst) => {
      const due = parseISO(inst.due_date);
      return getMonth(due) === realNextMonth && getYear(due) === realNextYear;
    })
    .reduce((sum, inst) => sum + inst.amount, 0);

  // Expected spend of the real current month (not affected by month filter)
  const expectedSpend = computeExpectedMonthSpend(
    { creditInstallments, services, transactions, loans, loanPayments },
    realToday
  );
  const expectedSpendBreakdown: { label: string; bucket: SpendBucket }[] = [
    { label: 'Tarjetas', bucket: expectedSpend.cards },
    { label: 'Servicios', bucket: expectedSpend.services },
    { label: 'Préstamos', bucket: expectedSpend.loans },
  ];

  return (
    <div className='flex w-full min-w-0 flex-col gap-4 lg:gap-6'>
      {/* Period filter and hide-amounts toggle */}
      <Card className='min-w-0'>
        <CardHeader className='flex-row items-start justify-between gap-3 space-y-0'>
          <div className='flex min-w-0 items-center gap-3'>
            <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
              <Calendar className='h-5 w-5' aria-hidden='true' />
            </span>
            <div className='min-w-0'>
              <CardTitle>Filtrar por Período</CardTitle>
              <CardDescription className='mt-0.5'>
                Selecciona el mes y año para ver los datos específicos
              </CardDescription>
            </div>
          </div>
          <Button
            variant='ghost'
            size='icon'
            onClick={toggleAmounts}
            className='-mr-2 -mt-1 shrink-0 text-muted-foreground [&_svg]:size-5'
            aria-label={showAmounts ? 'Ocultar montos' : 'Mostrar montos'}
            aria-pressed={showAmounts}
            type='button'
          >
            {showAmounts ? (
              <Eye className='text-primary' aria-hidden='true' />
            ) : (
              <EyeOff aria-hidden='true' />
            )}
          </Button>
        </CardHeader>
        <CardContent>
          <div className='grid grid-cols-2 gap-3 lg:max-w-md'>
            <div className='min-w-0'>
              <label className='mb-1.5 block text-label text-muted-foreground'>Mes</label>
              <Select
                value={selectedMonth.toString()}
                onValueChange={(value) => setSelectedMonth(parseInt(value))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {months.map((month) => (
                    <SelectItem key={month.value} value={month.value.toString()}>
                      {month.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className='min-w-0'>
              <label className='mb-1.5 block text-label text-muted-foreground'>Año</label>
              <Select
                value={selectedYear.toString()}
                onValueChange={(value) => setSelectedYear(parseInt(value))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((year) => (
                    <SelectItem key={year} value={year.toString()}>
                      {year}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Balances, month summary and expected spend: one column on mobile, two on desktop */}
      <div className='grid min-w-0 gap-4 lg:grid-cols-2 lg:gap-6'>
        <div className='flex min-w-0 flex-col gap-4'>
          {/* Total balance (hero) */}
          <Card className='min-w-0'>
            <CardContent className='flex flex-col gap-1 p-5 sm:p-6'>
              <div className='flex items-center justify-between gap-3'>
                <p className='text-label text-muted-foreground'>Balance Total</p>
                <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
                  <DollarSign className='h-5 w-5' aria-hidden='true' />
                </span>
              </div>
              <p
                className={`break-words text-display-mobile tabular-nums lg:text-display ${
                  balance >= 0 ? 'text-foreground' : 'text-destructive'
                }`}
              >
                {formatAmount(balance)}
              </p>
              {activeInvestmentsTotal > 0 && (
                <p className='text-label text-muted-foreground tabular-nums'>
                  {formatAmount(activeInvestmentsTotal)} invertido
                </p>
              )}
              {activeLoansGivenTotal > 0 && (
                <p className='text-label text-muted-foreground tabular-nums'>
                  {formatAmount(activeLoansGivenTotal)} prestado
                </p>
              )}
            </CardContent>
          </Card>

          {/* Income and expenses of the selected period */}
          <div className='grid min-w-0 grid-cols-2 gap-3 sm:gap-4'>
            <StatTile
              label={`Ingresos de ${months[selectedMonth].label}`}
              amount={formatAmount(totalIncome)}
              icon={TrendingUp}
              iconClassName='bg-brand-soft text-success'
            >
              <p className='text-label text-subtle'>{selectedYear}</p>
            </StatTile>
            <StatTile
              label={`Gastos de ${months[selectedMonth].label}`}
              amount={formatAmount(totalExpenses)}
              icon={TrendingDown}
              iconClassName='bg-error-container text-error-on-container'
            >
              <p className='text-label text-subtle'>{selectedYear}</p>
            </StatTile>
          </div>
        </div>

        <div className='flex min-w-0 flex-col gap-4'>
          {/* Liquid balance */}
          <StatTile
            label='Balance Líquido'
            amount={formatAmount(liquidBalance)}
            icon={Banknote}
            amountClassName='text-headline'
          >
            <p className='text-label text-muted-foreground'>Dinero disponible para usar</p>
            {totalPlannedSavings > 0 && (
              <p className='text-label text-subtle tabular-nums'>
                {formatAmount(totalPlannedSavings)} destinado a metas de ahorros
              </p>
            )}
          </StatTile>

          {/* Expected spend of the real current month */}
          <Card className='min-w-0'>
            <CardContent className='flex flex-col gap-4 p-4 sm:p-5'>
              <div className='flex items-start justify-between gap-3'>
                <div className='min-w-0'>
                  <p className='text-label text-muted-foreground'>
                    Falta pagar en {months[realCurrentMonth].label}
                  </p>
                  <p className='mt-1 break-words text-headline tabular-nums text-foreground'>
                    {formatAmount(expectedSpend.pending)}
                  </p>
                  <p className='mt-1 text-label text-muted-foreground tabular-nums'>
                    {expectedSpend.total === 0
                      ? 'Sin pagos previstos este mes'
                      : expectedSpend.pending > 0
                        ? `de ${formatAmount(expectedSpend.total)} de gasto esperado`
                        : `Todo pagado · ${formatAmount(expectedSpend.total)} de gasto esperado`}
                  </p>
                  {expectedSpend.overdue > 0 && (
                    <p className='mt-1 text-label text-destructive tabular-nums'>
                      Incluye {formatAmount(expectedSpend.overdue)} vencido de meses anteriores
                    </p>
                  )}
                </div>
                <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-warning-container text-warning-on-container'>
                  <Receipt className='h-5 w-5' aria-hidden='true' />
                </span>
              </div>
              <div className='grid min-w-0 gap-2'>
                {expectedSpendBreakdown.map((item) => (
                  <div
                    key={item.label}
                    className='flex min-w-0 items-start justify-between gap-3 rounded-md bg-muted px-3 py-2'
                  >
                    <div className='min-w-0'>
                      <p className='text-label text-muted-foreground'>{item.label}</p>
                      {item.bucket.total > 0 && (
                        <p className='break-words text-label-sm text-subtle tabular-nums'>
                          de {formatAmount(item.bucket.total)} esperado
                        </p>
                      )}
                      {item.bucket.overdue > 0 && (
                        <p className='break-words text-label-sm text-destructive tabular-nums'>
                          {formatAmount(item.bucket.overdue)} vencido
                        </p>
                      )}
                    </div>
                    <p className='shrink-0 text-right text-title-sm tabular-nums text-foreground'>
                      {formatAmount(item.bucket.pending)}
                    </p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Charts Section — single grid, charts auto-flow */}
      <div className='grid min-w-0 gap-4 md:grid-cols-2 lg:gap-6'>
          {preferences.gastosPorCategoria && (
            <Card className='min-w-0'>
              <CardHeader>
                <CardTitle>Gastos por Categoría</CardTitle>
                <CardDescription>
                  Distribución de gastos de {months[selectedMonth].label} {selectedYear}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width='100%' height={300}>
                  <BarChart data={categoryData}>
                    <CartesianGrid strokeDasharray='3 3' stroke={gridColor} vertical={false} />
                    <XAxis dataKey='category' axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} tickFormatter={formatAxisAmount} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: gridColor, fillOpacity: 0.5 }} />
                    <Bar dataKey='amount' name='Monto' fill='hsl(var(--chart-1))' radius={[8, 8, 0, 0]} isAnimationActive={!prefersReducedMotion} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {preferences.distribucionGastos && (
            <Card className='min-w-0'>
              <CardHeader>
                <CardTitle>Distribución de Gastos</CardTitle>
                <CardDescription>Porcentaje por categoría - {months[selectedMonth].label} {selectedYear}</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width='100%' height={Math.max(200, pieData.length * 40)}>
                  <BarChart data={pieData} layout='vertical' margin={{ left: 20, right: 40 }}>
                    <CartesianGrid strokeDasharray='3 3' stroke={gridColor} horizontal={true} vertical={false} />
                    <XAxis type='number' hide />
                    <YAxis dataKey='name' type='category' width={100} axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: gridColor, fillOpacity: 0.5 }} />
                    <Bar
                      dataKey='value'
                      name='Monto'
                      fill='hsl(var(--chart-2))'
                      radius={[0, 8, 8, 0]}
                      isAnimationActive={!prefersReducedMotion}
                      label={{
                        position: 'right',
                        formatter: (value: number) => {
                          const total = pieData.reduce((sum, d) => sum + d.value, 0);
                          return `${((value / total) * 100).toFixed(0)}%`;
                        },
                        fontSize: 12,
                        fill: axisColor,
                      }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {preferences.tendenciaMensual && (
            <Card className='min-w-0'>
              <CardHeader>
                <CardTitle>Tendencia Mensual</CardTitle>
                <CardDescription>Ingresos y gastos de los últimos 6 meses</CardDescription>
              </CardHeader>
              <CardContent>
                {monthlyTrends.filter((p) => p.ingresos > 0 || p.gastos > 0).length < 2 ? (
                  <div className='flex h-[300px] items-center justify-center text-sm text-muted-foreground'>
                    No hay datos suficientes
                  </div>
                ) : (
                  <ResponsiveContainer width='100%' height={300}>
                    <LineChart data={monthlyTrends}>
                      <CartesianGrid strokeDasharray='3 3' stroke={gridColor} vertical={false} />
                      <XAxis dataKey='month' axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} tickFormatter={formatAxisAmount} />
                      <Tooltip content={<ChartTooltip />} cursor={{ stroke: gridColor }} />
                      <Legend wrapperStyle={{ color: axisColor, fontSize: 12 }} />
                      <Line type='monotone' dataKey='ingresos' stroke='hsl(var(--chart-1))' strokeWidth={2} dot={false} name='Ingresos' isAnimationActive={!prefersReducedMotion} />
                      <Line type='monotone' dataKey='gastos' stroke='hsl(var(--destructive))' strokeWidth={2} dot={false} name='Gastos' isAnimationActive={!prefersReducedMotion} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          )}

          {preferences.distribucionPresupuesto && (
            <Card className='min-w-0'>
              <CardHeader>
                <CardTitle>Distribución del Presupuesto</CardTitle>
                <CardDescription>Gastos por categoría - {months[selectedMonth].label} {selectedYear}</CardDescription>
              </CardHeader>
              <CardContent>
                {budgetDistribution.length === 0 ? (
                  <div className='flex h-[300px] items-center justify-center text-sm text-muted-foreground'>
                    No hay gastos registrados
                  </div>
                ) : (
                  <ResponsiveContainer width='100%' height={300}>
                    <PieChart>
                      <Pie
                        data={budgetDistribution}
                        cx='50%'
                        cy='50%'
                        innerRadius={60}
                        outerRadius={100}
                        dataKey='value'
                        nameKey='name'
                        stroke='hsl(var(--card))'
                        isAnimationActive={!prefersReducedMotion}
                      >
                        {budgetDistribution.map((_, index) => (
                          <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip content={<ChartTooltip />} />
                      <Legend wrapperStyle={{ color: axisColor, fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          )}

          {preferences.evolucionBalance && (
            <Card className='min-w-0'>
              <CardHeader>
                <CardTitle>Evolución del Balance</CardTitle>
                <CardDescription>Balance total y líquido a lo largo del tiempo</CardDescription>
              </CardHeader>
              <CardContent>
                {balanceEvolution.length < 2 ? (
                  <div className='flex h-[300px] items-center justify-center text-sm text-muted-foreground'>
                    No hay datos suficientes
                  </div>
                ) : (
                  <ResponsiveContainer width='100%' height={300}>
                    <AreaChart data={balanceEvolution}>
                      <CartesianGrid strokeDasharray='3 3' stroke={gridColor} vertical={false} />
                      <XAxis dataKey='date' axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} tickFormatter={formatAxisAmount} />
                      <Tooltip content={<ChartTooltip />} cursor={{ stroke: gridColor }} />
                      <Legend wrapperStyle={{ color: axisColor, fontSize: 12 }} />
                      <Area
                        type='monotone'
                        dataKey='balance'
                        stroke='hsl(var(--chart-1))'
                        strokeWidth={2}
                        fill='hsl(var(--chart-1))'
                        fillOpacity={0.12}
                        name='Balance Total'
                        isAnimationActive={!prefersReducedMotion}
                      />
                      <Area
                        type='monotone'
                        dataKey='balanceLiquido'
                        stroke='hsl(var(--chart-3))'
                        strokeWidth={2}
                        fill='hsl(var(--chart-3))'
                        fillOpacity={0.12}
                        name='Balance Líquido'
                        isAnimationActive={!prefersReducedMotion}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          )}

          {preferences.ingresosVsGastos && (
            <Card className='min-w-0'>
              <CardHeader>
                <CardTitle>Ingresos vs Gastos</CardTitle>
                <CardDescription>Comparación mensual de los últimos 6 meses</CardDescription>
              </CardHeader>
              <CardContent>
                {monthlyTrends.filter((p) => p.ingresos > 0 || p.gastos > 0).length < 2 ? (
                  <div className='flex h-[300px] items-center justify-center text-sm text-muted-foreground'>
                    No hay datos suficientes
                  </div>
                ) : (
                  <ResponsiveContainer width='100%' height={300}>
                    <BarChart data={monthlyTrends} barCategoryGap='20%'>
                      <CartesianGrid strokeDasharray='3 3' stroke={gridColor} vertical={false} />
                      <XAxis dataKey='month' axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} tickFormatter={formatAxisAmount} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: gridColor, fillOpacity: 0.5 }} />
                      <Legend wrapperStyle={{ color: axisColor, fontSize: 12 }} />
                      <Bar dataKey='ingresos' fill='hsl(var(--chart-1))' radius={[4, 4, 0, 0]} name='Ingresos' isAnimationActive={!prefersReducedMotion} />
                      <Bar dataKey='gastos' fill='hsl(var(--destructive))' radius={[4, 4, 0, 0]} name='Gastos' isAnimationActive={!prefersReducedMotion} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          )}
      </div>

      {/* Bottom section: left column (savings, credit, investments, loans), right column (transactions) */}
      <div className='grid min-w-0 gap-4 lg:grid-cols-2 lg:gap-6'>
        {/* Left: stacked cards */}
        <div className='flex min-w-0 flex-col gap-4 lg:gap-6'>
          {preferences.metasAhorros && <Card className='min-w-0 overflow-hidden'>
            <CardHeader>
              <CardTitle>Metas de Ahorros</CardTitle>
              <CardDescription>Progreso de ahorro hacia tus metas</CardDescription>
            </CardHeader>
            <CardContent className='space-y-4'>
              {expensePlans.length > 0 ? (
                expensePlans.map((plan) => {
                  const progress = plan.target_amount > 0
                    ? (plan.current_amount / plan.target_amount) * 100
                    : 0;
                  return (
                    <div key={plan.id} className='space-y-2'>
                      <div className='flex flex-wrap items-center justify-between gap-2'>
                        <span className='min-w-0 truncate text-title-sm text-foreground'>{plan.name}</span>
                        <Badge variant='outline' className='shrink-0 tabular-nums text-xs'>
                          {formatAmount(plan.current_amount, plan.currency)} / {formatAmount(plan.target_amount, plan.currency)}
                        </Badge>
                      </div>
                      <Progress value={progress} className='h-2' />
                      <div className='text-label text-muted-foreground tabular-nums'>
                        {progress.toFixed(1)}% completado
                      </div>
                    </div>
                  );
                })
              ) : (
                <EmptyState icon={PiggyBank}>No hay planes de gastos</EmptyState>
              )}
            </CardContent>
          </Card>}

          {preferences.proximosPagos && <Card className='min-w-0 overflow-hidden'>
            <CardHeader>
              <CardTitle>Próximos Pagos de Tarjeta</CardTitle>
              <CardDescription>Próximas 5 cuotas por vencer</CardDescription>
            </CardHeader>
            <CardContent>
              <div className='mb-2 grid grid-cols-2 gap-2'>
                <div className='min-w-0 rounded-md bg-muted p-3'>
                  <div className='text-label capitalize text-muted-foreground'>
                    Cuotas pendientes - {realCurrentMonthLabel}
                  </div>
                  <div className='mt-1 break-words text-title tabular-nums text-foreground'>
                    {formatAmount(currentMonthInstallmentsTotal)}
                  </div>
                </div>
                <div className='min-w-0 rounded-md bg-muted p-3'>
                  <div className='text-label capitalize text-muted-foreground'>
                    Cuotas pendientes - {realNextMonthLabel}
                  </div>
                  <div className='mt-1 break-words text-title tabular-nums text-foreground'>
                    {formatAmount(nextMonthInstallmentsTotal)}
                  </div>
                </div>
              </div>
              <div className='divide-y'>
                {upcomingInstallments.length > 0 ? (
                  upcomingInstallments.map((installment) => {
                    const isOverdue = new Date(installment.due_date) < new Date();

                    return (
                      <div
                        key={installment.id}
                        className='flex min-h-14 items-center justify-between gap-3 py-3'
                      >
                        <div className='flex min-w-0 items-center gap-3'>
                          <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                              isOverdue
                                ? 'bg-error-container text-error-on-container'
                                : 'bg-muted text-foreground'
                            }`}
                          >
                            <CreditCard className='h-5 w-5' aria-hidden="true" />
                          </span>
                          <div className='min-w-0'>
                            <div className='truncate text-title-sm text-foreground'>{installment.purchase!.description}</div>
                            <div className='text-label text-muted-foreground'>
                              Cuota {installment.installment_number} de{' '}
                              {installment.purchase!.installments}
                            </div>
                          </div>
                        </div>
                        <div className='shrink-0 text-right'>
                          <div className='text-title-sm tabular-nums text-foreground'>
                            {formatAmount(installment.amount)}
                            <OriginalAmount
                              originalAmount={installment.original_amount}
                              currency={installment.currency}
                              masked={!showAmounts}
                            />
                          </div>
                          <div className={`flex items-center justify-end gap-1 text-label tabular-nums ${isOverdue ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}>
                            <Calendar className='h-3 w-3' aria-hidden="true" />
                            {format(parseISO(installment.due_date), 'dd/MM/yyyy')}
                            {isOverdue && <span role="img" aria-label="Vencido"> ⚠️</span>}
                          </div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <EmptyState icon={CreditCard}>No hay pagos pendientes</EmptyState>
                )}
              </div>
            </CardContent>
          </Card>}

          {/* Inversiones activas */}
          {preferences.inversionesActivas && investments.filter((inv) => !inv.is_liquidated).length > 0 && (
            <Card className='min-w-0 overflow-hidden'>
              <CardHeader className='pb-3'>
                <CardTitle className='flex items-center justify-between gap-3'>
                  <span className='min-w-0 truncate'>Inversiones Activas</span>
                  <span className='shrink-0 text-sm font-normal text-muted-foreground tabular-nums'>
                    {formatAmount(
                      investments
                        .filter((inv) => !inv.is_liquidated)
                        .reduce((sum, inv) => sum + inv.amount, 0)
                    )}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className='divide-y'>
                {investments
                  .filter((inv) => !inv.is_liquidated)
                  .map((inv) => {
                    const typeLabels: Record<string, string> = {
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
                    return (
                      <div key={inv.id} className='flex min-h-14 items-center justify-between gap-3 py-3'>
                        <div className='flex min-w-0 items-center gap-3'>
                          <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
                            <TrendingUp className='h-5 w-5' aria-hidden='true' />
                          </span>
                          <div className='min-w-0'>
                            <div className='truncate text-title-sm text-foreground'>{inv.description}</div>
                            <div className='text-label text-muted-foreground'>{typeLabels[inv.investment_type] ?? inv.investment_type}</div>
                          </div>
                        </div>
                        <div className='shrink-0 text-right'>
                          <div className='text-title-sm tabular-nums text-foreground'>
                            {formatAmount(inv.amount)}
                          </div>
                          {inv.annual_rate !== null && (
                            <div className='text-label text-muted-foreground'>{inv.annual_rate}% TNA</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </CardContent>
            </Card>
          )}

          {/* Préstamos activos */}
          {preferences.prestamosActivos && loans.filter((l) => l.status === 'active').length > 0 && (
            <Card className='min-w-0 overflow-hidden'>
              <CardHeader className='pb-3'>
                <CardTitle>Préstamos Activos</CardTitle>
              </CardHeader>
              <CardContent className='divide-y'>
                {loans
                  .filter((l) => l.status === 'active')
                  .map((loan) => (
                    <div key={loan.id} className='flex min-h-14 items-center justify-between gap-3 py-3'>
                      <div className='flex min-w-0 items-center gap-3'>
                        <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground'>
                          <Landmark className='h-5 w-5' aria-hidden='true' />
                        </span>
                        <div className='min-w-0'>
                          <div className='truncate text-title-sm text-foreground'>{loan.counterparty_name}</div>
                          <Badge
                            variant={
                              loan.loan_type === 'payment_plan'
                                ? 'secondary'
                                : loan.loan_type === 'given'
                                  ? 'default'
                                  : 'warning'
                            }
                            className='mt-0.5 text-xs'
                          >
                            {loan.loan_type === 'payment_plan' ? 'Plan de Pago' : loan.loan_type === 'given' ? 'Prestado' : 'Recibido'}
                          </Badge>
                        </div>
                      </div>
                      <div className='shrink-0 text-right'>
                        <div className='text-title-sm tabular-nums text-foreground'>
                          {formatAmount(loan.total_amount)}
                        </div>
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
          )}
        </div>

        {/* Right: transactions */}
        <div className='flex min-w-0 flex-col'>
          <Card className='flex min-w-0 flex-1 flex-col overflow-hidden'>
            <CardHeader>
              <CardTitle>Transacciones Recientes</CardTitle>
              <CardDescription>
                Últimas 10 transacciones registradas
              </CardDescription>
            </CardHeader>
            <CardContent className='flex-1 overflow-hidden'>
              <div className='h-full divide-y overflow-y-auto'>
                {transactions.slice(0, 10).map((transaction) => {
              // Calculate liquid balance (Balance Total - Active Investments at that point)
              const transactionDate = new Date(transaction.date);
              const activeInvestmentsAtTransaction = investments
                .filter((inv) => {
                  const invStartDate = new Date(inv.start_date);
                  const invEndDate = inv.liquidation_date ? new Date(inv.liquidation_date) : new Date();
                  return invStartDate <= transactionDate && transactionDate <= invEndDate && !inv.is_liquidated;
                })
                .reduce((sum, inv) => sum + inv.amount, 0);

              const liquidBalanceAtTransaction = transaction.balance_total !== null
                ? transaction.balance_total - activeInvestmentsAtTransaction
                : null;

              return (
                <div
                  key={transaction.id}
                  className='flex min-h-14 items-center justify-between gap-3 overflow-hidden py-3'
                >
                  <div className='flex min-w-0 flex-1 items-center gap-3'>
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                        transaction.type === 'income'
                          ? 'bg-brand-soft text-primary'
                          : 'bg-muted text-foreground'
                      }`}
                    >
                      {transaction.type === 'income' ? (
                        <ArrowUpRight className='h-5 w-5' aria-hidden="true" />
                      ) : (
                        <ArrowDownLeft className='h-5 w-5' aria-hidden="true" />
                      )}
                    </span>
                    <div className='min-w-0'>
                      <div className='break-words text-title-sm text-foreground'>{transaction.description}</div>
                      <div className='flex items-center gap-2 text-label text-muted-foreground'>
                        <span className='truncate'>{transaction.category}</span>
                        <span>•</span>
                        <span className='shrink-0'>
                          {format(parseISO(transaction.date), 'dd/MM/yyyy', {
                            locale: es,
                          })}
                        </span>
                      </div>
                      <div className='mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-label-sm text-subtle'>
                        {transaction.balance_total !== null ? (
                          <>
                            <span>
                              Balance Total:{' '}
                              <span className={`tabular-nums ${
                                transaction.balance_total >= 0 ? 'text-success' : 'text-destructive'
                              }`}>
                                {formatAmount(transaction.balance_total)}
                              </span>
                            </span>
                            <span>•</span>
                            <span>
                              Balance Líquido:{' '}
                              <span className={`tabular-nums ${
                                liquidBalanceAtTransaction! >= 0 ? 'text-info' : 'text-destructive'
                              }`}>
                                {formatAmount(liquidBalanceAtTransaction!)}
                              </span>
                            </span>
                          </>
                        ) : (
                          <span className='italic'>
                            Balances no disponibles (transacción legacy)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div
                    className={`shrink-0 text-right text-title-sm tabular-nums ${
                      transaction.type === 'income'
                        ? 'text-success'
                        : 'text-foreground'
                    }`}
                  >
                    {transaction.type === 'income' ? '+' : '-'}{formatAmount(transaction.amount)}
                    <OriginalAmount
                      originalAmount={transaction.original_amount}
                      currency={transaction.currency}
                      masked={!showAmounts}
                      className='text-right'
                    />
                  </div>
                </div>
              );
            })}
                {transactions.length === 0 && (
                  <EmptyState icon={Receipt}>No hay transacciones registradas</EmptyState>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
