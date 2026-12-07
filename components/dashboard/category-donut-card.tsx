'use client';

import { PieChart } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/dashboard/empty-state';
import { donutSegments, type CategoryShare, type DonutSegment } from '@/lib/dashboard/category-shares';

interface CategoryDonutCardProps {
  shares: CategoryShare[];
  /** Full name of the filtered month, such as "Diciembre". */
  periodLabel: string;
  /** Total spent in the period, already formatted (compact and masked when amounts are hidden). */
  totalLabel: string;
}

const RADIUS: number = 38;
const STROKE_WIDTH: number = 14;
const CIRCUMFERENCE: number = 2 * Math.PI * RADIUS;

// Theme chart tokens, so the arcs and the legend dots follow light and dark mode.
const ARC_COLORS: readonly string[] = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
];
const DOT_CLASSES: readonly string[] = ['bg-chart-1', 'bg-chart-2', 'bg-chart-3', 'bg-chart-4', 'bg-chart-5'];

/** Stitch "Gastos por categoría": lightweight SVG donut with the total inside and a percent legend. */
export function CategoryDonutCard({ shares, periodLabel, totalLabel }: CategoryDonutCardProps) {
  const segments: DonutSegment[] = donutSegments(shares, CIRCUMFERENCE);

  return (
    <Card className='flex min-w-0 flex-col gap-3 p-4 lg:p-5'>
      <header className='flex items-center justify-between gap-2'>
        <h2 className='min-w-0 text-title text-foreground'>Gastos por categoría</h2>
        <span className='shrink-0 text-xs text-muted-foreground'>{periodLabel}</span>
      </header>

      {shares.length === 0 ? (
        <EmptyState icon={PieChart}>No hay gastos registrados</EmptyState>
      ) : (
        <div className='flex items-center gap-4'>
          <div className='relative flex h-32 w-32 shrink-0 items-center justify-center'>
            <svg
              viewBox='0 0 100 100'
              className='h-32 w-32 -rotate-90'
              role='img'
              aria-label='Distribución de gastos por categoría'
            >
              <circle cx='50' cy='50' r={RADIUS} fill='none' stroke='hsl(var(--muted))' strokeWidth={STROKE_WIDTH} />
              {segments.map((segment: DonutSegment, index: number) => (
                <circle
                  key={shares[index].name}
                  cx='50'
                  cy='50'
                  r={RADIUS}
                  fill='none'
                  stroke={ARC_COLORS[index % ARC_COLORS.length]}
                  strokeWidth={STROKE_WIDTH}
                  strokeDasharray={`${segment.length} ${CIRCUMFERENCE}`}
                  strokeDashoffset={segment.offset}
                />
              ))}
            </svg>
            <div className='pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center'>
              <span className='text-label text-muted-foreground'>Total</span>
              <span className='whitespace-nowrap text-label tabular-nums text-foreground'>{totalLabel}</span>
            </div>
          </div>

          <ul className='flex min-w-0 flex-1 flex-col gap-2'>
            {shares.map((share: CategoryShare, index: number) => (
              <li key={share.name} className='flex items-center justify-between gap-2'>
                <div className='flex min-w-0 items-center gap-2'>
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT_CLASSES[index % DOT_CLASSES.length]}`}
                    aria-hidden='true'
                  />
                  <span className='truncate text-xs text-foreground'>{share.name}</span>
                </div>
                <span className='shrink-0 text-label tabular-nums text-foreground'>{share.percent}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
