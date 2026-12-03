import type { LastPerformance } from '@/api/types';
import {
  formatGroups,
  formatRelativeDay,
  formatSetLine,
  groupByWeight,
  summariseLastTime,
} from './last-time';

function lp(
  sets: { weight: number; reps: number; isWarmup?: boolean }[],
  overrides: Partial<LastPerformance> = {},
): LastPerformance {
  return {
    sessionId: 'session-1',
    startedAt: '2026-11-28T17:00:00.000Z',
    splitDayName: 'Push',
    sets: sets.map((item, index) => ({
      setNumber: index + 1,
      weight: item.weight,
      reps: item.reps,
      rpe: null,
      isWarmup: item.isWarmup ?? false,
    })),
    topSet: { weight: 80, reps: 8 },
    ...overrides,
  };
}

describe('groupByWeight', () => {
  it('collapses consecutive sets at the same weight', () => {
    const groups = groupByWeight(
      lp([
        { weight: 80, reps: 8 },
        { weight: 80, reps: 8 },
        { weight: 80, reps: 7 },
      ]).sets,
    );
    expect(groups).toEqual([{ weightKg: 80, reps: [8, 8, 7] }]);
  });

  it('starts a new group when the weight changes', () => {
    const groups = groupByWeight(
      lp([
        { weight: 60, reps: 10 },
        { weight: 80, reps: 8 },
        { weight: 80, reps: 6 },
      ]).sets,
    );
    expect(groups).toHaveLength(2);
  });

  it('does not merge non-adjacent sets at the same weight', () => {
    // 80, 85, 80 is three groups: the order is the story.
    const groups = groupByWeight(
      lp([
        { weight: 80, reps: 8 },
        { weight: 85, reps: 5 },
        { weight: 80, reps: 8 },
      ]).sets,
    );
    expect(groups.map((group) => group.weightKg)).toEqual([80, 85, 80]);
  });
});

describe('formatGroups', () => {
  it('reads the way a lifter says it', () => {
    expect(formatGroups([{ weightKg: 80, reps: [8, 8, 7] }], 'kg')).toBe(
      '80 × 8, 8, 7',
    );
  });

  it('joins groups with a separator', () => {
    expect(
      formatGroups(
        [
          { weightKg: 60, reps: [10] },
          { weightKg: 80, reps: [8, 8] },
        ],
        'kg',
      ),
    ).toBe('60 × 10 · 80 × 8, 8');
  });

  it('converts to the display unit', () => {
    expect(formatGroups([{ weightKg: 100, reps: [5] }], 'lb')).toBe(
      '220.5 × 5',
    );
  });

  it('says so when there is nothing but warm-ups', () => {
    expect(formatGroups([], 'kg')).toBe('Warm-ups only');
  });
});

describe('summariseLastTime', () => {
  const now = new Date('2026-12-03T09:00:00.000Z');

  it('returns null for a first time', () => {
    expect(summariseLastTime(null, 'kg', now)).toBeNull();
  });

  it('uses only working sets in the headline', () => {
    const summary = summariseLastTime(
      lp([
        { weight: 40, reps: 10, isWarmup: true },
        { weight: 80, reps: 8 },
      ]),
      'kg',
      now,
    );
    expect(summary?.headline).toBe('80 × 8');
  });

  it('hands the warm-ups back separately for the collapsed row', () => {
    const summary = summariseLastTime(
      lp([
        { weight: 20, reps: 10, isWarmup: true },
        { weight: 40, reps: 8, isWarmup: true },
        { weight: 80, reps: 8 },
      ]),
      'kg',
      now,
    );
    expect(summary?.warmups).toHaveLength(2);
  });

  it('passes the top set from the server through unchanged', () => {
    const summary = summariseLastTime(lp([{ weight: 80, reps: 8 }]), 'kg', now);
    expect(summary?.topSet).toEqual({ weight: 80, reps: 8 });
  });
});

describe('formatRelativeDay', () => {
  /**
   * These build dates with the local-time constructor rather than ISO strings.
   * The function compares *calendar days in the device's own timezone*, which
   * is the right behaviour - "Yesterday" has to mean yesterday where the user
   * is - but it makes a test written with Z-suffixed strings pass or fail
   * depending on the machine's timezone. `new Date(y, m, d, h)` is local by
   * definition, so these hold anywhere.
   */
  const local = (
    year: number,
    month: number,
    day: number,
    hour: number,
  ): Date => new Date(year, month - 1, day, hour);

  it('calls the same calendar day today, whatever the hour', () => {
    expect(
      formatRelativeDay(
        local(2026, 12, 3, 5).toISOString(),
        local(2026, 12, 3, 23),
      ),
    ).toBe('Today');
  });

  it('calls the previous calendar day yesterday, not "23 hours ago"', () => {
    expect(
      formatRelativeDay(
        local(2026, 12, 2, 23).toISOString(),
        local(2026, 12, 3, 7),
      ),
    ).toBe('Yesterday');
  });

  it('counts days inside the week', () => {
    expect(
      formatRelativeDay(
        local(2026, 11, 30, 10).toISOString(),
        local(2026, 12, 3, 10),
      ),
    ).toBe('3 days ago');
  });

  it('falls back to a weekday and date past a week', () => {
    const formatted = formatRelativeDay(
      local(2026, 11, 20, 10).toISOString(),
      local(2026, 12, 3, 10),
    );
    expect(formatted).toMatch(/Nov/);
  });

  it('returns an empty string for an unparseable date', () => {
    expect(formatRelativeDay('not a date')).toBe('');
  });
});

describe('formatSetLine', () => {
  it('shows weight and reps', () => {
    expect(formatSetLine({ weight: 80, reps: 8, rpe: null }, 'kg')).toBe(
      '80 × 8',
    );
  });

  it('appends an RPE when there is one', () => {
    expect(formatSetLine({ weight: 80, reps: 8, rpe: 8.5 }, 'kg')).toBe(
      '80 × 8 @ 8.5',
    );
  });
});
