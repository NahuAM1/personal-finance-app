import { getProgressRing } from '@/lib/investments/savings-goals';

const RADIUS = 18;

/** Circular goal progress from the Stitch "Metas de ahorro" cards, with the percentage in the middle. */
export function ProgressRing({ percent }: { percent: number }) {
  const { circumference, filled } = getProgressRing(percent, RADIUS);

  return (
    <div className='relative flex h-12 w-12 shrink-0 items-center justify-center'>
      <svg viewBox='0 0 44 44' className='h-12 w-12 -rotate-90' aria-hidden='true'>
        <circle cx='22' cy='22' r={RADIUS} fill='none' strokeWidth='5' className='stroke-muted' />
        <circle
          cx='22'
          cy='22'
          r={RADIUS}
          fill='none'
          strokeWidth='5'
          strokeDasharray={`${filled} ${circumference}`}
          className='stroke-primary'
        />
      </svg>
      <span className='absolute text-label text-foreground tabular-nums'>{Math.round(percent)}%</span>
    </div>
  );
}
