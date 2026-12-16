import type {
  LastPerformance,
  LastPerformanceSet,
  SessionDetail,
  SessionSet,
} from '@/api/types';
import { DEFAULT_REP_RANGE } from '@/settings/rep-range';
import type { WorkoutCard } from '@/workout/cards';
import { coachForCard, rangeForCard, warmupTargetWeightKg } from './coach';

/**
 * Where the two rule sets meet.
 *
 * The claim this file exists to pin: warm-ups ramp towards the *suggestion*
 * for working set 1, not towards last time's weight. If the coach says to add
 * weight, a warm-up single computed from last time's weight is a warm-up for a
 * set the lifter is not doing - and that is the kind of off-by-one-session bug
 * that would never show up in either rule module tested alone.
 */
function workoutCard(overrides: Partial<WorkoutCard> = {}): WorkoutCard {
  return {
    exerciseId: 'bench',
    exercise: {
      id: 'bench',
      name: 'Bench Press',
      muscleGroup: 'CHEST',
      equipment: 'BARBELL',
      isCustom: false,
    },
    target: null,
    sets: [],
    workingSetCount: 0,
    isDone: false,
    isPlaceholder: true,
    ...overrides,
  } as WorkoutCard;
}

function lastSet(overrides: Partial<LastPerformanceSet> = {}) {
  return {
    id: 'set-1',
    setNumber: 1,
    weight: 100,
    reps: 8,
    rpe: null,
    isWarmup: false,
    ...overrides,
  } as LastPerformanceSet;
}

function lastPerformance(sets: LastPerformanceSet[]): LastPerformance {
  const heaviest = sets.filter((set) => !set.isWarmup)[0];
  return {
    sessionId: 'session-0',
    startedAt: '2026-12-01T10:00:00.000Z',
    splitDayName: 'Push',
    sets,
    topSet: { weight: heaviest?.weight ?? 0, reps: heaviest?.reps ?? 0 },
  };
}

function emptySession(): SessionDetail {
  return {
    id: 'session-1',
    startedAt: '2026-12-03T10:00:00.000Z',
    endedAt: null,
    durationSeconds: null,
    splitName: 'PPL',
    splitDayName: 'Push',
    exerciseCount: 0,
    workingSetCount: 0,
    totalVolumeKg: 0,
    splitDayId: 'day-1',
    notes: null,
    exercises: [],
  } as unknown as SessionDetail;
}

const advice = {
  session: emptySession(),
  defaultRange: DEFAULT_REP_RANGE,
  unit: 'kg' as const,
  warmupsEnabled: true,
  dismissedWarmupKeys: [] as readonly string[],
};

describe('rangeForCard', () => {
  it('prefers the plan range, because the user wrote it for this day', () => {
    const card = workoutCard({
      target: { sets: 3, repsMin: 3, repsMax: 5 },
    });

    expect(rangeForCard(card, DEFAULT_REP_RANGE)).toEqual({
      range: { min: 3, max: 5 },
      rangeSource: 'plan',
    });
  });

  it('falls back to the setting for an unplanned exercise', () => {
    expect(rangeForCard(workoutCard(), { min: 6, max: 10 })).toEqual({
      range: { min: 6, max: 10 },
      rangeSource: 'setting',
    });
  });
});

describe('warmupTargetWeightKg', () => {
  it('ramps towards the new weight when the coach says to add weight', () => {
    // Last time: 100 kg x 12, the top of 8-12. The suggestion is 102.5, so
    // that is what the warm-ups must ramp to - not 100.
    const result = warmupTargetWeightKg({
      lastPerformance: lastPerformance([lastSet({ weight: 100, reps: 12 })]),
      range: DEFAULT_REP_RANGE,
      unit: 'kg',
    });

    expect(result).toBe(102.5);
  });

  it('ramps towards last time weight when the weight is not moving', () => {
    const result = warmupTargetWeightKg({
      lastPerformance: lastPerformance([lastSet({ weight: 100, reps: 9 })]),
      range: DEFAULT_REP_RANGE,
      unit: 'kg',
    });

    expect(result).toBe(100);
  });

  it('always uses working set 1, whatever has been logged since', () => {
    // The warm-ups precede set 1, so a later, lighter set must not drag the
    // ramp down.
    const result = warmupTargetWeightKg({
      lastPerformance: lastPerformance([
        lastSet({ setNumber: 1, weight: 100, reps: 9 }),
        lastSet({ setNumber: 2, weight: 60, reps: 9 }),
      ]),
      range: DEFAULT_REP_RANGE,
      unit: 'kg',
    });

    expect(result).toBe(100);
  });

  it('skips last time warm-ups when picking set 1', () => {
    const result = warmupTargetWeightKg({
      lastPerformance: lastPerformance([
        lastSet({ setNumber: 1, weight: 40, reps: 10, isWarmup: true }),
        lastSet({ setNumber: 2, weight: 100, reps: 9 }),
      ]),
      range: DEFAULT_REP_RANGE,
      unit: 'kg',
    });

    expect(result).toBe(100);
  });

  it('is null with no reference, which is what suppresses warm-ups', () => {
    expect(
      warmupTargetWeightKg({
        lastPerformance: null,
        range: DEFAULT_REP_RANGE,
        unit: 'kg',
      }),
    ).toBeNull();
  });

  it('is null when last time was warm-ups only', () => {
    expect(
      warmupTargetWeightKg({
        lastPerformance: lastPerformance([lastSet({ isWarmup: true })]),
        range: DEFAULT_REP_RANGE,
        unit: 'kg',
      }),
    ).toBeNull();
  });
});

describe('coachForCard', () => {
  it('ramps warm-ups to the suggested weight, not last time weight', () => {
    // The integration this module exists for: 100 x 12 suggests 102.5, so
    // both warm-ups are percentages of 102.5 rather than of 100 -
    //   50%    of 102.5 = 51.25 -> 52.5 on the 2.5 kg grid (not 50)
    //   87.5%  of 102.5 = 89.69 -> 90                     (not 87.5)
    // Both differ from the last-time-derived values, which is exactly the
    // off-by-one-session bug this module prevents.
    const result = coachForCard({
      ...advice,
      card: workoutCard(),
      lastPerformance: lastPerformance([lastSet({ weight: 100, reps: 12 })]),
    });

    expect(result.next?.kind).toBe('addWeight');
    expect(result.next?.weightKg).toBe(102.5);
    expect(result.warmups.map((w) => w.weightKg)).toEqual([52.5, 90]);
  });

  it('reports the plan range and where it came from', () => {
    const result = coachForCard({
      ...advice,
      card: workoutCard({ target: { sets: 3, repsMin: 3, repsMax: 5 } }),
      lastPerformance: lastPerformance([lastSet({ weight: 100, reps: 5 })]),
    });

    expect(result.range).toEqual({ min: 3, max: 5 });
    expect(result.rangeSource).toBe('plan');
  });

  it('returns no warm-ups when the setting is off, but still progresses', () => {
    const result = coachForCard({
      ...advice,
      warmupsEnabled: false,
      card: workoutCard(),
      lastPerformance: lastPerformance([lastSet({ weight: 100, reps: 9 })]),
    });

    expect(result.warmups).toEqual([]);
    expect(result.next?.kind).toBe('beatLastTime');
  });

  it('returns nothing at all for a lift with no history', () => {
    const result = coachForCard({
      ...advice,
      card: workoutCard(),
      lastPerformance: null,
    });

    expect(result.next).toBeNull();
    expect(result.warmups).toEqual([]);
    // The range is still reported: the UI shows it even with no suggestion.
    expect(result.range).toEqual(DEFAULT_REP_RANGE);
  });

  it('advances the suggestion as sets are logged this session', () => {
    const history = lastPerformance([
      lastSet({ setNumber: 1, weight: 100, reps: 9 }),
      lastSet({ setNumber: 2, weight: 100, reps: 8 }),
    ]);

    const second = coachForCard({
      ...advice,
      card: workoutCard({ workingSetCount: 1 }),
      lastPerformance: history,
    });

    expect(second.next?.lastReps).toBe(8);
    expect(second.next?.targetReps).toBe(9);
  });

  it('hides warm-ups once a working set is in', () => {
    const logged: SessionSet = {
      id: 's1',
      setNumber: 1,
      weight: 100,
      reps: 9,
      rpe: null,
      isWarmup: false,
    };

    const result = coachForCard({
      ...advice,
      card: workoutCard({ sets: [logged], workingSetCount: 1 }),
      lastPerformance: lastPerformance([lastSet({ weight: 100, reps: 9 })]),
    });

    expect(result.warmups).toEqual([]);
  });

  it('respects a dismissed warm-up key', () => {
    const result = coachForCard({
      ...advice,
      dismissedWarmupKeys: ['warmup-0.5'],
      card: workoutCard(),
      lastPerformance: lastPerformance([lastSet({ weight: 100, reps: 9 })]),
    });

    expect(result.warmups.map((w) => w.percent)).toEqual([0.875]);
  });
});
