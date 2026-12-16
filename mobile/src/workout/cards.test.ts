import type { SessionDetail, SessionSet } from '@/api/types';
import {
  buildWorkoutCards,
  countSessionSets,
  describeProgress,
  describeSetCounts,
  exerciseStatus,
  STATUS_LABELS,
  type ExerciseStatus,
} from './cards';

function exercise(id: string, name: string) {
  return {
    id,
    name,
    muscleGroup: 'CHEST' as const,
    equipment: 'BARBELL' as const,
    isCustom: false,
  };
}

function set(setNumber: number, isWarmup = false): SessionSet {
  return {
    id: `set-${setNumber}-${isWarmup ? 'w' : 'x'}`,
    setNumber,
    weight: 80,
    reps: 8,
    rpe: null,
    isWarmup,
  };
}

function session(overrides: Partial<SessionDetail> = {}): SessionDetail {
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
    ...overrides,
  };
}

const planEntry = (
  id: string,
  name: string,
  targetSets = 3,
  orderIndex = 0,
) => ({
  id: `entry-${id}`,
  orderIndex,
  targetSets,
  targetRepsMin: 8,
  targetRepsMax: 12,
  exercise: exercise(id, name),
});

describe('buildWorkoutCards', () => {
  it('puts the plan first, in plan order, even with nothing logged', () => {
    const cards = buildWorkoutCards(
      session({
        plan: [
          planEntry('bench', 'Bench', 3, 0),
          planEntry('ohp', 'Overhead Press', 3, 1),
        ],
      }),
    );

    expect(cards.map((card) => card.exerciseId)).toEqual(['bench', 'ohp']);
    expect(cards.every((card) => card.isPlaceholder)).toBe(true);
  });

  it('puts unplanned exercises after the plan, in first-logged order', () => {
    const cards = buildWorkoutCards(
      session({
        plan: [planEntry('bench', 'Bench')],
        exercises: [
          { exercise: exercise('fly', 'Cable Fly'), sets: [set(1)] },
          { exercise: exercise('dip', 'Chest Dip'), sets: [set(1)] },
        ],
      }),
    );

    expect(cards.map((card) => card.exerciseId)).toEqual([
      'bench',
      'fly',
      'dip',
    ]);
  });

  it('does not duplicate a planned exercise that has sets', () => {
    const cards = buildWorkoutCards(
      session({
        plan: [planEntry('bench', 'Bench')],
        exercises: [
          { exercise: exercise('bench', 'Bench'), sets: [set(1), set(2)] },
        ],
      }),
    );

    expect(cards).toHaveLength(1);
    expect(cards[0]?.sets).toHaveLength(2);
  });

  it('treats everything as unplanned when there is no plan', () => {
    // A finished session, or one whose split day was deleted.
    const cards = buildWorkoutCards(
      session({
        exercises: [{ exercise: exercise('bench', 'Bench'), sets: [set(1)] }],
      }),
    );

    expect(cards[0]?.target).toBeNull();
    expect(cards[0]?.isDone).toBe(false);
  });

  it('keeps sets in setNumber order whatever the server sent', () => {
    const cards = buildWorkoutCards(
      session({
        exercises: [
          {
            exercise: exercise('bench', 'Bench'),
            sets: [set(3), set(1), set(2)],
          },
        ],
      }),
    );

    expect(cards[0]?.sets.map((item) => item.setNumber)).toEqual([1, 2, 3]);
  });

  it('counts only working sets towards the target', () => {
    const cards = buildWorkoutCards(
      session({
        plan: [planEntry('bench', 'Bench', 3)],
        exercises: [
          {
            exercise: exercise('bench', 'Bench'),
            sets: [set(1, true), set(2), set(3)],
          },
        ],
      }),
    );

    expect(cards[0]?.workingSetCount).toBe(2);
    expect(cards[0]?.isDone).toBe(false);
  });

  it('marks an exercise done at the target and beyond it', () => {
    const build = (count: number) =>
      buildWorkoutCards(
        session({
          plan: [planEntry('bench', 'Bench', 3)],
          exercises: [
            {
              exercise: exercise('bench', 'Bench'),
              sets: Array.from({ length: count }, (_, i) => set(i + 1)),
            },
          ],
        }),
      )[0];

    expect(build(2)?.isDone).toBe(false);
    expect(build(3)?.isDone).toBe(true);
    expect(build(5)?.isDone).toBe(true);
  });

  it('never marks an unplanned exercise done, having no target', () => {
    const cards = buildWorkoutCards(
      session({
        exercises: [
          {
            exercise: exercise('fly', 'Cable Fly'),
            sets: [set(1), set(2), set(3), set(4)],
          },
        ],
      }),
    );
    expect(cards[0]?.isDone).toBe(false);
  });

  /**
   * Task 9e.1. This case used to assert the opposite - that an added exercise
   * the server knows nothing about is dropped - and that assertion was the
   * bug, written down. An exercise with no sets appears in no server
   * response, so "the server has never heard of it" is the *normal* state of
   * a freshly added exercise, not an error. In a freestyle session there is
   * no plan either, so dropping it meant the card never appeared and the
   * exercise could not be logged at all.
   */
  it('renders a card for an added exercise the session knows nothing about', () => {
    const cards = buildWorkoutCards(session(), [exercise('fly', 'Cable Fly')]);

    expect(cards).toHaveLength(1);
    expect(cards[0]?.exercise.name).toBe('Cable Fly');
    expect(cards[0]?.sets).toEqual([]);
    expect(cards[0]?.target).toBeNull();
    expect(cards[0]?.isPlaceholder).toBe(true);
  });

  it('does not re-add an exercise that is already a card', () => {
    const cards = buildWorkoutCards(
      session({
        exercises: [{ exercise: exercise('fly', 'Cable Fly'), sets: [set(1)] }],
      }),
      [exercise('fly', 'Cable Fly')],
    );
    expect(cards).toHaveLength(1);
    // The server's copy wins, and its sets come with it.
    expect(cards[0]?.sets).toHaveLength(1);
    expect(cards[0]?.isPlaceholder).toBe(false);
  });

  it('keeps an added exercise out of the way of the plan', () => {
    const cards = buildWorkoutCards(
      session({
        plan: [
          {
            id: 'entry-1',
            orderIndex: 0,
            exercise: exercise('bench', 'Bench Press'),
            targetSets: 3,
            targetRepsMin: 8,
            targetRepsMax: 12,
          },
        ],
      }),
      [exercise('bench', 'Bench Press'), exercise('fly', 'Cable Fly')],
    );

    // The planned one keeps its target and its position; only the genuinely
    // new exercise is appended.
    expect(cards.map((card) => card.exerciseId)).toEqual(['bench', 'fly']);
    expect(cards[0]?.target).not.toBeNull();
    expect(cards[1]?.target).toBeNull();
  });
});

describe('describeProgress', () => {
  const card = (
    workingSetCount: number,
    target: { sets: number; repsMin: number; repsMax: number } | null,
  ) => ({
    exerciseId: 'x',
    exercise: exercise('x', 'X'),
    target,
    sets: [],
    workingSetCount,
    isDone: false,
    isPlaceholder: false,
  });

  it('shows progress against the plan', () => {
    expect(
      describeProgress(card(2, { sets: 3, repsMin: 8, repsMax: 12 })),
    ).toBe('2/3 sets');
  });

  it('just counts when there is no plan', () => {
    expect(describeProgress(card(0, null))).toBe('No sets yet');
    expect(describeProgress(card(1, null))).toBe('1 set');
    expect(describeProgress(card(4, null))).toBe('4 sets');
  });
});

/**
 * Status is shown as an icon plus a colour plus a label, never a colour
 * alone - roughly one man in twelve cannot read red against green, and this
 * is a fitness app.
 */
describe('exerciseStatus', () => {
  const card = (
    workingSetCount: number,
    isDone: boolean,
    sets: SessionSet[] = [],
  ) => ({
    exerciseId: 'x',
    exercise: exercise('x', 'X'),
    target: null,
    sets,
    workingSetCount,
    isDone,
    isPlaceholder: false,
  });

  it('is notStarted with nothing logged', () => {
    expect(exerciseStatus(card(0, false))).toBe('notStarted');
  });

  it('is still notStarted after warm-ups only', () => {
    // A warm-up is preparation. Counting it would make "what is left on this
    // day" read wrong in exactly the moment the user checks it.
    expect(exerciseStatus(card(0, false, [set(1, true)]))).toBe('notStarted');
  });

  it('is started on the first working set', () => {
    expect(exerciseStatus(card(1, false))).toBe('started');
  });

  it('is done when the plan is satisfied', () => {
    expect(exerciseStatus(card(3, true))).toBe('done');
  });

  it('prefers done over started, so a finished lift never reads in progress', () => {
    expect(exerciseStatus(card(5, true))).toBe('done');
  });

  it('has a label for every status, so none renders blank', () => {
    const all: ExerciseStatus[] = ['notStarted', 'started', 'done'];
    for (const status of all) {
      expect(STATUS_LABELS[status]).toEqual(expect.any(String));
      expect(STATUS_LABELS[status].length).toBeGreaterThan(0);
    }
  });
});

describe('countSessionSets', () => {
  it('counts nothing for an empty session', () => {
    expect(countSessionSets(session())).toEqual({ total: 0, working: 0 });
  });

  it('counts warm-ups in the total but not in the working count', () => {
    const detail = session({
      exercises: [
        {
          exercise: exercise('bench', 'Bench'),
          sets: [set(1, true), set(2), set(3)],
        },
      ],
    } as Partial<SessionDetail>);

    expect(countSessionSets(detail)).toEqual({ total: 3, working: 2 });
  });

  it('adds up across exercises', () => {
    const detail = session({
      exercises: [
        { exercise: exercise('a', 'A'), sets: [set(1), set(2)] },
        { exercise: exercise('b', 'B'), sets: [set(1, true), set(2)] },
      ],
    } as Partial<SessionDetail>);

    expect(countSessionSets(detail)).toEqual({ total: 4, working: 3 });
  });

  it('is derived from the sets, not from the server summary field', () => {
    // The header shows both numbers and there is no warm-up total on the
    // response, so deriving both from one array is what stops them
    // disagreeing with the cards below.
    const detail = session({
      workingSetCount: 99,
      exercises: [{ exercise: exercise('a', 'A'), sets: [set(1)] }],
    } as Partial<SessionDetail>);

    expect(countSessionSets(detail).working).toBe(1);
  });
});

describe('describeSetCounts', () => {
  it('says so when nothing is logged', () => {
    expect(describeSetCounts({ total: 0, working: 0 })).toBe('No sets yet');
  });

  it('uses the singular for one set', () => {
    expect(describeSetCounts({ total: 1, working: 1 })).toBe(
      '1 set · 1 working',
    );
  });

  it('shows both numbers', () => {
    expect(describeSetCounts({ total: 12, working: 9 })).toBe(
      '12 sets · 9 working',
    );
  });

  it('handles warm-ups only, where working is zero', () => {
    expect(describeSetCounts({ total: 2, working: 0 })).toBe(
      '2 sets · 0 working',
    );
  });
});
