import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { Equipment, MuscleGroup } from '../generated/prisma/enums';

/**
 * Reusable Prisma selects and the row -> view mapping for sessions, in the
 * same style as `split-select.ts`: `satisfies` rather than `as const`, so a
 * renamed column is a compile error here and the nested `orderBy` literals
 * keep the type Prisma's `SortOrder` wants.
 *
 * Nothing in here returns a foreign key the client cannot use, and the
 * exercise's `userId` is selected only to be collapsed into `isCustom` - the
 * same rule as every other resource.
 *
 * Units: `weight` is kilograms, always. Nothing on the server converts.
 */
const setExerciseSelect = {
  id: true,
  // Collapsed into `isCustom`, never returned - see toSessionExerciseView.
  userId: true,
  name: true,
  muscleGroup: true,
  equipment: true,
} satisfies Prisma.ExerciseSelect;

/**
 * A session's sets, ordered the way they are always presented: grouped by
 * exercise in the order the user first touched it (`createdAt`), then by
 * `setNumber` inside the exercise. The grouping happens in
 * `toSessionDetailView`; this ordering is what makes it deterministic.
 */
export const sessionSetSelect = {
  id: true,
  setNumber: true,
  weight: true,
  reps: true,
  rpe: true,
  isWarmup: true,
  createdAt: true,
  exercise: { select: setExerciseSelect },
} satisfies Prisma.SetLogSelect;

export const sessionDetailSelect = {
  id: true,
  splitDayId: true,
  splitName: true,
  splitDayName: true,
  startedAt: true,
  endedAt: true,
  notes: true,
  setLogs: {
    select: sessionSetSelect,
    orderBy: [{ createdAt: 'asc' }, { setNumber: 'asc' }],
  },
} satisfies Prisma.WorkoutSessionSelect;

/**
 * The history list needs three derived numbers per session - exercise count,
 * working-set count and total volume - and all three are sums over the
 * session's sets with warm-ups excluded from two of them.
 *
 * Rather than three aggregate queries per row (or one `groupBy` plus a join
 * in application code), the page pulls the four columns it needs from each
 * session's sets and reduces them in JavaScript. That is cheap *because the
 * session is bounded*: 200 sets per session is a hard limit, and `limit` is
 * capped at 50, so the worst-case page is 10 000 rows of four scalar columns.
 * A Postgres-side `SUM(weight * reps) FILTER (WHERE NOT "isWarmup")` would be
 * faster, but it needs `$queryRaw` and loses Prisma's type safety; revisit if
 * the history screen ever gets slow.
 */
export const sessionSummarySelect = {
  id: true,
  startedAt: true,
  endedAt: true,
  splitName: true,
  splitDayName: true,
  setLogs: {
    select: { exerciseId: true, weight: true, reps: true, isWarmup: true },
  },
} satisfies Prisma.WorkoutSessionSelect;

export interface SessionSetRow {
  id: string;
  setNumber: number;
  weight: number;
  reps: number;
  rpe: number | null;
  isWarmup: boolean;
  createdAt: Date;
  exercise: {
    id: string;
    userId: string | null;
    name: string;
    muscleGroup: MuscleGroup;
    equipment: Equipment;
  };
}

export interface SessionDetailRow {
  id: string;
  splitDayId: string | null;
  splitName: string | null;
  splitDayName: string | null;
  startedAt: Date;
  endedAt: Date | null;
  notes: string | null;
  setLogs: SessionSetRow[];
}

export interface SessionSummaryRow {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  splitName: string | null;
  splitDayName: string | null;
  setLogs: {
    exerciseId: string;
    weight: number;
    reps: number;
    isWarmup: boolean;
  }[];
}

export interface SessionExerciseInfoView {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  equipment: Equipment;
  isCustom: boolean;
}

export interface SessionSetView {
  id: string;
  setNumber: number;
  weight: number;
  reps: number;
  rpe: number | null;
  isWarmup: boolean;
}

export interface SessionExerciseView {
  exercise: SessionExerciseInfoView;
  sets: SessionSetView[];
}

export interface SessionTotals {
  exerciseCount: number;
  workingSetCount: number;
  totalVolumeKg: number;
}

export interface SessionSummaryView extends SessionTotals {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number | null;
  splitName: string | null;
  splitDayName: string | null;
}

export interface SessionDetailView extends SessionTotals {
  id: string;
  splitDayId: string | null;
  splitName: string | null;
  splitDayName: string | null;
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number | null;
  notes: string | null;
  exercises: SessionExerciseView[];
}

function toSetView(row: SessionSetRow): SessionSetView {
  return {
    id: row.id,
    setNumber: row.setNumber,
    weight: row.weight,
    reps: row.reps,
    rpe: row.rpe,
    isWarmup: row.isWarmup,
  };
}

function toExerciseInfoView(
  exercise: SessionSetRow['exercise'],
): SessionExerciseInfoView {
  const { userId, ...rest } = exercise;
  return { ...rest, isCustom: userId !== null };
}

/**
 * Volume is the number lifters actually compare week to week: sum of
 * weight x reps over the **working** sets. Warm-ups are excluded, because
 * counting an empty-bar set as volume would make the number meaningless.
 *
 * Rounded to two decimals: 62.5 x 8 in binary floating point is exact, but a
 * sum of many such products is not, and a history screen showing
 * "4120.000000000001 kg" looks broken.
 */
export function roundKg(value: number): number {
  return Math.round(value * 100) / 100;
}

export function totalsOf(
  sets: readonly {
    exerciseId: string;
    weight: number;
    reps: number;
    isWarmup: boolean;
  }[],
): SessionTotals {
  // Every exercise counts, warm-up or not: an exercise you only warmed up on
  // still appeared in the session.
  const exerciseIds = new Set(sets.map((set) => set.exerciseId));
  const working = sets.filter((set) => !set.isWarmup);

  return {
    exerciseCount: exerciseIds.size,
    workingSetCount: working.length,
    totalVolumeKg: roundKg(
      working.reduce((sum, set) => sum + set.weight * set.reps, 0),
    ),
  };
}

/** Null while the session is still running - there is no duration yet. */
export function durationSecondsOf(
  startedAt: Date,
  endedAt: Date | null,
): number | null {
  if (endedAt === null) {
    return null;
  }
  return Math.round((endedAt.getTime() - startedAt.getTime()) / 1000);
}

export function toSessionSummaryView(
  row: SessionSummaryRow,
): SessionSummaryView {
  return {
    id: row.id,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    durationSeconds: durationSecondsOf(row.startedAt, row.endedAt),
    splitName: row.splitName,
    splitDayName: row.splitDayName,
    ...totalsOf(row.setLogs),
  };
}

/**
 * Groups a flat list of sets into one entry per exercise, in the order the
 * user first logged a set for it.
 *
 * The rows arrive ordered by `createdAt` then `setNumber`, so a Map - which
 * keeps insertion order - gives exactly that grouping with no sorting here.
 */
export function toSessionDetailView(row: SessionDetailRow): SessionDetailView {
  const byExercise = new Map<string, SessionExerciseView>();

  for (const set of row.setLogs) {
    const existing = byExercise.get(set.exercise.id);
    if (existing) {
      existing.sets.push(toSetView(set));
    } else {
      byExercise.set(set.exercise.id, {
        exercise: toExerciseInfoView(set.exercise),
        sets: [toSetView(set)],
      });
    }
  }

  return {
    id: row.id,
    splitDayId: row.splitDayId,
    splitName: row.splitName,
    splitDayName: row.splitDayName,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    durationSeconds: durationSecondsOf(row.startedAt, row.endedAt),
    notes: row.notes,
    exercises: [...byExercise.values()],
    ...totalsOf(
      row.setLogs.map((set) => ({
        exerciseId: set.exercise.id,
        weight: set.weight,
        reps: set.reps,
        isWarmup: set.isWarmup,
      })),
    ),
  };
}

// ------------------------------------------------------------------ cursor

export interface SessionCursor {
  startedAt: Date;
  id: string;
}

const CURSOR_SEPARATOR = '|';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const INVALID_CURSOR = 'Invalid cursor';

/**
 * Keyset ("cursor") pagination over `(startedAt desc, id desc)`.
 *
 * The cursor is the sort key of the last row of the previous page, base64'd.
 * Base64 is *not* security - it is trivially decodable, and nothing secret
 * goes in it - it is there to say "this is an opaque token, do not build
 * URLs out of its parts", so the sort key can change later without breaking
 * clients that stored one.
 *
 * `id` is in the cursor as a tiebreak because `startedAt` is not unique: two
 * sessions created in the same millisecond (the e2e suite does exactly that)
 * would otherwise be an ambiguous boundary, and a row could be skipped or
 * repeated across pages.
 */
export function encodeSessionCursor(cursor: SessionCursor): string {
  return Buffer.from(
    `${cursor.startedAt.toISOString()}${CURSOR_SEPARATOR}${cursor.id}`,
    'utf8',
  ).toString('base64url');
}

export function decodeSessionCursor(raw: string): SessionCursor {
  const decoded = Buffer.from(raw, 'base64url').toString('utf8');
  const separator = decoded.indexOf(CURSOR_SEPARATOR);

  if (separator === -1) {
    throw new BadRequestException(INVALID_CURSOR);
  }

  const startedAt = new Date(decoded.slice(0, separator));
  const id = decoded.slice(separator + 1);

  // A cursor is attacker-controlled input like any other: validate it before
  // it reaches a `where`. An unparseable date would otherwise become
  // "Invalid Date" and make Prisma throw a 500.
  if (Number.isNaN(startedAt.getTime()) || !UUID_PATTERN.test(id)) {
    throw new BadRequestException(INVALID_CURSOR);
  }

  return { startedAt, id };
}

/**
 * The keyset predicate: strictly older than the cursor row, or the same
 * instant with a smaller id. This is what offset pagination cannot do - see
 * docs/LEARNING.md (Task 6).
 */
export function cursorWhere(
  cursor: SessionCursor | undefined,
): Prisma.WorkoutSessionWhereInput {
  if (!cursor) {
    return {};
  }

  return {
    OR: [
      { startedAt: { lt: cursor.startedAt } },
      { startedAt: cursor.startedAt, id: { lt: cursor.id } },
    ],
  };
}
