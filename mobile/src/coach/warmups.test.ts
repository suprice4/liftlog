import type {
  Equipment,
  MuscleGroup,
  SessionDetail,
  SessionSet,
} from '@/api/types';
import {
  BAR_WEIGHT,
  barWeightKg,
  describeWarmup,
  isFirstForMuscleGroup,
  muscleGroupsWorked,
  roundToStep,
  suggestWarmups,
  visibleWarmups,
} from './warmups';

/**
 * Warm-up suggestions.
 *
 * The module's own header calls these rules "opinions, and they should be
 * auditable". These tests are the audit: each rule is pinned by name, so
 * changing an opinion means changing a test that says what the old opinion
 * was, rather than silently shipping a different one.
 */
function set(overrides: Partial<SessionSet> = {}): SessionSet {
  return {
    id: 'set-1',
    setNumber: 1,
    weight: 80,
    reps: 8,
    rpe: null,
    isWarmup: false,
    ...overrides,
  };
}

function sessionWith(
  entries: { muscleGroup: MuscleGroup; sets: SessionSet[] }[],
): SessionDetail {
  return {
    id: 'session-1',
    startedAt: '2026-12-03T10:00:00.000Z',
    endedAt: null,
    durationSeconds: null,
    splitName: 'PPL',
    splitDayName: 'Push',
    exerciseCount: entries.length,
    workingSetCount: 0,
    totalVolumeKg: 0,
    splitDayId: 'day-1',
    notes: null,
    exercises: entries.map((entry, index) => ({
      exercise: {
        id: `ex-${index}`,
        name: `Exercise ${index}`,
        muscleGroup: entry.muscleGroup,
        equipment: 'BARBELL',
        isCustom: false,
      },
      sets: entry.sets,
    })),
  } as unknown as SessionDetail;
}

const base = {
  workingWeightKg: 100,
  equipment: 'BARBELL' as Equipment,
  firstForMuscleGroup: true,
  unit: 'kg' as const,
};

describe('rule 2 - how many warm-ups', () => {
  it('gives two for the first exercise of a muscle group', () => {
    const warmups = suggestWarmups(base);

    expect(warmups.map((w) => w.percent)).toEqual([0.5, 0.875]);
    expect(warmups.map((w) => w.weightKg)).toEqual([50, 87.5]);
  });

  it('gives only the heavy single once the group has been worked', () => {
    // The general warm-up is per muscle group: by the time you reach incline
    // bench your chest is warm. The potentiation single is per movement, so
    // it still earns its place.
    const warmups = suggestWarmups({ ...base, firstForMuscleGroup: false });

    expect(warmups.map((w) => w.percent)).toEqual([0.875]);
  });

  it('keeps the suggestions in the order they should be performed', () => {
    const warmups = suggestWarmups(base);

    expect(warmups[0]?.weightKg).toBeLessThan(warmups[1]?.weightKg ?? 0);
  });

  it('labels the light set as a rep range and the single as one', () => {
    const warmups = suggestWarmups(base);

    expect(warmups[0]?.repsLabel).toBe('4–6');
    expect(warmups[0]?.reps).toBe(5);
    expect(warmups[1]?.repsLabel).toBe('1');
    expect(warmups[1]?.reps).toBe(1);
  });

  it('gives each suggestion a key stable across calls', () => {
    expect(suggestWarmups(base).map((w) => w.key)).toEqual(
      suggestWarmups(base).map((w) => w.key),
    );
  });
});

describe('rule 6 - bodyweight gets none', () => {
  it('returns nothing for a bodyweight exercise', () => {
    expect(suggestWarmups({ ...base, equipment: 'BODYWEIGHT' })).toEqual([]);
  });
});

describe('rule 1 - no reference, no warm-ups', () => {
  it.each([0, -5])('returns nothing for a working weight of %i', (weight) => {
    expect(suggestWarmups({ ...base, workingWeightKg: weight })).toEqual([]);
  });
});

describe('rule 4 - barbell lifts never go below the bar', () => {
  it('floors a light barbell warm-up at the empty bar', () => {
    // 50% of 35 kg is 17.5 kg, which does not exist on a barbell.
    const warmups = suggestWarmups({ ...base, workingWeightKg: 35 });

    expect(warmups[0]?.weightKg).toBe(20);
  });

  it('does not floor a dumbbell lift, which has no bar', () => {
    const warmups = suggestWarmups({
      ...base,
      equipment: 'DUMBBELL',
      workingWeightKg: 20,
    });

    expect(warmups[0]?.weightKg).toBe(10);
  });

  it('does not floor a machine, whose carriage weight is unknowable', () => {
    const warmups = suggestWarmups({
      ...base,
      equipment: 'MACHINE',
      workingWeightKg: 30,
    });

    expect(warmups[0]?.weightKg).toBe(15);
  });
});

describe('rule 5 - drop anything at or above the working weight', () => {
  it('drops a floored warm-up that has reached the working weight', () => {
    // A 22.5 kg barbell bench: 50% floors to the 20 kg bar, and 87.5% also
    // floors to 20. Both are below 22.5, so both survive - but at the bar
    // itself nothing can.
    const atTheBar = suggestWarmups({ ...base, workingWeightKg: 20 });

    expect(atTheBar).toEqual([]);
  });

  it('drops warm-ups for a working weight below the bar', () => {
    const belowTheBar = suggestWarmups({ ...base, workingWeightKg: 15 });

    expect(belowTheBar).toEqual([]);
  });

  it('keeps a warm-up that is genuinely lighter', () => {
    const warmups = suggestWarmups({ ...base, workingWeightKg: 60 });

    for (const warmup of warmups) {
      expect(warmup.weightKg).toBeGreaterThan(0);
      expect(warmup.weightKg).toBeLessThan(60);
    }
  });

  it('never suggests a warm-up at or above the working weight, at any weight', () => {
    for (let kg = 1; kg <= 300; kg += 0.5) {
      for (const equipment of [
        'BARBELL',
        'DUMBBELL',
        'MACHINE',
        'CABLE',
      ] as Equipment[]) {
        for (const unit of ['kg', 'lb'] as const) {
          const warmups = suggestWarmups({
            workingWeightKg: kg,
            equipment,
            firstForMuscleGroup: true,
            unit,
          });

          for (const warmup of warmups) {
            expect(warmup.weightKg).toBeGreaterThan(0);
            expect(warmup.weightKg).toBeLessThan(kg);
          }
        }
      }
    }
  });
});

describe('rule 3 - round to something loadable', () => {
  it('rounds to 2.5 kg for a metric lifter', () => {
    const warmups = suggestWarmups({ ...base, workingWeightKg: 103 });

    for (const warmup of warmups) {
      expect(warmup.weightKg * 2).toBeCloseTo(
        Math.round(warmup.weightKg * 2),
        6,
      );
    }
  });

  it('rounds to 5 lb for a pounds lifter, in pounds', () => {
    // 225 lb working: 50% is 112.5 lb, which must land on a 5 lb boundary.
    const twoTwentyFive = 225 / 2.20462;
    const warmups = suggestWarmups({
      ...base,
      workingWeightKg: twoTwentyFive,
      unit: 'lb',
    });

    for (const warmup of warmups) {
      const lb = warmup.weightKg * 2.20462;
      expect(Math.round(lb / 5) * 5).toBeCloseTo(lb, 1);
    }
  });
});

describe('roundToStep', () => {
  // The grid is 2.5 kg, so these snap to the nearer of 50 / 52.5 / 55.
  it.each([
    [51.3, 52.5],
    [51.2, 50],
    [52.4, 52.5],
    [53.8, 55],
    [100, 100],
  ])('snaps %p kg onto the 2.5 kg grid as %p', (input, expected) => {
    expect(roundToStep(input, 'kg')).toBeCloseTo(expected, 2);
  });

  it('is idempotent - rounding a rounded weight changes nothing', () => {
    for (let kg = 1; kg <= 200; kg += 1.3) {
      const once = roundToStep(kg, 'kg');
      expect(roundToStep(once, 'kg')).toBeCloseTo(once, 6);
    }
  });
});

describe('barWeightKg', () => {
  it('is 20 kg for a metric lifter', () => {
    expect(barWeightKg('kg')).toBe(20);
  });

  it('is 45 lb for a pounds lifter, which is not 20 kg', () => {
    // A US bar is 45 lb (20.4 kg) and a metric bar is 20 kg. Each gym has one
    // of them, so these are not conversions of each other.
    expect(barWeightKg('lb') * 2.20462).toBeCloseTo(45, 1);
    expect(barWeightKg('lb')).not.toBe(barWeightKg('kg'));
    expect(BAR_WEIGHT).toEqual({ kg: 20, lb: 45 });
  });
});

describe('muscleGroupsWorked', () => {
  it('counts a group with a working set', () => {
    const session = sessionWith([{ muscleGroup: 'CHEST', sets: [set()] }]);

    expect([...muscleGroupsWorked(session)]).toEqual(['CHEST']);
  });

  it('does not count a group that has only been warmed up', () => {
    // A muscle group you have only warmed up is not worked: you have done no
    // work on it yet.
    const session = sessionWith([
      { muscleGroup: 'CHEST', sets: [set({ isWarmup: true })] },
    ]);

    expect([...muscleGroupsWorked(session)]).toEqual([]);
  });

  it('does not count an exercise with no sets at all', () => {
    const session = sessionWith([{ muscleGroup: 'CHEST', sets: [] }]);

    expect([...muscleGroupsWorked(session)]).toEqual([]);
  });

  it('de-duplicates two exercises in the same group', () => {
    const session = sessionWith([
      { muscleGroup: 'CHEST', sets: [set()] },
      { muscleGroup: 'CHEST', sets: [set({ id: 'b' })] },
    ]);

    expect([...muscleGroupsWorked(session)]).toEqual(['CHEST']);
  });
});

describe('isFirstForMuscleGroup - the worked example', () => {
  it('gives full, full, single for fly -> shoulder press -> incline', () => {
    // The example from the task. The first two open their own group; the
    // third finds chest already worked.
    const empty = sessionWith([]);
    expect(isFirstForMuscleGroup(empty, 'CHEST')).toBe(true);

    const afterFly = sessionWith([{ muscleGroup: 'CHEST', sets: [set()] }]);
    expect(isFirstForMuscleGroup(afterFly, 'SHOULDERS')).toBe(true);
    expect(isFirstForMuscleGroup(afterFly, 'CHEST')).toBe(false);
  });

  it('still says first when the earlier chest work was only a warm-up', () => {
    const warmedOnly = sessionWith([
      { muscleGroup: 'CHEST', sets: [set({ isWarmup: true })] },
    ]);

    expect(isFirstForMuscleGroup(warmedOnly, 'CHEST')).toBe(true);
  });
});

describe('visibleWarmups', () => {
  const suggestions = suggestWarmups(base);

  it('shows everything when nothing is logged or dismissed', () => {
    expect(
      visibleWarmups({
        suggestions,
        setsThisExercise: [],
        dismissedKeys: [],
      }),
    ).toHaveLength(2);
  });

  it('hides all of them once a working set is logged', () => {
    expect(
      visibleWarmups({
        suggestions,
        setsThisExercise: [set({ isWarmup: false })],
        dismissedKeys: [],
      }),
    ).toEqual([]);
  });

  it('hides one that has been logged, matched on weight', () => {
    const remaining = visibleWarmups({
      suggestions,
      setsThisExercise: [set({ isWarmup: true, weight: 50 })],
      dismissedKeys: [],
    });

    expect(remaining.map((w) => w.weightKg)).toEqual([87.5]);
  });

  it('hides one that has been dismissed', () => {
    const remaining = visibleWarmups({
      suggestions,
      setsThisExercise: [],
      dismissedKeys: ['warmup-0.5'],
    });

    expect(remaining.map((w) => w.percent)).toEqual([0.875]);
  });

  it('is unaffected by a warm-up logged at an unrelated weight', () => {
    expect(
      visibleWarmups({
        suggestions,
        setsThisExercise: [set({ isWarmup: true, weight: 42.5 })],
        dismissedKeys: [],
      }),
    ).toHaveLength(2);
  });
});

describe('describeWarmup', () => {
  it('reads as weight by rep range', () => {
    const warmups = suggestWarmups(base);

    expect(describeWarmup(warmups[0]!, 'kg')).toBe('50 kg × 4–6');
    expect(describeWarmup(warmups[1]!, 'kg')).toBe('87.5 kg × 1');
  });
});
