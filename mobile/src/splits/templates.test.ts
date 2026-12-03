import type { Exercise } from '@/api/types';
import {
  describeMissing,
  resolveTemplate,
  SPLIT_TEMPLATES,
  type SplitTemplate,
} from './templates';

function exercise(overrides: Partial<Exercise> & { name: string }): Exercise {
  return {
    id: `id-${overrides.name.trim().toLowerCase().replace(/\s+/g, '-')}`,
    muscleGroup: 'CHEST',
    equipment: 'BARBELL',
    isCustom: false,
    ...overrides,
  } as Exercise;
}

const template: SplitTemplate = {
  id: 'test',
  name: 'Test',
  summary: 'two days',
  days: [
    {
      name: 'Day A',
      exercises: [
        {
          name: 'Barbell Bench Press',
          targetSets: 3,
          targetRepsMin: 5,
          targetRepsMax: 8,
        },
        {
          name: 'Pec Deck',
          targetSets: 3,
          targetRepsMin: 10,
          targetRepsMax: 15,
        },
      ],
    },
    {
      name: 'Day B',
      exercises: [
        {
          name: 'Back Squat',
          targetSets: 3,
          targetRepsMin: 5,
          targetRepsMax: 8,
        },
      ],
    },
  ],
};

describe('resolveTemplate', () => {
  it('resolves every name to an id and keeps the template order', () => {
    const result = resolveTemplate(template, [
      exercise({ name: 'Back Squat' }),
      exercise({ name: 'Pec Deck', isCustom: true }),
      exercise({ name: 'Barbell Bench Press' }),
    ]);

    expect(result.missing).toEqual([]);
    expect(result.body.name).toBe('Test');
    expect(result.body.days?.map((day) => day.name)).toEqual([
      'Day A',
      'Day B',
    ]);
    // Array position is the order; orderIndex is never sent.
    expect(result.body.days?.[0]?.exercises).toEqual([
      {
        exerciseId: 'id-barbell-bench-press',
        targetSets: 3,
        targetRepsMin: 5,
        targetRepsMax: 8,
      },
      {
        exerciseId: 'id-pec-deck',
        targetSets: 3,
        targetRepsMin: 10,
        targetRepsMax: 15,
      },
    ]);
  });

  it('matches names case-insensitively and ignores surrounding space', () => {
    const result = resolveTemplate(template, [
      exercise({ name: '  barbell BENCH press ' }),
      exercise({ name: 'PEC DECK' }),
      exercise({ name: 'back squat' }),
    ]);

    expect(result.missing).toEqual([]);
  });

  it('skips a name it cannot resolve and reports it, keeping the rest', () => {
    const result = resolveTemplate(template, [
      exercise({ name: 'Barbell Bench Press' }),
      exercise({ name: 'Back Squat' }),
    ]);

    expect(result.missing).toEqual(['Pec Deck']);
    // Day A still has its one resolved exercise - the template is not lost.
    expect(result.body.days?.[0]?.exercises).toHaveLength(1);
    expect(result.body.days?.[1]?.exercises).toHaveLength(1);
    expect(result.days[0]?.entries[0]?.exercise.name).toBe(
      'Barbell Bench Press',
    );
  });

  it('keeps a day that resolved to nothing, rather than dropping it', () => {
    const result = resolveTemplate(template, [
      exercise({ name: 'Back Squat' }),
    ]);

    expect(result.body.days).toHaveLength(2);
    expect(result.body.days?.[0]?.exercises).toEqual([]);
    expect(result.missing).toEqual(['Barbell Bench Press', 'Pec Deck']);
  });

  it('prefers a default-library exercise over a custom one of the same name', () => {
    const result = resolveTemplate(template, [
      exercise({ name: 'Back Squat', id: 'custom-squat', isCustom: true }),
      exercise({ name: 'Back Squat', id: 'default-squat', isCustom: false }),
      exercise({ name: 'Barbell Bench Press' }),
      exercise({ name: 'Pec Deck' }),
    ]);

    expect(result.body.days?.[1]?.exercises?.[0]?.exerciseId).toBe(
      'default-squat',
    );
  });

  it('resolves nothing when the library is empty', () => {
    const result = resolveTemplate(template, []);

    expect(result.missing).toHaveLength(3);
    expect(result.body.days?.every((day) => day.exercises?.length === 0)).toBe(
      true,
    );
  });
});

describe('the shipped templates', () => {
  it('stay inside the backend limits', () => {
    for (const shipped of SPLIT_TEMPLATES) {
      expect(shipped.name.length).toBeGreaterThan(0);
      // @MaxLength(40) on CreateSplitDto.name
      expect(shipped.name.length).toBeLessThanOrEqual(40);
      // 14 days per split
      expect(shipped.days.length).toBeLessThanOrEqual(14);

      for (const day of shipped.days) {
        // @MaxLength(30) on the day name
        expect(day.name.length).toBeLessThanOrEqual(30);
        // 20 exercises per day
        expect(day.exercises.length).toBeLessThanOrEqual(20);
        // No duplicate exercise on one day: @@unique([splitDayId, exerciseId])
        const names = day.exercises.map((entry) => entry.name.toLowerCase());
        expect(new Set(names).size).toBe(names.length);

        for (const entry of day.exercises) {
          expect(entry.targetSets).toBeGreaterThanOrEqual(1);
          expect(entry.targetSets).toBeLessThanOrEqual(10);
          expect(entry.targetRepsMin).toBeGreaterThanOrEqual(1);
          expect(entry.targetRepsMax).toBeLessThanOrEqual(100);
          expect(entry.targetRepsMin).toBeLessThanOrEqual(entry.targetRepsMax);
        }
      }
    }
  });
});

describe('describeMissing', () => {
  it('says nothing when nothing is missing', () => {
    expect(describeMissing([])).toBeNull();
  });

  it('uses the singular for one name', () => {
    expect(describeMissing(['Pec Deck'])).toContain('Pec Deck is not in');
  });

  it('lists several names', () => {
    const message = describeMissing(['Pec Deck', 'Hack Squat']);
    expect(message).toContain('Pec Deck, Hack Squat');
  });
});
