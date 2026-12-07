'use client';

import { CalendarDays, MapPin, Plane, PlusCircle } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import type { TripWithTotals } from '@/lib/trips-api';
import { formatTripMoney } from '@/lib/trips';

export function formatTripDates(start: string | null, end: string | null): string | null {
  const fmt = (d: string) => format(parseISO(d), "d MMM yyyy", { locale: es });
  if (start && end) return `${fmt(start)} – ${fmt(end)}`;
  if (start) return `Desde ${fmt(start)}`;
  if (end) return `Hasta ${fmt(end)}`;
  return null;
}

interface TripsListProps {
  trips: TripWithTotals[];
  onSelect: (trip: TripWithTotals) => void;
  onCreate: () => void;
}

export function TripsList({ trips, onSelect, onCreate }: TripsListProps): React.JSX.Element {
  if (trips.length === 0) {
    return (
      <Card>
        <CardContent className='space-y-4 py-12 text-center sm:py-12'>
          <div className='mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-muted'>
            <Plane className='h-8 w-8 text-muted-foreground' aria-hidden='true' />
          </div>
          <div>
            <p className='text-title text-foreground'>Todavía no tenés viajes</p>
            <p className='text-sm text-muted-foreground'>
              Creá uno para registrar gastos compartidos y ver quién le debe a quién.
            </p>
          </div>
          <Button onClick={onCreate}>
            <PlusCircle className='h-4 w-4' />
            Crear viaje
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className='grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4'>
      {trips.map((trip) => {
        const dates = formatTripDates(trip.start_date, trip.end_date);
        const budget = trip.budget != null && Number(trip.budget) > 0 ? Number(trip.budget) : null;
        const pct = budget ? (trip.total_spent / budget) * 100 : null;
        return (
          <button
            key={trip.id}
            type='button'
            onClick={() => onSelect(trip)}
            className='min-w-0 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'
          >
            <Card className='h-full transition-colors hover:border-brand-border'>
              <CardContent className='space-y-3 p-4 sm:p-4'>
                <div className='flex min-w-0 items-start gap-3'>
                  <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
                    <Plane className='h-5 w-5' aria-hidden='true' />
                  </div>
                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-title text-foreground'>{trip.name}</p>
                    {trip.destination && (
                      <p className='flex min-w-0 items-center gap-1 text-sm text-muted-foreground'>
                        <MapPin className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
                        <span className='truncate'>{trip.destination}</span>
                      </p>
                    )}
                    {dates && (
                      <p className='flex min-w-0 items-center gap-1 text-label text-muted-foreground'>
                        <CalendarDays className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
                        <span className='truncate'>{dates}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className='space-y-1 border-t pt-3'>
                  <div className='flex flex-wrap items-baseline justify-between gap-x-2'>
                    <span className='text-label text-muted-foreground'>Gastado</span>
                    <span className='text-title-sm tabular-nums text-foreground'>
                      {formatTripMoney(trip.total_spent, trip.currency)}
                      {budget && (
                        <span className='font-normal text-muted-foreground'>
                          {' '}/ {formatTripMoney(budget, trip.currency)}
                        </span>
                      )}
                    </span>
                  </div>
                  {pct !== null && (
                    <>
                      <Progress value={Math.min(pct, 100)} className='h-2' />
                      <p className={pct > 100 ? 'text-label tabular-nums text-destructive' : 'text-label tabular-nums text-muted-foreground'}>
                        {pct.toFixed(0)}% del presupuesto
                      </p>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          </button>
        );
      })}
    </div>
  );
}
