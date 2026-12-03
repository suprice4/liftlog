import type { SessionSummary } from '@/api/types';
import {
  describeSessionPlan,
  formatRowDate,
  formatTimeRange,
  groupSessionsByMonth,
  monthTitle,
  pluralise,
} from './sections';

/**
 * Dates are built with the **local** constructor, never from a Z-suffixed
 * string, because the grouping is by local calendar month: a UTC string would
 * make these tests pass in London and fail in Manila (or the reverse) for a
 * session logged near midnight. The ISO string handed to the functions is
 * therefore `toISOString()` of a locally-constructed date, which is exactly
 * what the API round trip produces.
 */
function local(year: number, month: number, day: number, hour = 12): string {
  return new Date(year, month - 1, day, hour).toISOString();
}

function session(startedAt: string, overrides: Partial<SessionSummary> = {}) {
  return {
    id: `s-${startedAt}`,
    startedAt,
    endedAt: startedAt,
    durationSeconds: 3600,
    splitName: 'PPL',
    splitDayName: 'Push',
    exerciseCount: 4,
    workingSetCount: 12,
    totalVolumeKg: 4120,
    ...overrides,
  } as SessionSummary;
}

describe('groupSessionsByMonth', () => {
  it('returns nothing for an empty list', () => {
    expect(groupSessionsByMonth([])).toEqual([]);
  });

  it('groups consecutive sessions of the same month', () => {
    const sections = groupSessionsByMonth([
      session(local(2026, 12, 2)),
      session(local(2026, 12, 1)),
      session(local(2026, 11, 28)),
    ]);

    expect(sections).toHaveLength(2);
    expect(sections[0]?.data).toHaveLength(2);
    expect(sections[1]?.data).toHaveLength(1);
  });

  it('counts the workouts in each section header', () => {
    const sections = groupSessionsByMonth([
      session(local(2026, 12, 2)),
      session(local(2026, 12, 1)),
      session(local(2026, 11, 28)),
    ]);

    expect(sections[0]?.subtitle).toBe('2 workouts');
    expect(sections[1]?.subtitle).toBe('1 workout');
  });

  it('preserves the order it was given rather than sorting', () => {
    // The API returns newest first. If it ever stops doing that, this should
    // surface as a visibly wrong screen, not be silently repaired here.
    const sections = groupSessionsByMonth([
      session(local(2026, 11, 1)),
      session(local(2026, 12, 1)),
    ]);

    expect(sections.map((s) => s.data.length)).toEqual([1, 1]);
    expect(sections[0]?.data[0]?.startedAt).toBe(local(2026, 11, 1));
  });

  it('keeps a month that reappears as a separate section', () => {
    // Only possible if the list is out of order; two sections with the same
    // name is the honest rendering of that.
    const sections = groupSessionsByMonth([
      session(local(2026, 12, 2)),
      session(local(2026, 11, 28)),
      session(local(2026, 12, 1)),
    ]);

    expect(sections).toHaveLength(3);
  });

  it('does not mutate the sessions it was given', () => {
    const one = session(local(2026, 12, 2));
    const sections = groupSessionsByMonth([one]);

    expect(sections[0]?.data[0]).toBe(one);
  });
});

describe('monthTitle', () => {
  const now = new Date(2026, 11, 3);

  it('drops the year for the current year', () => {
    expect(monthTitle(local(2026, 11, 28), now)).toBe('November');
  });

  it('keeps the year for any other', () => {
    expect(monthTitle(local(2025, 11, 28), now)).toBe('November 2025');
  });

  it('is empty for an unparseable date rather than "Invalid Date"', () => {
    expect(monthTitle('not a date', now)).toBe('');
  });
});

describe('describeSessionPlan', () => {
  it('puts the day first and the split second', () => {
    expect(
      describeSessionPlan({ splitName: 'PPL', splitDayName: 'Push' }),
    ).toBe('Push · PPL');
  });

  it('is "Freestyle" when there is no plan', () => {
    expect(describeSessionPlan({ splitName: null, splitDayName: null })).toBe(
      'Freestyle',
    );
  });

  it('copes with one of the two missing', () => {
    expect(describeSessionPlan({ splitName: 'PPL', splitDayName: null })).toBe(
      'PPL',
    );
  });
});

describe('formatRowDate and formatTimeRange', () => {
  it('shows the weekday and date without the year', () => {
    // 28 November 2026 is a Saturday.
    expect(formatRowDate(local(2026, 11, 28))).toBe('Sat 28 Nov');
  });

  it('shows a range once the session has ended', () => {
    const range = formatTimeRange(
      local(2026, 11, 28, 17),
      local(2026, 11, 28, 18),
    );
    expect(range).toBe('17:00 - 18:00');
  });

  it('shows only the start while a session is running', () => {
    expect(formatTimeRange(local(2026, 11, 28, 17), null)).toBe('17:00');
  });

  it('is empty for junk', () => {
    expect(formatRowDate('nope')).toBe('');
  });
});

describe('pluralise', () => {
  it('is singular for one and plural for everything else', () => {
    expect(pluralise(1, 'workout')).toBe('1 workout');
    expect(pluralise(0, 'workout')).toBe('0 workouts');
    expect(pluralise(14, 'workout')).toBe('14 workouts');
  });
});
