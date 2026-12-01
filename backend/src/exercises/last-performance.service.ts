import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ExercisesService } from './exercises.service';

/**
 * "What did I do last time?" - the number a lifter actually wants on screen
 * while resting between sets.
 *
 * Definition, decided once here so every caller agrees: for one exercise, the
 * user's most recent **finished** session (`endedAt IS NOT NULL`) that
 * contains at least one **non-warm-up** set of it, ordered by `startedAt`
 * descending with `id` as the tiebreak. An active session never counts - the
 * workout you are in the middle of is not "last time" - and a session where
 * you only warmed up on a lift does not either, because there is no
 * performance to compare against.
 */

/** One set as the history screen renders it. Weight is kilograms. */
export interface LastPerformanceSet {
  setNumber: number;
  weight: number;
  reps: number;
  rpe: number | null;
  /** Warm-ups are returned, flagged, so the UI can dim them. */
  isWarmup: boolean;
}

export interface LastPerformance {
  sessionId: string;
  startedAt: Date;
  /** Snapshot from the session row, so it survives the split being edited. */
  splitDayName: string | null;
  /** Every set of this exercise in that session, in setNumber order. */
  sets: LastPerformanceSet[];
  /** The heaviest working set, ties broken on more reps. */
  topSet: { weight: number; reps: number };
}

export interface LastPerformanceItem {
  exerciseId: string;
  lastPerformance: LastPerformance | null;
}

export interface LastPerformancePage {
  items: LastPerformanceItem[];
}

/**
 * The explicit type of the raw result below. Raw SQL gets no compile-time
 * check that the rows match it, so `parseLatestRows` verifies it at runtime -
 * the type parameter is a promise to the compiler, not evidence.
 */
interface LatestSessionRow {
  exerciseId: string;
  sessionId: string;
  startedAt: Date;
  splitDayName: string | null;
}

interface SetRow extends LastPerformanceSet {
  sessionId: string;
  exerciseId: string;
}

function pairKey(sessionId: string, exerciseId: string): string {
  return `${sessionId}:${exerciseId}`;
}

@Injectable()
export class LastPerformanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly exercises: ExercisesService,
  ) {}

  /**
   * Two queries, always - not two per exercise. See the comment on the raw
   * query for why that needs `DISTINCT ON`, and docs/LEARNING.md for the
   * comparison with N `findFirst` calls.
   */
  async findMany(
    userId: string,
    exerciseIds: readonly string[],
  ): Promise<LastPerformancePage> {
    const ids = [...new Set(exerciseIds)];
    if (ids.length === 0) {
      return { items: [] };
    }

    // Authorization first, and for the whole batch: every id must be one this
    // user can see (the default library or their own). Archived ones are
    // allowed - that is the point of this endpoint existing separately from
    // `assertUsableInPlan`. Anything else is a 404.
    await this.exercises.assertVisible(userId, ids);

    const latest = await this.findLatestSessions(userId, ids);
    const sets = await this.findSets(latest);

    return { items: ids.map((id) => this.assemble(id, latest, sets)) };
  }

  /**
   * One row per exercise: the latest finished session containing a working
   * set of it.
   *
   * **Why raw SQL, the only place in this codebase that uses it.** The
   * question is "the top row of each group", and Postgres answers it in one
   * index-ordered pass with `DISTINCT ON (s."exerciseId")`: it keeps the
   * first row per exercise in the `ORDER BY` it is given, so the ordering is
   * the selection. Prisma's query API has no `DISTINCT ON` and no lateral
   * join, so the alternatives are N `findFirst` calls (one round trip per
   * exercise - 20 of them on a history screen) or fetching every qualifying
   * session and picking in JavaScript (unbounded transfer). This is a fixed
   * two queries regardless of the batch size.
   *
   * **Why it is injection-safe.** This is a Prisma tagged template, not a
   * string. Every `${}` becomes a bound parameter ($1, $2, ...) in the
   * prepared statement, and `Prisma.join(ids)` expands to one placeholder per
   * id rather than to text - so an id is data to Postgres and can never be
   * parsed as SQL, however it was spelled. There is no concatenation
   * anywhere, and `$queryRawUnsafe` is not used. The ids have also already
   * been validated as UUIDs by the DTO and checked for visibility above;
   * neither is what makes this safe, they are just the layers in front of it.
   */
  private async findLatestSessions(
    userId: string,
    ids: readonly string[],
  ): Promise<Map<string, LatestSessionRow>> {
    const rows = await this.prisma.$queryRaw<unknown[]>`
      SELECT DISTINCT ON (s."exerciseId")
             s."exerciseId"   AS "exerciseId",
             s."sessionId"    AS "sessionId",
             w."startedAt"    AS "startedAt",
             w."splitDayName" AS "splitDayName"
        FROM "SetLog" s
        JOIN "WorkoutSession" w ON w."id" = s."sessionId"
       WHERE w."userId" = ${userId}
         AND w."endedAt" IS NOT NULL
         AND s."isWarmup" = FALSE
         AND s."exerciseId" IN (${Prisma.join([...ids])})
       ORDER BY s."exerciseId", w."startedAt" DESC, w."id" DESC
    `;

    return new Map(parseLatestRows(rows).map((row) => [row.exerciseId, row]));
  }

  /**
   * All the sets of the winning (session, exercise) pairs, in one query.
   *
   * Bounded by construction: at most 20 ids, so at most 20 pairs, and a
   * session caps an exercise at 20 sets - 400 rows worst case.
   */
  private async findSets(
    latest: Map<string, LatestSessionRow>,
  ): Promise<Map<string, LastPerformanceSet[]>> {
    const pairs = [...latest.values()];
    // An empty `OR: []` matches every row, so this guard is load-bearing,
    // not an optimisation.
    if (pairs.length === 0) {
      return new Map();
    }

    const rows = (await this.prisma.setLog.findMany({
      where: {
        OR: pairs.map((pair) => ({
          sessionId: pair.sessionId,
          exerciseId: pair.exerciseId,
        })),
      },
      select: {
        sessionId: true,
        exerciseId: true,
        setNumber: true,
        weight: true,
        reps: true,
        rpe: true,
        isWarmup: true,
      },
      orderBy: { setNumber: 'asc' },
    })) as SetRow[];

    const byPair = new Map<string, LastPerformanceSet[]>();
    for (const row of rows) {
      const key = pairKey(row.sessionId, row.exerciseId);
      const bucket = byPair.get(key);
      const set: LastPerformanceSet = {
        setNumber: row.setNumber,
        weight: row.weight,
        reps: row.reps,
        rpe: row.rpe,
        isWarmup: row.isWarmup,
      };
      if (bucket) {
        bucket.push(set);
      } else {
        byPair.set(key, [set]);
      }
    }

    return byPair;
  }

  private assemble(
    exerciseId: string,
    latest: Map<string, LatestSessionRow>,
    sets: Map<string, LastPerformanceSet[]>,
  ): LastPerformanceItem {
    const session = latest.get(exerciseId);
    if (!session) {
      return { exerciseId, lastPerformance: null };
    }

    const own = sets.get(pairKey(session.sessionId, exerciseId)) ?? [];
    const topSet = heaviestWorkingSet(own);

    // The raw query only returns a session that has a working set of this
    // exercise, so both of these are unreachable unless the two queries
    // disagree (a set deleted between them). Treating it as "no history" is
    // the honest answer in that case.
    if (own.length === 0 || !topSet) {
      return { exerciseId, lastPerformance: null };
    }

    return {
      exerciseId,
      lastPerformance: {
        sessionId: session.sessionId,
        startedAt: session.startedAt,
        splitDayName: session.splitDayName,
        sets: own,
        topSet: { weight: topSet.weight, reps: topSet.reps },
      },
    };
  }
}

/**
 * The top set: heaviest first, then most reps at that weight. Warm-ups are
 * excluded by the flag and not by the weight - one mislabelled set should not
 * change the headline number.
 */
function heaviestWorkingSet(
  sets: readonly LastPerformanceSet[],
): LastPerformanceSet | null {
  return sets
    .filter((set) => !set.isWarmup)
    .reduce<LastPerformanceSet | null>((best, set) => {
      if (!best) return set;
      if (set.weight > best.weight) return set;
      if (set.weight === best.weight && set.reps > best.reps) return set;
      return best;
    }, null);
}

/**
 * Runtime validation of the raw result. A 500 is the right answer if it ever
 * fires: it means the SQL and this type have drifted apart, which is a bug
 * here and not something the client did.
 */
function parseLatestRows(rows: unknown[]): LatestSessionRow[] {
  return rows.map((row) => {
    if (
      typeof row !== 'object' ||
      row === null ||
      typeof (row as LatestSessionRow).exerciseId !== 'string' ||
      typeof (row as LatestSessionRow).sessionId !== 'string' ||
      !((row as LatestSessionRow).startedAt instanceof Date) ||
      !(
        (row as LatestSessionRow).splitDayName === null ||
        typeof (row as LatestSessionRow).splitDayName === 'string'
      )
    ) {
      throw new InternalServerErrorException(
        'Unexpected row shape from the last-performance query',
      );
    }
    return row as LatestSessionRow;
  });
}
