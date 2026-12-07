'use client';

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useCurrency } from '@/hooks/use-currency';
import type { ChartPreferences } from '@/contexts/chart-preferences-context';
import type { BalancePoint, BudgetSlice, MonthlyTrendPoint } from '@/lib/chart-transforms';
import type { CategoryAmount } from '@/hooks/use-dashboard-data';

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

// Chart colors are theme tokens, so they follow light and dark mode through CSS variables.
const GRID_COLOR: string = 'hsl(var(--border))';
const AXIS_COLOR: string = 'hsl(var(--muted-foreground))';
const AXIS_TICK = { fill: AXIS_COLOR, fontSize: 12 };

const compactAmount = new Intl.NumberFormat('es-AR', { notation: 'compact', maximumFractionDigits: 1 });

/** Short axis labels such as "105,5 M" so 9-digit balances fit the chart gutter. */
function formatAxisAmount(value: number): string {
  return compactAmount.format(value);
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
}

function ChartTooltip({ active, payload, label }: ChartTooltipProps) {
  const { format: formatCurrency } = useCurrency();
  if (!active || !payload?.length) return null;
  return (
    <div className='rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-sm'>
      {label && <p className='mb-1.5 text-label text-muted-foreground'>{label}</p>}
      {payload.map((entry: ChartTooltipEntry) => (
        <p key={entry.name} className='font-semibold leading-6 tabular-nums'>
          <span className='font-normal text-muted-foreground'>{entry.name}: </span>
          <span style={{ color: entry.color }}>{formatCurrency(entry.value)}</span>
        </p>
      ))}
    </div>
  );
}

function NotEnoughData({ children }: { children: string }) {
  return <div className='flex h-[300px] items-center justify-center text-sm text-muted-foreground'>{children}</div>;
}

/** "Evolución del Balance": full-width area chart of the total and liquid balance. */
export function BalanceEvolutionChart({ points }: { points: BalancePoint[] }) {
  const animate: boolean = !prefersReducedMotion();
  return (
    <Card className='min-w-0'>
      <CardHeader>
        <CardTitle>Evolución del Balance</CardTitle>
        <CardDescription>Balance total y líquido a lo largo del tiempo</CardDescription>
      </CardHeader>
      <CardContent>
        {points.length < 2 ? (
          <NotEnoughData>No hay datos suficientes</NotEnoughData>
        ) : (
          <ResponsiveContainer width='100%' height={300}>
            <AreaChart data={points}>
              <CartesianGrid strokeDasharray='3 3' stroke={GRID_COLOR} vertical={false} />
              <XAxis dataKey='date' axisLine={false} tickLine={false} tick={AXIS_TICK} />
              <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} tickFormatter={formatAxisAmount} />
              <Tooltip content={<ChartTooltip />} cursor={{ stroke: GRID_COLOR }} />
              <Legend wrapperStyle={{ color: AXIS_COLOR, fontSize: 12 }} />
              <Area
                type='monotone'
                dataKey='balance'
                stroke='hsl(var(--chart-1))'
                strokeWidth={2}
                fill='hsl(var(--chart-1))'
                fillOpacity={0.12}
                name='Balance Total'
                isAnimationActive={animate}
              />
              <Area
                type='monotone'
                dataKey='balanceLiquido'
                stroke='hsl(var(--chart-3))'
                strokeWidth={2}
                fill='hsl(var(--chart-3))'
                fillOpacity={0.12}
                name='Balance Líquido'
                isAnimationActive={animate}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

interface MoreChartsProps {
  preferences: ChartPreferences;
  /** "Diciembre 2026": the filtered period. */
  periodLabel: string;
  categoryAmounts: CategoryAmount[];
  distribution: BudgetSlice[];
  monthlyTrends: MonthlyTrendPoint[];
}

/** The other Inicio charts, below the Stitch sections and each gated by its preference. */
export function MoreCharts({ preferences, periodLabel, categoryAmounts, distribution, monthlyTrends }: MoreChartsProps) {
  const animate: boolean = !prefersReducedMotion();
  const distributionTotal: number = distribution.reduce((sum: number, slice: BudgetSlice) => sum + slice.value, 0);
  const hasTrend: boolean =
    monthlyTrends.filter((point: MonthlyTrendPoint) => point.ingresos > 0 || point.gastos > 0).length >= 2;

  const anyChart: boolean =
    preferences.gastosPorCategoria ||
    preferences.distribucionGastos ||
    preferences.tendenciaMensual ||
    preferences.ingresosVsGastos;
  if (!anyChart) return null;

  return (
    <div className='grid min-w-0 gap-4 md:grid-cols-2 lg:gap-6'>
      {preferences.gastosPorCategoria && (
        <Card className='min-w-0'>
          <CardHeader>
            <CardTitle>Montos por categoría</CardTitle>
            <CardDescription>Distribución de gastos de {periodLabel}</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width='100%' height={300}>
              <BarChart data={categoryAmounts}>
                <CartesianGrid strokeDasharray='3 3' stroke={GRID_COLOR} vertical={false} />
                <XAxis dataKey='category' axisLine={false} tickLine={false} tick={AXIS_TICK} />
                <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} tickFormatter={formatAxisAmount} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: GRID_COLOR, fillOpacity: 0.5 }} />
                <Bar dataKey='amount' name='Monto' fill='hsl(var(--chart-1))' radius={[8, 8, 0, 0]} isAnimationActive={animate} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {preferences.distribucionGastos && (
        <Card className='min-w-0'>
          <CardHeader>
            <CardTitle>Distribución de Gastos</CardTitle>
            <CardDescription>Porcentaje por categoría - {periodLabel}</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width='100%' height={Math.max(200, distribution.length * 40)}>
              <BarChart data={distribution} layout='vertical' margin={{ left: 20, right: 40 }}>
                <CartesianGrid strokeDasharray='3 3' stroke={GRID_COLOR} horizontal={true} vertical={false} />
                <XAxis type='number' hide />
                <YAxis dataKey='name' type='category' width={100} axisLine={false} tickLine={false} tick={AXIS_TICK} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: GRID_COLOR, fillOpacity: 0.5 }} />
                <Bar
                  dataKey='value'
                  name='Monto'
                  fill='hsl(var(--chart-2))'
                  radius={[0, 8, 8, 0]}
                  isAnimationActive={animate}
                  label={{
                    position: 'right',
                    formatter: (value: number) => `${((value / distributionTotal) * 100).toFixed(0)}%`,
                    fontSize: 12,
                    fill: AXIS_COLOR,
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
            {!hasTrend ? (
              <NotEnoughData>No hay datos suficientes</NotEnoughData>
            ) : (
              <ResponsiveContainer width='100%' height={300}>
                <LineChart data={monthlyTrends}>
                  <CartesianGrid strokeDasharray='3 3' stroke={GRID_COLOR} vertical={false} />
                  <XAxis dataKey='month' axisLine={false} tickLine={false} tick={AXIS_TICK} />
                  <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} tickFormatter={formatAxisAmount} />
                  <Tooltip content={<ChartTooltip />} cursor={{ stroke: GRID_COLOR }} />
                  <Legend wrapperStyle={{ color: AXIS_COLOR, fontSize: 12 }} />
                  <Line type='monotone' dataKey='ingresos' stroke='hsl(var(--chart-1))' strokeWidth={2} dot={false} name='Ingresos' isAnimationActive={animate} />
                  <Line type='monotone' dataKey='gastos' stroke='hsl(var(--destructive))' strokeWidth={2} dot={false} name='Gastos' isAnimationActive={animate} />
                </LineChart>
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
            {!hasTrend ? (
              <NotEnoughData>No hay datos suficientes</NotEnoughData>
            ) : (
              <ResponsiveContainer width='100%' height={300}>
                <BarChart data={monthlyTrends} barCategoryGap='20%'>
                  <CartesianGrid strokeDasharray='3 3' stroke={GRID_COLOR} vertical={false} />
                  <XAxis dataKey='month' axisLine={false} tickLine={false} tick={AXIS_TICK} />
                  <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} tickFormatter={formatAxisAmount} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: GRID_COLOR, fillOpacity: 0.5 }} />
                  <Legend wrapperStyle={{ color: AXIS_COLOR, fontSize: 12 }} />
                  <Bar dataKey='ingresos' fill='hsl(var(--chart-1))' radius={[4, 4, 0, 0]} name='Ingresos' isAnimationActive={animate} />
                  <Bar dataKey='gastos' fill='hsl(var(--destructive))' radius={[4, 4, 0, 0]} name='Gastos' isAnimationActive={animate} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
