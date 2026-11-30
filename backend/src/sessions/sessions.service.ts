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

export interface SessionDetailWithPlan extends SessionDetailView {
  /**
   * Present only while the session is active and its split day still exists.
   * Absent, rather than null, so a finished session's payload does not carry
   * a field the app would have to ignore.
   */
  plan?: SplitDayExerciseView[];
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
  ): Promise<SessionDetailWithPlan> {
    await this.assertSessionOrFail(userId, sessionId);
    await this.exercises.assertUsableInPlan(userId, [dto.exerciseId]);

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

    await this.prisma.setLog.create({
      data: {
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

    // The whole session comes back rather than the one set: the active
    // workout screen has to re-render totals and the "last time" comparison
    // anyway, and one response saves the app a round trip after every tap.
    return this.findOne(userId, sessionId);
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
