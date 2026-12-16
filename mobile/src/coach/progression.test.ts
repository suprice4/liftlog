import type { LastPerformance, LastPerformanceSet } from '@/api/types';
import type { RepRange } from '@/settings/rep-range';
import {
  addOneStep,
  describeProgression,
  PROGRESSION_HINTS,
  suggestForNextSet,
  suggestProgression,
  workingSets,
  type ProgressionKind,
} from './progression';

/**
 * Double progression: add reps inside the range, then add weight and reset to
 * the bottom.
 *
 * The rules are claimed to be "exhaustive and mutually exclusive for any
 * min <= max". That is a strong claim about a chain of `if`s, and the kind
 * that is true when written and quietly false after one edit - so it is
 * checked directly, over every range and every plausible rep count, rather
 * than only at the examples a human would think of.
 */
const RANGE_8_12: RepRange = { min: 8, max: 12 };

function lastSet(
  overrides: Partial<LastPerformanceSet> = {},
): LastPerformanceSet {
  return {
    setNumber: 1,
    weight: 80,
    reps: 8,
    rpe: null,
    isWarmup: false,
    ...overrides,
  };
}

function lastPerformance(
  sets: LastPerformanceSet[],
  overrides: Partial<LastPerformance> = {},
): LastPerformance {
  const heaviest = sets.filter((set) => !set.isWarmup)[0];
  return {
    sessionId: 'session-0',
    startedAt: '2026-12-01T10:00:00.000Z',
    splitDayName: 'Push',
    sets,
    topSet: { weight: heaviest?.weight ?? 0, reps: heaviest?.reps ?? 0 },
    ...overrides,
  };
}

describe('suggestProgression - the four rules', () => {
  it('adds a step and resets to the bottom at the top of the range', () => {
    const result = suggestProgression({
      lastWeightKg: 80,
      lastReps: 12,
      range: RANGE_8_12,
      unit: 'kg',
    });

    expect(result.kind).toBe('addWeight');
    expect(result.weightKg).toBe(82.5);
    expect(result.targetReps).toBe(8);
  });

  it('also adds weight when last time overshot the top of the range', () => {
    // 14 reps at a 8-12 range: the rule is `>= max`, not `=== max`, because a
    // lifter who did 14 is not owed another rep before the weight moves.
    const result = suggestProgression({
      lastWeightKg: 80,
      lastReps: 14,
      range: RANGE_8_12,
      unit: 'kg',
    });

    expect(result.kind).toBe('addWeight');
    expect(result.targetReps).toBe(8);
  });

  it('asks for the last rep of the range one short of the top', () => {
    const result = suggestProgression({
      lastWeightKg: 80,
      lastReps: 11,
      range: RANGE_8_12,
      unit: 'kg',
    });

    expect(result.kind).toBe('oneMoreRep');
    expect(result.weightKg).toBe(80);
    expect(result.targetReps).toBe(12);
  });

  it('asks for one more rep inside the range', () => {
    const result = suggestProgression({
      lastWeightKg: 80,
      lastReps: 9,
      range: RANGE_8_12,
      unit: 'kg',
    });

    expect(result.kind).toBe('beatLastTime');
    expect(result.weightKg).toBe(80);
    expect(result.targetReps).toBe(10);
  });

  it('holds the weight and aims for the bottom when below the range', () => {
    const result = suggestProgression({
      lastWeightKg: 80,
      lastReps: 5,
      range: RANGE_8_12,
      unit: 'kg',
    });

    expect(result.kind).toBe('aimForMin');
    expect(result.weightKg).toBe(80);
    expect(result.targetReps).toBe(8);
  });

  it('carries the evidence it judged, so the UI can show it', () => {
    const result = suggestProgression({
      lastWeightKg: 60,
      lastReps: 10,
      range: RANGE_8_12,
      unit: 'kg',
    });

    expect(result.lastWeightKg).toBe(60);
    expect(result.lastReps).toBe(10);
    expect(result.range).toEqual(RANGE_8_12);
  });
});

describe('suggestProgression - the boundary between beatLastTime and oneMoreRep', () => {
  // The seam most likely to be broken by an edit: `max - 1` is a special case
  // sitting between "inside the range" and "at the top".
  it.each([
    [8, 'beatLastTime', 9],
    [9, 'beatLastTime', 10],
    [10, 'beatLastTime', 11],
    [11, 'oneMoreRep', 12],
    [12, 'addWeight', 8],
  ] as const)(
    '%i reps in an 8-12 range gives %s targeting %i',
    (reps, kind, target) => {
      const result = suggestProgression({
        lastWeightKg: 80,
        lastReps: reps,
        range: RANGE_8_12,
        unit: 'kg',
      });

      expect(result.kind).toBe(kind);
      expect(result.targetReps).toBe(target);
    },
  );
});

describe('suggestProgression - a single-number range', () => {
  // With min === max, `max - 1 < min`, so only the first and last rules can
  // fire. The module claims this; a 5x5 user depends on it.
  const FIVES: RepRange = { min: 5, max: 5 };

  it('adds weight on hitting the number', () => {
    const result = suggestProgression({
      lastWeightKg: 100,
      lastReps: 5,
      range: FIVES,
      unit: 'kg',
    });

    expect(result.kind).toBe('addWeight');
    expect(result.weightKg).toBe(102.5);
    expect(result.targetReps).toBe(5);
  });

  it('holds the weight and re-aims when short of it', () => {
    const result = suggestProgression({
      lastWeightKg: 100,
      lastReps: 4,
      range: FIVES,
      unit: 'kg',
    });

    // Not `oneMoreRep`: that rule needs `reps === max - 1`, which is 4 here,
    // so it WOULD fire. This pins which of the two the chain reaches first.
    expect(result.kind).toBe('oneMoreRep');
    expect(result.targetReps).toBe(5);
  });
});

describe('suggestProgression - exhaustive over ranges and reps', () => {
  const KINDS: ProgressionKind[] = [
    'addWeight',
    'oneMoreRep',
    'beatLastTime',
    'aimForMin',
  ];

  it('always returns exactly one known kind, for every range and rep count', () => {
    for (let min = 1; min <= 12; min++) {
      for (let max = min; max <= 20; max++) {
        for (let reps = 0; reps <= 25; reps++) {
          const result = suggestProgression({
            lastWeightKg: 80,
            lastReps: reps,
            range: { min, max },
            unit: 'kg',
          });

          expect(KINDS).toContain(result.kind);
        }
      }
    }
  });

  it('never suggests a target below the bottom of the range', () => {
    for (let min = 1; min <= 12; min++) {
      for (let max = min; max <= 20; max++) {
        for (let reps = 0; reps <= 25; reps++) {
          const result = suggestProgression({
            lastWeightKg: 80,
            lastReps: reps,
            range: { min, max },
            unit: 'kg',
          });

          expect(result.targetReps).toBeGreaterThanOrEqual(min);
        }
      }
    }
  });

  it('only ever changes the weight upwards, and only for addWeight', () => {
    for (let min = 1; min <= 12; min++) {
      for (let max = min; max <= 20; max++) {
        for (let reps = 0; reps <= 25; reps++) {
          const result = suggestProgression({
            lastWeightKg: 80,
            lastReps: reps,
            range: { min, max },
            unit: 'kg',
          });

          if (result.kind === 'addWeight') {
            expect(result.weightKg).toBeGreaterThan(80);
          } else {
            expect(result.weightKg).toBe(80);
          }
        }
      }
    }
  });
});

describe('addOneStep', () => {
  it('adds 2.5 kg for a metric lifter', () => {
    expect(addOneStep(80, 'kg')).toBe(82.5);
  });

  it('adds 5 lb for a pounds lifter, not 2.5 kg', () => {
    // 100 lb -> 105 lb. A 2.5 kg bump would read as 105.5 lb and be
    // unloadable on a pound-plate rack.
    const hundredPoundsInKg = 100 / 2.20462;
    const stepped = addOneStep(hundredPoundsInKg, 'lb');

    expect(stepped * 2.20462).toBeCloseTo(105, 1);
  });

  it('snaps onto the step grid rather than adding an offset', () => {
    // Users load plates, not offsets: 61.2 kg should suggest 62.5, not 63.7.
    expect(addOneStep(61.2, 'kg')).toBe(62.5);
  });

  it('is monotonic, so a heavier last time never suggests less', () => {
    let previous = 0;
    for (let kg = 20; kg <= 200; kg += 1.25) {
      const stepped = addOneStep(kg, 'kg');
      expect(stepped).toBeGreaterThanOrEqual(previous);
      previous = stepped;
    }
  });
});

describe('workingSets', () => {
  it('drops warm-ups, which are not attempts at the range', () => {
    const performance = lastPerformance([
      lastSet({ setNumber: 1, isWarmup: true, weight: 40 }),
      lastSet({ setNumber: 2, weight: 80, reps: 8 }),
      lastSet({ setNumber: 3, weight: 80, reps: 7 }),
    ]);

    expect(workingSets(performance).map((set) => set.setNumber)).toEqual([
      2, 3,
    ]);
  });

  it('preserves order', () => {
    const performance = lastPerformance([
      lastSet({ setNumber: 1, reps: 10 }),
      lastSet({ setNumber: 2, reps: 9 }),
      lastSet({ setNumber: 3, reps: 8 }),
    ]);

    expect(workingSets(performance).map((set) => set.reps)).toEqual([10, 9, 8]);
  });
});

describe('suggestForNextSet', () => {
  const performance = lastPerformance([
    lastSet({ setNumber: 1, isWarmup: true, weight: 40, reps: 10 }),
    lastSet({ setNumber: 2, weight: 80, reps: 8 }),
    lastSet({ setNumber: 3, weight: 80, reps: 8 }),
    lastSet({ setNumber: 4, weight: 80, reps: 7 }),
  ]);

  it('compares set k against last time working set k, not against set 1', () => {
    // This is the whole reason the module exists in this shape. Fatigue means
    // 8, 8, 7 - comparing the third set against the first would demand a rep
    // nobody hits, and the app would only ever ask for more.
    const third = suggestForNextSet({
      lastPerformance: performance,
      workingSetsSoFar: 2,
      range: RANGE_8_12,
      unit: 'kg',
    });

    expect(third?.lastReps).toBe(7);
    expect(third?.targetReps).toBe(8);
  });

  it('indexes working sets, skipping last time warm-ups', () => {
    const first = suggestForNextSet({
      lastPerformance: performance,
      workingSetsSoFar: 0,
      range: RANGE_8_12,
      unit: 'kg',
    });

    // The warm-up at 40 kg is set 1 of the session but not working set 1.
    expect(first?.lastWeightKg).toBe(80);
    expect(first?.lastReps).toBe(8);
  });

  it('returns null past the end of last time sets', () => {
    // A longer session than last time: the honest answer is no reference.
    expect(
      suggestForNextSet({
        lastPerformance: performance,
        workingSetsSoFar: 3,
        range: RANGE_8_12,
        unit: 'kg',
      }),
    ).toBeNull();
  });

  it('returns null with no last performance at all', () => {
    expect(
      suggestForNextSet({
        lastPerformance: null,
        workingSetsSoFar: 0,
        range: RANGE_8_12,
        unit: 'kg',
      }),
    ).toBeNull();
  });

  it('returns null when last time was warm-ups only', () => {
    const warmupsOnly = lastPerformance([
      lastSet({ setNumber: 1, isWarmup: true }),
      lastSet({ setNumber: 2, isWarmup: true }),
    ]);

    expect(
      suggestForNextSet({
        lastPerformance: warmupsOnly,
        workingSetsSoFar: 0,
        range: RANGE_8_12,
        unit: 'kg',
      }),
    ).toBeNull();
  });
});

describe('describeProgression', () => {
  it('puts last time numbers first, then the suggestion', () => {
    const suggestion = suggestProgression({
      lastWeightKg: 50,
      lastReps: 5,
      range: RANGE_8_12,
      unit: 'kg',
    });

    expect(describeProgression(suggestion, 'kg')).toBe(
      'Last: 50 kg × 5 → aim 8',
    );
  });

  it('names the new weight when the weight moves', () => {
    const suggestion = suggestProgression({
      lastWeightKg: 50,
      lastReps: 12,
      range: RANGE_8_12,
      unit: 'kg',
    });

    expect(describeProgression(suggestion, 'kg')).toBe(
      'Last: 50 kg × 12 → try 52.5 kg × 8',
    );
  });

  it('describes in the display unit', () => {
    const suggestion = suggestProgression({
      lastWeightKg: 100 / 2.20462,
      lastReps: 9,
      range: RANGE_8_12,
      unit: 'lb',
    });

    expect(describeProgression(suggestion, 'lb')).toBe(
      'Last: 100 lb × 9 → aim 10',
    );
  });
});

describe('PROGRESSION_HINTS', () => {
  it('has a line for every kind, so no state renders blank', () => {
    const kinds: ProgressionKind[] = [
      'addWeight',
      'oneMoreRep',
      'beatLastTime',
      'aimForMin',
    ];

    for (const kind of kinds) {
      expect(PROGRESSION_HINTS[kind]).toEqual(expect.any(String));
      expect(PROGRESSION_HINTS[kind].length).toBeGreaterThan(0);
    }
  });
});
