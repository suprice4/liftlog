import type { LastPerformance, SessionSet } from '@/api/types';
import { nextSetNumber, prefillForNextSet } from './prefill';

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
