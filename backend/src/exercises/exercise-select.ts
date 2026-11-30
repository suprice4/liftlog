import type { Equipment, MuscleGroup } from '../generated/prisma/enums';

/**
 * The only shape of an exercise allowed out of the API.
 *
 * `userId` is selected but never returned: the service turns it into the
 * boolean `isCustom`. Returning the raw column would hand a client another
 * user's id for a row it should not even know exists, and the mobile app
 * only ever needs "is this mine, or is it from the library?".
 *
 * Same reasoning as users/user-select.ts: an explicit select, so a field
 * cannot leak by someone forgetting to strip it later.
 */
export const exerciseSelect = {
  id: true,
  userId: true,
  name: true,
  muscleGroup: true,
  equipment: true,
  archivedAt: true,
  createdAt: true,
} as const;

export interface ExerciseRow {
  id: string;
  userId: string | null;
  name: string;
  muscleGroup: MuscleGroup;
  equipment: Equipment;
  archivedAt: Date | null;
  createdAt: Date;
}

export interface ExerciseView {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  equipment: Equipment;
  isCustom: boolean;
  archivedAt: Date | null;
  createdAt: Date;
}

export function toExerciseView(row: ExerciseRow): ExerciseView {
  const { userId, ...rest } = row;
  return { ...rest, isCustom: userId !== null };
}

/**
 * Normalized for storage and for comparison. Trimming matters because a
 * trailing space from a phone keyboard would otherwise create "Deadlift "
 * as a second exercise next to "Deadlift".
 */
export function normalizeExerciseName(name: string): string {
  return name.trim();
}
