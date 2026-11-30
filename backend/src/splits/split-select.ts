import { Prisma } from '../generated/prisma/client';
import type { Equipment, MuscleGroup } from '../generated/prisma/enums';

/**
 * The shapes a split is allowed to leave the API in, as explicit Prisma
 * selects - same reasoning as `exercise-select.ts`: a column cannot leak by
 * someone forgetting to strip it later. `splitId`, `splitDayId` and
 * `exerciseId` foreign keys are not selected, because the tree already
 * expresses the nesting and a client never needs to send them back.
 *
 * `satisfies` rather than `as const`: it keeps `'asc'` as the literal type
 * Prisma's `SortOrder` wants, while still type-checking the object against
 * the real select type - so a renamed column is a compile error here, not a
 * runtime surprise.
 */
const planExerciseSelect = {
  id: true,
  // Selected to compute `isCustom`, never returned - see toSplitDayExerciseView.
  userId: true,
  name: true,
  muscleGroup: true,
  equipment: true,
} satisfies Prisma.ExerciseSelect;

export const splitDayExerciseSelect = {
  id: true,
  orderIndex: true,
  targetSets: true,
  targetRepsMin: true,
  targetRepsMax: true,
  exercise: { select: planExerciseSelect },
} satisfies Prisma.SplitDayExerciseSelect;

/**
 * Ordering lives in the query, not in the client: the server owns
 * `orderIndex`, so it also owns the sort. Every read of a day's entries goes
 * through this select and is therefore always ordered.
 */
export const splitDaySelect = {
  id: true,
  name: true,
  orderIndex: true,
  exercises: {
    select: splitDayExerciseSelect,
    orderBy: { orderIndex: 'asc' },
  },
} satisfies Prisma.SplitDaySelect;

export const splitDetailSelect = {
  id: true,
  name: true,
  createdAt: true,
  updatedAt: true,
  days: { select: splitDaySelect, orderBy: { orderIndex: 'asc' } },
} satisfies Prisma.SplitSelect;

/**
 * The list endpoint returns a day *count* rather than the tree: a user with
 * 20 splits of 14 days of 20 exercises would otherwise be a 5600-row
 * response. `_count` is a Postgres aggregate in the same query, not a second
 * round trip.
 */
export const splitSummarySelect = {
  id: true,
  name: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { days: true } },
} satisfies Prisma.SplitSelect;

export interface SplitDayExerciseRow {
  id: string;
  orderIndex: number;
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
  exercise: {
    id: string;
    userId: string | null;
    name: string;
    muscleGroup: MuscleGroup;
    equipment: Equipment;
  };
}

export interface SplitDayRow {
  id: string;
  name: string;
  orderIndex: number;
  exercises: SplitDayExerciseRow[];
}

export interface SplitDetailRow {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  days: SplitDayRow[];
}

export interface SplitSummaryRow {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  _count: { days: number };
}

export interface PlanExerciseView {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  equipment: Equipment;
  isCustom: boolean;
}

export interface SplitDayExerciseView {
  id: string;
  orderIndex: number;
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
  exercise: PlanExerciseView;
}

export interface SplitDayView {
  id: string;
  name: string;
  orderIndex: number;
  exercises: SplitDayExerciseView[];
}

export interface SplitDetailView {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  days: SplitDayView[];
}

export interface SplitSummaryView {
  id: string;
  name: string;
  dayCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export function toSplitDayExerciseView(
  row: SplitDayExerciseRow,
): SplitDayExerciseView {
  const { userId, ...exercise } = row.exercise;
  return {
    id: row.id,
    orderIndex: row.orderIndex,
    targetSets: row.targetSets,
    targetRepsMin: row.targetRepsMin,
    targetRepsMax: row.targetRepsMax,
    // Same rule as the exercises endpoints: the owner id becomes a boolean,
    // so no response ever carries another user's id.
    exercise: { ...exercise, isCustom: userId !== null },
  };
}

export function toSplitDayView(row: SplitDayRow): SplitDayView {
  return {
    id: row.id,
    name: row.name,
    orderIndex: row.orderIndex,
    exercises: row.exercises.map(toSplitDayExerciseView),
  };
}

export function toSplitDetailView(row: SplitDetailRow): SplitDetailView {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    days: row.days.map(toSplitDayView),
  };
}

export function toSplitSummaryView(row: SplitSummaryRow): SplitSummaryView {
  return {
    id: row.id,
    name: row.name,
    dayCount: row._count.days,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Trimmed for the same reason exercise names are: see normalizeExerciseName. */
export function normalizeSplitName(name: string): string {
  return name.trim();
}
