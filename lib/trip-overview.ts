import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale/es';

/**
 * Trip status derived from its dates (trips.is_active is never set, so it is not used).
 * `today` and the trip dates are yyyy-MM-dd strings and compare as strings.
 */
export type TripStatus = 'active' | 'planned' | 'finished' | 'undated';

interface TripDates {
  start_date: string | null;
  end_date: string | null;
}

export function tripStatus(trip: TripDates, today: string): TripStatus {
  const { start_date: start, end_date: end } = trip;
  if (!start && !end) return 'undated';
  if (start && today < start) return 'planned';
  if (end && today > end) return 'finished';
  return 'active';
}

const STATUS_LABELS: Record<Exclude<TripStatus, 'undated'>, string> = {
  active: 'Activo',
  planned: 'Planificado',
  finished: 'Finalizado',
};

/** "Viaje activo" on the featured card, a short label on the compact ones; null when undated. */
export function tripStatusLabel(status: TripStatus, featured: boolean): string | null {
  if (status === 'undated') return null;
  if (status === 'active' && featured) return 'Viaje activo';
  return STATUS_LABELS[status];
}

const STATUS_ORDER: Record<TripStatus, number> = { active: 0, planned: 1, undated: 2, finished: 3 };

/**
 * Display order: active trips, planned ones by nearest start, undated ones in their
 * original order, then finished ones by latest end.
 */
export function orderTrips<T extends TripDates>(trips: T[], today: string): T[] {
  return trips
    .map((trip, index) => ({ trip, index, status: tripStatus(trip, today) }))
    .sort((a, b) => {
      if (a.status !== b.status) return STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (a.status === 'active' || a.status === 'planned') {
        const byStart = (a.trip.start_date ?? '').localeCompare(b.trip.start_date ?? '');
        if (byStart !== 0) return byStart;
      }
      if (a.status === 'finished') {
        const byEnd = (b.trip.end_date ?? '').localeCompare(a.trip.end_date ?? '');
        if (byEnd !== 0) return byEnd;
      }
      return a.index - b.index;
    })
    .map(({ trip }) => trip);
}

/** The trip the screen opens on: the active one, else the nearest planned one, and so on. */
export function pickDefaultTrip<T extends TripDates>(trips: T[], today: string): T | null {
  return orderTrips(trips, today)[0] ?? null;
}

/** "28 nov – 01 dic"; the year shows only when it is not the current one. */
export function formatTripDateRange(start: string | null, end: string | null, today: string): string | null {
  const currentYear = today.slice(0, 4);
  const day = (d: string) => format(parseISO(d), 'dd MMM', { locale: es });
  const withYear = (d: string) => `${day(d)} ${d.slice(0, 4)}`;

  if (start && end) {
    const startYear = start.slice(0, 4);
    const endYear = end.slice(0, 4);
    if (startYear !== endYear) return `${withYear(start)} – ${withYear(end)}`;
    if (endYear !== currentYear) return `${day(start)} – ${withYear(end)}`;
    return `${day(start)} – ${day(end)}`;
  }
  const only = start ?? end;
  if (!only) return null;
  const text = only.slice(0, 4) === currentYear ? day(only) : withYear(only);
  return start ? `Desde ${text}` : `Hasta ${text}`;
}

export function peopleLabel(count: number): string {
  return count === 1 ? '1 persona' : `${count} personas`;
}

/** How an expense is shared, from its number of shares. */
export function splitLabel(shareCount: number): string {
  if (shareCount === 0) return 'Sin dividir';
  if (shareCount === 1) return 'Para 1 persona';
  return `Dividido entre ${shareCount}`;
}

export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? '';
}
