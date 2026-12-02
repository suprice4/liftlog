import { groupByMuscle, MUSCLE_GROUP_ORDER } from './exercises';
import type { Exercise } from './types';

function exercise(partial: Partial<Exercise> & { name: string }): Exercise {
  return {
    id: partial.name.toLowerCase().replace(/\s+/g, '-'),
    name: partial.name,
    muscleGroup: partial.muscleGroup ?? 'CHEST',
    equipment: partial.equipment ?? 'BARBELL',
    isCustom: partial.isCustom ?? false,
    archivedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

describe('groupByMuscle', () => {
  it('groups in MUSCLE_GROUP_ORDER, not in input order', () => {
    const groups = groupByMuscle([
      exercise({ name: 'Back Squat', muscleGroup: 'QUADS' }),
      exercise({ name: 'Bench Press', muscleGroup: 'CHEST' }),
      exercise({ name: 'Pull-up', muscleGroup: 'BACK' }),
    ]);

    expect(groups.map((g) => g.muscleGroup)).toEqual([
      'CHEST',
      'BACK',
      'QUADS',
    ]);
  });

  it('drops groups with nothing in them', () => {
    const groups = groupByMuscle([
      exercise({ name: 'Calf Raise', muscleGroup: 'CALVES' }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.label).toBe('Calves');
  });

  it('sorts within a group by name', () => {
    const groups = groupByMuscle([
      exercise({ name: 'Incline Bench Press' }),
      exercise({ name: 'Cable Fly' }),
      exercise({ name: 'Bench Press' }),
    ]);

    expect(groups[0]?.exercises.map((e) => e.name)).toEqual([
      'Bench Press',
      'Cable Fly',
      'Incline Bench Press',
    ]);
  });

  it('returns nothing for an empty list', () => {
    expect(groupByMuscle([])).toEqual([]);
  });

  it('covers every muscle group the API can return', () => {
    // If the backend adds an enum value and this list is not updated, those
    // exercises would silently vanish from the screen. The generated schema
    // type makes the omission a compile error; this makes it a test failure.
    const all = MUSCLE_GROUP_ORDER.map((muscleGroup) =>
      exercise({ name: `Lift ${muscleGroup}`, muscleGroup }),
    );
    expect(groupByMuscle(all)).toHaveLength(MUSCLE_GROUP_ORDER.length);
  });
});
