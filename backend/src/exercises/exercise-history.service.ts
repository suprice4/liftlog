import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  cursorWhere,
  decodeSessionCursor,
  encodeSessionCursor,
  roundKg,
} from '../sessions/session-select';
import {
  DEFAULT_EXERCISE_HISTORY_PAGE_SIZE,
  type ListExerciseHistoryQueryDto,
} from './dto/list-exercise-history-query.dto';
import { ExercisesService } from './exercises.service';

/**
 * Every session in which the user performed one exercise, newest first.
 *
 * This is the per-lift view of the same data `LastPerformanceService` answers
 * one row of, and it uses the **same definition** deliberately: finished
 * sessions (`endedAt IS NOT NULL`) that contain at least one non-warm-up set
 * of the exercise. If the two disagreed, the first row of this screen would
 * not always be the number the workout screen shows as "last time", which is
 * the kind of inconsistency a user notices and cannot explain.
 *
 * It is also the groundwork for the Phase 2 charts: `volumeKg` and `topSet`
 * per session are exactly the two series a progress graph plots, so the chart
 * will be able to page through this endpoint rather than needing its own.
 *
 * Pagination reuses the session cursor (`startedAt desc, id desc`) rather
 * than defining a second one. The sort key is the same, so the helpers are
 * the same, and a cursor means the same thing on both endpoints.
 */

export interface ExerciseHistorySet {
  setNumber: number;
  weight: number;
  reps: number;
  rpe: number | null;
  /** Warm-ups are returned, flagged, so the UI can dim them. */
  isWarmup: boolean;
}

export interface ExerciseHistoryEntry {
  sessionId: string;
  startedAt: Date;
  endedAt: Date | null;
  /** Snapshots from the session row, so they survive the split being edited. */
  splitName: string | null;
  splitDayName: string | null;
  /** Every set of this exercise in that session, in setNumber order. */
  sets: ExerciseHistorySet[];
  /** The heaviest working set, ties broken on more reps. Never null here. */
  topSet: { weight: number; reps: number };
  workingSetCount: number;
  /** Sum of weight x reps over the working sets, for this exercise only. */
  volumeKg: number;
}

export interface ExerciseHistoryPage {
  items: ExerciseHistoryEntry[];
  nextCursor: string | null;
}

interface HistoryRow {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  splitName: string | null;
  splitDayName: string | null;
  setLogs: ExerciseHistorySet[];
}

@Injectable()
export class ExerciseHistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly exercises: ExercisesService,
  ) {}

  async findMany(
    userId: string,
    exerciseId: string,
    query: ListExerciseHistoryQueryDto,
  ): Promise<ExerciseHistoryPage> {
    // Authorization first: visible to this user, archived allowed. An
    // exercise that belongs to someone else is a 404 here, so the response
    // cannot be used to discover that an id is real - and that is the only
    // 404 this endpoint has. "No history" is an empty page, not an error.
    await this.exercises.assertVisible(userId, [exerciseId]);

    const limit = query.limit ?? DEFAULT_EXERCISE_HISTORY_PAGE_SIZE;
    const cursor = query.cursor ? decodeSessionCursor(query.cursor) : undefined;

    const rows = (await this.prisma.workoutSession.findMany({
      where: {
        userId,
        endedAt: { not: null },
        // The session qualifies on having a *working* set of this exercise,
        // matching the "last time" definition. A session where the user only
        // warmed up on the lift is not a performance of it.
        setLogs: { some: { exerciseId, isWarmup: false } },
        ...cursorWhere(cursor),
      },
      select: {
        id: true,
        startedAt: true,
        endedAt: true,
        splitName: true,
        splitDayName: true,
        // Only this exercise's sets, so a 12-exercise session still
        // transfers ~4 rows. Warm-ups are included and flagged.
        setLogs: {
          where: { exerciseId },
          select: {
            setNumber: true,
            weight: true,
            reps: true,
            rpe: true,
            isWarmup: true,
          },
          orderBy: { setNumber: 'asc' },
        },
      },
      // Must match cursorWhere's tiebreak, or a row could be skipped or
      // repeated at a page boundary.
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    })) as HistoryRow[];

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page.at(-1);

    return {
      items: page.flatMap((row) => toEntry(row) ?? []),
      nextCursor:
        hasMore && last
          ? encodeSessionCursor({ startedAt: last.startedAt, id: last.id })
          : null,
    };
  }
}

/**
 * Null only if the row has no working set of the exercise after all, which
 * the `some` filter rules out unless a set was deleted between the filter and
 * the read. Dropping the row is the honest answer in that race; inventing a
 * topSet would not be.
 */
function toEntry(row: HistoryRow): ExerciseHistoryEntry | null {
  const working = row.setLogs.filter((set) => !set.isWarmup);
  const topSet = heaviestSet(working);
  if (!topSet) {
    return null;
  }

  return {
    sessionId: row.id,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    splitName: row.splitName,
    splitDayName: row.splitDayName,
    sets: row.setLogs,
    topSet: { weight: topSet.weight, reps: topSet.reps },
    workingSetCount: working.length,
    volumeKg: roundKg(
      working.reduce((sum, set) => sum + set.weight * set.reps, 0),
    ),
  };
}

/** Heaviest first, then most reps at that weight - the same rule as "last time". */
function heaviestSet(
  sets: readonly ExerciseHistorySet[],
): ExerciseHistorySet | null {
  return sets.reduce<ExerciseHistorySet | null>((best, set) => {
    if (!best) return set;
    if (set.weight > best.weight) return set;
    if (set.weight === best.weight && set.reps > best.reps) return set;
    return best;
  }, null);
}
