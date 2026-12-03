import type { SessionDetail, SessionSet } from '@/api/types';
import { buildWorkoutCards, describeProgress } from './cards';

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

  it('drops an added id with no exercise data behind it', () => {
    const cards = buildWorkoutCards(session(), ['ghost']);
    expect(cards).toEqual([]);
  });

  it('does not re-add an exercise that is already a card', () => {
    const cards = buildWorkoutCards(
      session({
        exercises: [{ exercise: exercise('fly', 'Cable Fly'), sets: [set(1)] }],
      }),
      ['fly'],
    );
    expect(cards).toHaveLength(1);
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
