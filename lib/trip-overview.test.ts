import { describe, expect, it } from 'vitest';
import {
  firstName,
  formatTripDateRange,
  orderTrips,
  peopleLabel,
  pickDefaultTrip,
  splitLabel,
  tripStatus,
  tripStatusLabel,
} from '@/lib/trip-overview';

const TODAY = '2026-12-07';

function trip(id: string, start_date: string | null, end_date: string | null) {
  return { id, start_date, end_date };
}

describe('tripStatus', () => {
  it('is active between the start and end dates, both included', () => {
    expect(tripStatus(trip('a', '2026-12-07', '2026-12-10'), TODAY)).toBe('active');
    expect(tripStatus(trip('a', '2026-12-01', '2026-12-07'), TODAY)).toBe('active');
  });

  it('is planned before the start date', () => {
    expect(tripStatus(trip('a', '2026-12-20', '2026-12-28'), TODAY)).toBe('planned');
    expect(tripStatus(trip('a', '2027-01-10', null), TODAY)).toBe('planned');
  });

  it('is finished after the end date', () => {
    expect(tripStatus(trip('a', '2026-11-28', '2026-12-01'), TODAY)).toBe('finished');
    expect(tripStatus(trip('a', null, '2026-12-06'), TODAY)).toBe('finished');
  });

  it('is active with only a past start date or only a future end date', () => {
    expect(tripStatus(trip('a', '2026-12-01', null), TODAY)).toBe('active');
    expect(tripStatus(trip('a', null, '2026-12-20'), TODAY)).toBe('active');
  });

  it('is undated without dates', () => {
    expect(tripStatus(trip('a', null, null), TODAY)).toBe('undated');
  });
});

describe('tripStatusLabel', () => {
  it('labels each status, with the long label on the featured card', () => {
    expect(tripStatusLabel('active', true)).toBe('Viaje activo');
    expect(tripStatusLabel('active', false)).toBe('Activo');
    expect(tripStatusLabel('planned', true)).toBe('Planificado');
    expect(tripStatusLabel('finished', false)).toBe('Finalizado');
    expect(tripStatusLabel('undated', true)).toBeNull();
  });
});

describe('orderTrips', () => {
  it('puts active trips first, then planned by nearest start, then undated, then finished by latest end', () => {
    const trips = [
      trip('finished-old', '2026-01-01', '2026-01-05'),
      trip('undated', null, null),
      trip('planned-far', '2027-03-01', '2027-03-10'),
      trip('finished-recent', '2026-11-20', '2026-11-25'),
      trip('active', '2026-12-05', '2026-12-09'),
      trip('planned-near', '2026-12-20', '2026-12-24'),
    ];

    expect(orderTrips(trips, TODAY).map((t) => t.id)).toEqual([
      'active',
      'planned-near',
      'planned-far',
      'undated',
      'finished-recent',
      'finished-old',
    ]);
  });

  it('keeps the input order between undated trips and does not mutate the input', () => {
    const trips = [trip('b', null, null), trip('a', null, null)];
    expect(orderTrips(trips, TODAY).map((t) => t.id)).toEqual(['b', 'a']);
    expect(trips.map((t) => t.id)).toEqual(['b', 'a']);
  });
});

describe('pickDefaultTrip', () => {
  it('picks the active trip', () => {
    const trips = [trip('planned', '2026-12-20', null), trip('active', '2026-12-01', '2026-12-10')];
    expect(pickDefaultTrip(trips, TODAY)?.id).toBe('active');
  });

  it('picks the nearest planned trip when none is active', () => {
    const trips = [trip('finished', '2026-11-01', '2026-11-03'), trip('planned', '2026-12-20', null)];
    expect(pickDefaultTrip(trips, TODAY)?.id).toBe('planned');
  });

  it('returns null without trips', () => {
    expect(pickDefaultTrip([], TODAY)).toBeNull();
  });
});

describe('formatTripDateRange', () => {
  it('formats a range of the current year without the year', () => {
    expect(formatTripDateRange('2026-11-28', '2026-12-01', TODAY)).toBe('28 nov – 01 dic');
  });

  it('adds the year once when the range is in another year', () => {
    expect(formatTripDateRange('2027-01-10', '2027-01-20', TODAY)).toBe('10 ene – 20 ene 2027');
  });

  it('adds both years when the range crosses years', () => {
    expect(formatTripDateRange('2026-12-28', '2027-01-04', TODAY)).toBe('28 dic 2026 – 04 ene 2027');
  });

  it('formats an open range', () => {
    expect(formatTripDateRange('2026-12-20', null, TODAY)).toBe('Desde 20 dic');
    expect(formatTripDateRange(null, '2027-02-01', TODAY)).toBe('Hasta 01 feb 2027');
  });

  it('returns null without dates', () => {
    expect(formatTripDateRange(null, null, TODAY)).toBeNull();
  });
});

describe('peopleLabel', () => {
  it('uses the singular for one person', () => {
    expect(peopleLabel(1)).toBe('1 persona');
    expect(peopleLabel(3)).toBe('3 personas');
    expect(peopleLabel(0)).toBe('0 personas');
  });
});

describe('splitLabel', () => {
  it('describes how many people share an expense', () => {
    expect(splitLabel(3)).toBe('Dividido entre 3');
    expect(splitLabel(1)).toBe('Para 1 persona');
    expect(splitLabel(0)).toBe('Sin dividir');
  });
});

describe('firstName', () => {
  it('takes the first word of a display name', () => {
    expect(firstName('Mateo Pérez')).toBe('Mateo');
    expect(firstName('  Sofía ')).toBe('Sofía');
    expect(firstName('')).toBe('');
  });
});
