import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { api, call } from './client';
import { queryKeys } from './query-client';
import type { Exercise, MuscleGroup } from './types';

/**
 * GET /exercises returns the default library plus this user's own custom
 * exercises, archived ones excluded. It is deliberately unpaginated on the
 * backend - the library is 35 lifts and a user is capped at 200 custom ones -
 * so one query holds the whole list.
 */
export function useExercises(): UseQueryResult<Exercise[]> {
  return useQuery({
    queryKey: queryKeys.exerciseList(),
    queryFn: () => call(() => api.GET('/exercises', {})),
    // The library barely changes. Five minutes means switching tabs never
    // refetches it, while a newly created custom exercise still appears
    // without a restart.
    staleTime: 5 * 60_000,
  });
}

/**
 * Display order for the muscle-group headers: push, pull, legs, then the rest.
 * The Prisma enum's own order is a database detail, not a reading order.
 */
export const MUSCLE_GROUP_ORDER: readonly MuscleGroup[] = [
  'CHEST',
  'SHOULDERS',
  'TRICEPS',
  'BACK',
  'BICEPS',
  'FOREARMS',
  'QUADS',
  'HAMSTRINGS',
  'GLUTES',
  'CALVES',
  'CORE',
  'FULL_BODY',
];

export const MUSCLE_GROUP_LABELS: Record<MuscleGroup, string> = {
  CHEST: 'Chest',
  BACK: 'Back',
  SHOULDERS: 'Shoulders',
  BICEPS: 'Biceps',
  TRICEPS: 'Triceps',
  FOREARMS: 'Forearms',
  QUADS: 'Quads',
  HAMSTRINGS: 'Hamstrings',
  GLUTES: 'Glutes',
  CALVES: 'Calves',
  CORE: 'Core',
  FULL_BODY: 'Full body',
};

export const EQUIPMENT_LABELS: Record<Exercise['equipment'], string> = {
  BARBELL: 'Barbell',
  DUMBBELL: 'Dumbbell',
  MACHINE: 'Machine',
  CABLE: 'Cable',
  BODYWEIGHT: 'Bodyweight',
  SMITH_MACHINE: 'Smith machine',
  KETTLEBELL: 'Kettlebell',
  BAND: 'Band',
  OTHER: 'Other',
};

export interface ExerciseGroup {
  muscleGroup: MuscleGroup;
  label: string;
  exercises: Exercise[];
}

/**
 * Groups the flat list by muscle group, in MUSCLE_GROUP_ORDER, dropping any
 * group with nothing in it. Pure, so it is unit tested directly.
 */
export function groupByMuscle(exercises: readonly Exercise[]): ExerciseGroup[] {
  const buckets = new Map<MuscleGroup, Exercise[]>();

  for (const exercise of exercises) {
    const bucket = buckets.get(exercise.muscleGroup);
    if (bucket) {
      bucket.push(exercise);
    } else {
      buckets.set(exercise.muscleGroup, [exercise]);
    }
  }

  const groups: ExerciseGroup[] = [];
  for (const muscleGroup of MUSCLE_GROUP_ORDER) {
    const bucket = buckets.get(muscleGroup);
    if (!bucket || bucket.length === 0) continue;
    groups.push({
      muscleGroup,
      label: MUSCLE_GROUP_LABELS[muscleGroup],
      exercises: [...bucket].sort((a, b) => a.name.localeCompare(b.name)),
    });
  }
  return groups;
}
