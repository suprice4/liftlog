import type { LastPerformance, SessionSet } from '@/api/types';
import type { ProgressionSuggestion } from '@/coach/progression';
import { DEFAULT_REP_RANGE } from '@/settings/rep-range';
import { nextSetNumber, prefillForNextSet } from './prefill';

function suggestion(
  overrides: Partial<ProgressionSuggestion> = {},
): ProgressionSuggestion {
  return {
    kind: 'beatLastTime',
    weightKg: 80,
    targetReps: 10,
    lastWeightKg: 80,
    lastReps: 9,
    range: DEFAULT_REP_RANGE,
    ...overrides,
  };
}

function set(
  setNumber: number,
  weight: number,
  reps: number,
  isWarmup = false,
): SessionSet {
  return {
    id: `set-${setNumber}`,
    setNumber,
    weight,
    reps,
    rpe: null,
    isWarmup,
  };
}

function lastTime(
  sets: { weight: number; reps: number; isWarmup?: boolean }[],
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
    topSet: { weight: 0, reps: 0 },
  };
}

describe('prefillForNextSet', () => {
  it('carries the last set of this session forward', () => {
    const result = prefillForNextSet({
      setsThisSession: [set(1, 80, 8), set(2, 85, 6)],
      lastPerformance: lastTime([{ weight: 60, reps: 10 }]),
    });
    expect(result).toEqual({ weightKg: 85, reps: 6 });
  });

  it('prefers this session even when the last set was a warm-up', () => {
    const result = prefillForNextSet({
      setsThisSession: [set(1, 40, 10, true)],
      lastPerformance: lastTime([{ weight: 100, reps: 5 }]),
    });
    expect(result).toEqual({ weightKg: 40, reps: 10 });
  });

  it("uses last time's first working set when nothing is logged yet", () => {
    const result = prefillForNextSet({
      setsThisSession: [],
      lastPerformance: lastTime([
        { weight: 40, reps: 10, isWarmup: true },
        { weight: 80, reps: 8 },
        { weight: 80, reps: 7 },
      ]),
    });
    // The warm-up is skipped: "what is my working weight" is the question.
    expect(result).toEqual({ weightKg: 80, reps: 8 });
  });

  it('returns null on a first time with nothing logged', () => {
    expect(
      prefillForNextSet({ setsThisSession: [], lastPerformance: null }),
    ).toBeNull();
  });

  it('returns null when last time was warm-ups only', () => {
    const result = prefillForNextSet({
      setsThisSession: [],
      lastPerformance: lastTime([{ weight: 20, reps: 10, isWarmup: true }]),
    });
    expect(result).toBeNull();
  });

  it('does not add weight for you', () => {
    const result = prefillForNextSet({
      setsThisSession: [],
      lastPerformance: lastTime([{ weight: 100, reps: 5 }]),
    });
    // The app is a log, not a coach.
    expect(result?.weightKg).toBe(100);
  });
});

describe('nextSetNumber', () => {
  it('starts at one', () => {
    expect(nextSetNumber([])).toBe(1);
  });

  it('is one past the highest logged', () => {
    expect(nextSetNumber([set(1, 80, 8), set(2, 80, 8)])).toBe(3);
  });

  it('reads the highest number rather than the count', () => {
    // The server keeps setNumber contiguous, so these agree - but max + 1 is
    // the server's own rule, and this follows it.
    expect(nextSetNumber([set(3, 80, 8)])).toBe(4);
  });
});

/**
 * The coach's suggestion takes precedence over both fallback rules.
 *
 * This reverses the module's original stance - "the app is a log, not a
 * coach, so it does not add weight for you" - and that was a deliberate
 * product decision, not a refactor. It is the whole value of the coach: a
 * suggestion you have to retype is advice, a suggestion already in the field
 * is one tap.
 *
 * The fallbacks still matter, and still rank as they did, because the coach
 * returns null more often than it looks: a lift with no history at all, and
 * any set past the end of last time's working sets.
 */
describe('prefillForNextSet with a coach suggestion', () => {
  it('uses the suggestion over the last set of this session', () => {
    const result = prefillForNextSet({
      setsThisSession: [set(1, 80, 8)],
      lastPerformance: lastTime([
        { weight: 80, reps: 8 },
        { weight: 80, reps: 9 },
      ]),
      suggestion: suggestion({ weightKg: 80, targetReps: 10 }),
    });

    expect(result).toEqual({ weightKg: 80, reps: 10 });
  });

  it('uses the suggestion over last time, on the first set', () => {
    const result = prefillForNextSet({
      setsThisSession: [],
      lastPerformance: lastTime([{ weight: 100, reps: 12 }]),
      suggestion: suggestion({
        kind: 'addWeight',
        weightKg: 102.5,
        targetReps: 8,
        lastWeightKg: 100,
        lastReps: 12,
      }),
    });

    // The point of the whole feature: the field opens on the new weight.
    expect(result).toEqual({ weightKg: 102.5, reps: 8 });
  });

  it('falls back to the last set of this session when there is no suggestion', () => {
    const result = prefillForNextSet({
      setsThisSession: [set(1, 80, 8), set(2, 85, 6)],
      lastPerformance: lastTime([{ weight: 60, reps: 10 }]),
      suggestion: null,
    });

    expect(result).toEqual({ weightKg: 85, reps: 6 });
  });

  it('behaves exactly as before when the argument is omitted', () => {
    // Every existing caller and test keeps its behaviour: the parameter is
    // optional, so "no coach" is still the documented three-rule ladder.
    const withoutArgument = prefillForNextSet({
      setsThisSession: [set(1, 80, 8)],
      lastPerformance: lastTime([{ weight: 60, reps: 10 }]),
    });
    const withExplicitNull = prefillForNextSet({
      setsThisSession: [set(1, 80, 8)],
      lastPerformance: lastTime([{ weight: 60, reps: 10 }]),
      suggestion: null,
    });

    expect(withoutArgument).toEqual(withExplicitNull);
  });

  it('uses the suggestion even with no history to fall back on', () => {
    // Not reachable today - the coach needs a reference to suggest anything -
    // but the precedence must not depend on lastPerformance being present.
    const result = prefillForNextSet({
      setsThisSession: [],
      lastPerformance: null,
      suggestion: suggestion({ weightKg: 60, targetReps: 8 }),
    });

    expect(result).toEqual({ weightKg: 60, reps: 8 });
  });

  it('carries a warm-up forward rather than the suggestion', () => {
    // A warm-up is logged and the next row is still a warm-up ramp, not the
    // working set: jumping the field to the working weight mid-ramp would
    // fight the user. Rule 1 wins for an unfinished warm-up sequence.
    const result = prefillForNextSet({
      setsThisSession: [set(1, 40, 5, true)],
      lastPerformance: lastTime([{ weight: 100, reps: 9 }]),
      suggestion: suggestion({ weightKg: 100, targetReps: 10 }),
    });

    expect(result).toEqual({ weightKg: 40, reps: 5 });
  });
});
