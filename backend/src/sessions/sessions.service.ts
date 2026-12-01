import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ExercisesService } from '../exercises/exercises.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  SplitDayExerciseRow,
  SplitDayExerciseView,
  splitDayExerciseSelect,
  toSplitDayExerciseView,
} from '../splits/split-select';
import { CreateSessionDto } from './dto/create-session.dto';
import { CreateSetDto } from './dto/create-set.dto';
import {
  DEFAULT_SESSION_PAGE_SIZE,
  ListSessionsQueryDto,
} from './dto/list-sessions-query.dto';
import { UpdateSessionDto } from './dto/update-session.dto';
import { UpdateSetDto } from './dto/update-set.dto';
import {
  SessionDetailRow,
  SessionDetailView,
  SessionSummaryRow,
  SessionSummaryView,
  cursorWhere,
  decodeSessionCursor,
  encodeSessionCursor,
  sessionDetailSelect,
  sessionSummarySelect,
  toSessionDetailView,
  toSessionSummaryView,
} from './session-select';

/**
 * Hard caps on one session. Unlike splits these are not about response size
 * alone - they are what makes "no pagination inside a session" true. 20 sets
 * on one lift is already absurd (a drop-set pyramid is maybe 8), and 200 sets
 * in one workout is more than anyone does in three hours.
 */
export const MAX_SETS_PER_EXERCISE = 20;
export const MAX_SETS_PER_SESSION = 200;

const SESSION_NOT_FOUND = 'Session not found';
const SET_NOT_FOUND = 'Set not found';
const SET_ID_IN_USE = 'Set id already used';

/**
 * Prisma's known-request errors carry a stable `code`. Matched by shape here
 * for the same reason AllExceptionsFilter does it: the generated client is
 * ESM and regenerated on every install, and a plain object keeps the unit
 * test honest.
 */
interface PrismaKnownError {
  code: string;
  meta?: unknown;
}

function isPrismaKnownError(error: unknown): error is PrismaKnownError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code: unknown }).code === 'string'
  );
}

/**
 * Which unique constraint did a P2002 come from?
 *
 * Prisma 7 behind `@prisma/adapter-pg` does **not** fill in `meta.target`;
 * it passes the driver's error through, with the violated index's name at
 * `meta.driverAdapterError.cause.constraint.index` (captured from the live
 * database, not guessed). `meta.target` is still read as a fallback for the
 * non-adapter path and for whatever a future version does.
 *
 * Returns the constraint's name, or '' when the shape is unrecognised.
 */
function uniqueConstraintName(error: unknown): string {
  if (!isPrismaKnownError(error) || error.code !== 'P2002') {
    return '';
  }

  const meta = error.meta as
    | {
        target?: unknown;
        driverAdapterError?: {
          cause?: { constraint?: { index?: unknown } };
        };
      }
    | undefined;

  const index = meta?.driverAdapterError?.cause?.constraint?.index;
  if (typeof index === 'string') {
    return index;
  }

  const target = meta?.target;
  if (Array.isArray(target)) {
    return target.join(',');
  }
  return typeof target === 'string' ? target : '';
}

/**
 * True for a unique violation caused by the *primary key* - a
 * client-supplied set id that is already taken - and false for the
 * (sessionId, exerciseId, setNumber) one, which is the append race and has
 * to keep its own error.
 *
 * SetLog has exactly those two unique constraints, so "names setNumber" is
 * enough to tell them apart under either error shape; an unrecognised shape
 * is treated as not-the-id, so the error bubbles unchanged rather than being
 * relabelled on a guess.
 */
function isSetIdCollision(error: unknown): boolean {
  const name = uniqueConstraintName(error);
  if (name === '') {
    return false;
  }
  return !name.includes('setNumber');
}

export interface SessionDetailWithPlan extends SessionDetailView {
  /**
   * Present only while the session is active and its split day still exists.
   * Absent, rather than null, so a finished session's payload does not carry
   * a field the app would have to ignore.
   */
  plan?: SplitDayExerciseView[];
}

export interface AddSetResult {
  /**
   * False when the request was recognised as a retry of one already applied,
   * which is what the controller turns into a 200 instead of a 201.
   */
  created: boolean;
  session: SessionDetailWithPlan;
}

export interface SessionPage {
  items: SessionSummaryView[];
  nextCursor: string | null;
}

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    // Same seam splits uses: "may this user log this exercise" is one rule,
    // and it lives with exercises.
    private readonly exercises: ExercisesService,
  ) {}

  // -------------------------------------------------------------- sessions

  /**
   * Start a workout.
   *
   * Two things happen here that are worth understanding:
   *
   * 1. **One active session per user.** A second `POST` while one is running
   *    is a 409 carrying the active session's id and startedAt, so the app
   *    can offer "Resume or discard" instead of silently creating a second
   *    one. This is enforced in the service, not the database: the natural
   *    constraint is a *partial* unique index (`WHERE "endedAt" IS NULL`),
   *    which Prisma's schema language cannot express, so adding it by raw SQL
   *    would show up as drift on every `migrate diff`. The race that leaves
   *    open is documented in docs/SECURITY.md.
   *
   * 2. **Snapshots.** `splitName` and `splitDayName` are copied onto the
   *    session row now and never refreshed. Renaming "Push" to "Push A"
   *    tomorrow, or deleting the split entirely, leaves this session's
   *    history intact - which is the whole reason the columns exist.
   */
  async create(
    userId: string,
    dto: CreateSessionDto,
  ): Promise<SessionDetailWithPlan> {
    const active = await this.prisma.workoutSession.findFirst({
      where: { userId, endedAt: null },
      select: { id: true, startedAt: true },
      // If the invariant were ever broken (see the race above), resuming the
      // newest one is the least surprising behaviour.
      orderBy: { startedAt: 'desc' },
    });

    if (active) {
      throw new ConflictException({
        message:
          'You already have a session in progress. Finish or discard it first.',
        details: {
          activeSessionId: active.id,
          startedAt: active.startedAt.toISOString(),
        },
      });
    }

    const day = dto.splitDayId
      ? await this.findSplitDayOrFail(userId, dto.splitDayId)
      : null;

    const row = await this.prisma.workoutSession.create({
      // userId from the verified token, never the body.
      data: {
        userId,
        splitDayId: day?.id ?? null,
        splitName: day?.split.name ?? null,
        splitDayName: day?.name ?? null,
      },
      select: sessionDetailSelect,
    });

    return this.withPlan(toSessionDetailView(row as SessionDetailRow));
  }

  /**
   * The screen the mobile app opens on. Returns `{ session: null }` rather
   * than a 404 when nothing is running: "no active session" is a normal
   * answer to this question, not an error.
   */
  async findActive(userId: string): Promise<SessionDetailWithPlan | null> {
    const row = await this.prisma.workoutSession.findFirst({
      where: { userId, endedAt: null },
      select: sessionDetailSelect,
      orderBy: { startedAt: 'desc' },
    });

    if (!row) {
      return null;
    }

    return this.withPlan(toSessionDetailView(row as SessionDetailRow));
  }

  /**
   * Workout history, newest first, cursor-paginated.
   *
   * `limit + 1` rows are fetched and the extra one is dropped: that is how
   * the endpoint knows whether a next page exists without a second `count`
   * query. `nextCursor` is null exactly when it does not.
   */
  async list(
    userId: string,
    query: ListSessionsQueryDto,
  ): Promise<SessionPage> {
    const limit = query.limit ?? DEFAULT_SESSION_PAGE_SIZE;
    const cursor = query.cursor ? decodeSessionCursor(query.cursor) : undefined;

    const rows = await this.prisma.workoutSession.findMany({
      where: { userId, ...cursorWhere(cursor) },
      select: sessionSummarySelect,
      // The tiebreak on id has to match the one in cursorWhere, or the
      // boundary between two pages could skip or repeat a row.
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page.at(-1);

    return {
      items: page.map((row) => toSessionSummaryView(row as SessionSummaryRow)),
      nextCursor:
        hasMore && last
          ? encodeSessionCursor({ startedAt: last.startedAt, id: last.id })
          : null,
    };
  }

  async findOne(
    userId: string,
    sessionId: string,
  ): Promise<SessionDetailWithPlan> {
    const row = await this.prisma.workoutSession.findFirst({
      // Ownership is part of the query, so there is no moment at which the
      // row is fetched but not yet authorized.
      where: { id: sessionId, userId },
      select: sessionDetailSelect,
    });

    if (!row) {
      throw new NotFoundException(SESSION_NOT_FOUND);
    }

    return this.withPlan(toSessionDetailView(row as SessionDetailRow));
  }

  /**
   * Notes only, and allowed on a finished session: fixing a typo in the
   * evening after a morning workout is the normal case, not an edge case.
   */
  async update(
    userId: string,
    sessionId: string,
    dto: UpdateSessionDto,
  ): Promise<SessionDetailWithPlan> {
    await this.assertSessionOrFail(userId, sessionId);

    const row = await this.prisma.workoutSession.update({
      where: { id: sessionId },
      // An absent `notes` is "leave it alone", not "clear it" - an empty
      // string is how a client clears them.
      data: dto.notes === undefined ? {} : { notes: dto.notes },
      select: sessionDetailSelect,
    });

    return this.withPlan(toSessionDetailView(row as SessionDetailRow));
  }

  /**
   * Finish a workout.
   *
   * Idempotent: finishing an already-finished session is a 200 with the
   * original `endedAt` untouched, because a flaky mobile connection retrying
   * the request must not rewrite the duration of a workout that ended an hour
   * ago.
   *
   * Finishing with no sets is a 409: an empty session is not history, it is a
   * session the user should discard. `DELETE /sessions/:id` does that.
   */
  async finish(
    userId: string,
    sessionId: string,
  ): Promise<SessionDetailWithPlan> {
    const existing = await this.prisma.workoutSession.findFirst({
      where: { id: sessionId, userId },
      select: {
        id: true,
        endedAt: true,
        _count: { select: { setLogs: true } },
      },
    });

    if (!existing) {
      throw new NotFoundException(SESSION_NOT_FOUND);
    }

    if (existing.endedAt === null) {
      if (existing._count.setLogs === 0) {
        throw new ConflictException(
          'No sets logged, discard the session instead',
        );
      }

      await this.prisma.workoutSession.update({
        where: { id: sessionId },
        data: { endedAt: new Date() },
        select: { id: true },
      });
    }

    return this.findOne(userId, sessionId);
  }

  /**
   * Discard a session. The sets go with it (`SetLog.session` is
   * onDelete: Cascade); the exercises do not (`SetLog.exercise` is Restrict,
   * but that only blocks deleting the *exercise*).
   */
  async remove(userId: string, sessionId: string): Promise<void> {
    await this.assertSessionOrFail(userId, sessionId);
    await this.prisma.workoutSession.delete({ where: { id: sessionId } });
  }

  // ------------------------------------------------------------------ sets

  /**
   * Log a set.
   *
   * The exercise does not have to be on the session's split day - deciding
   * mid-workout to add curls is normal - but it does have to be one the user
   * may use: visible and not archived, checked by the same
   * `assertUsableInPlan` the split endpoints use, with the same 404.
   *
   * `setNumber` is the server's: max + 1 for this exercise in this session.
   * Like the split `orderIndex` append, the read and the insert are separate
   * queries, so two simultaneous logs of the same lift can compute the same
   * number - but here `@@unique([sessionId, exerciseId, setNumber])` catches
   * it and AllExceptionsFilter turns the P2002 into a 409. Losing that race
   * means retrying one tap.
   */
  async addSet(
    userId: string,
    sessionId: string,
    dto: CreateSetDto,
  ): Promise<AddSetResult> {
    await this.assertSessionOrFail(userId, sessionId);
    await this.exercises.assertUsableInPlan(userId, [dto.exerciseId]);

    // Before doing anything: has this exact request already been applied?
    if (dto.id !== undefined && (await this.isReplay(userId, sessionId, dto))) {
      return { created: false, session: await this.findOne(userId, sessionId) };
    }

    const [sessionTotal, perExercise] = await Promise.all([
      this.prisma.setLog.count({ where: { sessionId } }),
      this.prisma.setLog.aggregate({
        where: { sessionId, exerciseId: dto.exerciseId },
        _max: { setNumber: true },
        _count: { _all: true },
      }),
    ]);

    if (sessionTotal >= MAX_SETS_PER_SESSION) {
      throw new ConflictException(
        `A session can have at most ${MAX_SETS_PER_SESSION} sets`,
      );
    }

    if (perExercise._count._all >= MAX_SETS_PER_EXERCISE) {
      throw new ConflictException(
        `An exercise can have at most ${MAX_SETS_PER_EXERCISE} sets in one session`,
      );
    }

    try {
      await this.prisma.setLog.create({
        data: {
          // Present only when the client supplied an idempotency key;
          // otherwise Prisma's uuid default applies as before.
          ...(dto.id !== undefined ? { id: dto.id } : {}),
          sessionId,
          exerciseId: dto.exerciseId,
          // 1-based: "set 1" is what a lifter calls the first one.
          setNumber: (perExercise._max.setNumber ?? 0) + 1,
          weight: dto.weight,
          reps: dto.reps,
          rpe: dto.rpe ?? null,
          isWarmup: dto.isWarmup ?? false,
        },
        select: { id: true },
      });
    } catch (error) {
      /**
       * The one justified service-level catch of a Prisma error in this
       * codebase (CLAUDE.md says to let them bubble to
       * AllExceptionsFilter). It is justified because the error is not an
       * error here: two identical retries can arrive at the same moment,
       * both pass the `isReplay` check above - which is a read, so it cannot
       * be atomic with the insert - and then one of them loses on the
       * primary key. That loser is a *successful* retry, and the filter
       * cannot know it, because deciding needs a second look at the row that
       * won. So: on a collision on the id specifically, re-run the
       * comparison. Same answer either way round, which is what idempotent
       * means.
       */
      if (dto.id === undefined || !isSetIdCollision(error)) {
        throw error;
      }
      if (await this.isReplay(userId, sessionId, dto)) {
        return {
          created: false,
          session: await this.findOne(userId, sessionId),
        };
      }
      // The id exists but is not ours to compare - another user's row. One
      // generic 409, identical to the "different payload" one, so the
      // response says nothing about whose it is.
      throw new ConflictException(SET_ID_IN_USE);
    }

    // The whole session comes back rather than the one set: the active
    // workout screen has to re-render totals and the "last time" comparison
    // anyway, and one response saves the app a round trip after every tap.
    return { created: true, session: await this.findOne(userId, sessionId) };
  }

  /**
   * Has this exact set already been logged under the client's idempotency
   * key?
   *
   * Returns true for a retry (same id, same session, same numbers), throws a
   * 409 when the id is this user's but means something else, and returns
   * false when the id is unknown *to this user* - in which case the insert
   * below decides, and the database is the thing that knows whether the id is
   * taken globally.
   *
   * The lookup is scoped to `session: { userId }` on purpose: it is never
   * allowed to read another user's row, so no comparison this method makes
   * can depend on another user's data. The only thing a caller can learn
   * about somebody else's id is the generic 409 that the insert's collision
   * produces, which is unavoidable - the id is a primary key.
   */
  private async isReplay(
    userId: string,
    sessionId: string,
    dto: CreateSetDto,
  ): Promise<boolean> {
    const existing = await this.prisma.setLog.findFirst({
      where: { id: dto.id, session: { userId } },
      select: {
        sessionId: true,
        exerciseId: true,
        weight: true,
        reps: true,
        rpe: true,
        isWarmup: true,
      },
    });

    if (!existing) {
      return false;
    }

    // The absent-field defaults have to match what `create` writes, or a
    // retry that omitted `rpe` would look like a different payload.
    const same =
      existing.sessionId === sessionId &&
      existing.exerciseId === dto.exerciseId &&
      existing.weight === dto.weight &&
      existing.reps === dto.reps &&
      existing.rpe === (dto.rpe ?? null) &&
      existing.isWarmup === (dto.isWarmup ?? false);

    if (!same) {
      throw new ConflictException(SET_ID_IN_USE);
    }

    return true;
  }

  /**
   * Edit a set's numbers. `exerciseId` and `setNumber` are not editable - see
   * UpdateSetDto for why.
   */
  async updateSet(
    userId: string,
    sessionId: string,
    setId: string,
    dto: UpdateSetDto,
  ): Promise<SessionDetailWithPlan> {
    await this.assertSetOrFail(userId, sessionId, setId);

    await this.prisma.setLog.update({
      where: { id: setId },
      data: {
        ...(dto.weight !== undefined ? { weight: dto.weight } : {}),
        ...(dto.reps !== undefined ? { reps: dto.reps } : {}),
        // `rpe: null` is a real instruction ("clear it"), distinct from the
        // field being absent, so this checks for undefined rather than
        // falsiness - 0 is not a valid RPE, but null is a valid value.
        ...(dto.rpe !== undefined ? { rpe: dto.rpe } : {}),
        ...(dto.isWarmup !== undefined ? { isWarmup: dto.isWarmup } : {}),
      },
      select: { id: true },
    });

    return this.findOne(userId, sessionId);
  }

  /**
   * Delete a set and close the gap it leaves.
   *
   * `setNumber` is contiguous and 1-based, so deleting set 2 of 3 has to pull
   * set 3 down to 2. The order of those updates is not a style choice:
   * `@@unique([sessionId, exerciseId, setNumber])` is checked per statement,
   * so moving them **in ascending order** is what keeps every intermediate
   * state collision-free. Pulling 3 -> 2 first works because 2 is already
   * gone; doing it the other way (highest first, 3 -> 2 while an old 2 still
   * existed) would violate the constraint.
   *
   * The delete and the renumbering are one `$transaction`: a session with two
   * sets both numbered 2, or a gap at 2, is a state no reader should ever
   * see.
   */
  async removeSet(
    userId: string,
    sessionId: string,
    setId: string,
  ): Promise<void> {
    const existing = await this.assertSetOrFail(userId, sessionId, setId);

    const later = await this.prisma.setLog.findMany({
      where: {
        sessionId,
        exerciseId: existing.exerciseId,
        setNumber: { gt: existing.setNumber },
      },
      select: { id: true, setNumber: true },
      // Ascending, deliberately - see the comment above.
      orderBy: { setNumber: 'asc' },
    });

    await this.prisma.$transaction([
      this.prisma.setLog.delete({ where: { id: setId } }),
      ...later.map((set) =>
        this.prisma.setLog.update({
          where: { id: set.id },
          data: { setNumber: set.setNumber - 1 },
        }),
      ),
    ]);
  }

  // -------------------------------------------------- ownership and bounds

  /**
   * The authorization story for this resource, in two helpers with the same
   * shape as the split ones: the chain is expressed as relation filters
   * *inside* the query, so the database returns a row only if the caller owns
   * the whole chain, and every failure is a 404 with a fixed message. A 403
   * would confirm that an id exists, which is exactly what someone probing
   * for ids wants to learn.
   */
  private async assertSessionOrFail(
    userId: string,
    sessionId: string,
  ): Promise<void> {
    const row = await this.prisma.workoutSession.findFirst({
      where: { id: sessionId, userId },
      select: { id: true },
    });

    if (!row) {
      throw new NotFoundException(SESSION_NOT_FOUND);
    }
  }

  private async assertSetOrFail(
    userId: string,
    sessionId: string,
    setId: string,
  ): Promise<{ exerciseId: string; setNumber: number }> {
    const row = await this.prisma.setLog.findFirst({
      // set -> session -> user, in one query. A real set id under another
      // session - even the caller's own other session - is a 404, which is
      // the chain check rather than the ownership check.
      where: { id: setId, sessionId, session: { userId } },
      // Both columns are needed by removeSet to renumber what follows.
      select: { exerciseId: true, setNumber: true },
    });

    if (!row) {
      throw new NotFoundException(SET_NOT_FOUND);
    }

    return row;
  }

  /**
   * The day a session is started from, with its split, scoped to the user in
   * one query: day -> split -> user. A day id belonging to someone else's
   * split is a 404, not a session with a stolen name on it.
   */
  private async findSplitDayOrFail(
    userId: string,
    splitDayId: string,
  ): Promise<{ id: string; name: string; split: { name: string } }> {
    const row = await this.prisma.splitDay.findFirst({
      where: { id: splitDayId, split: { userId } },
      select: { id: true, name: true, split: { select: { name: true } } },
    });

    if (!row) {
      throw new NotFoundException('Split day not found');
    }

    return row;
  }

  /**
   * Attaches the plan - the split day's exercises and targets - to an active
   * session, so the app can show what is left to do without a second request.
   *
   * Only for an active session, and only if the day still exists: a finished
   * session is history and the plan is no longer actionable, and a deleted
   * day has nulled `splitDayId` while `splitDayName` survives (that is the
   * snapshot doing its job).
   */
  private async withPlan(
    session: SessionDetailView,
  ): Promise<SessionDetailWithPlan> {
    if (session.endedAt !== null || session.splitDayId === null) {
      return session;
    }

    const rows = await this.prisma.splitDayExercise.findMany({
      where: { splitDayId: session.splitDayId },
      select: splitDayExerciseSelect,
      orderBy: { orderIndex: 'asc' },
    });

    return {
      ...session,
      plan: rows.map((row) =>
        toSplitDayExerciseView(row as SplitDayExerciseRow),
      ),
    };
  }
}
