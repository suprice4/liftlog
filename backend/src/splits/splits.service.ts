import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ExercisesService } from '../exercises/exercises.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSplitDto } from './dto/create-split.dto';
import { CreateSplitDayDto } from './dto/create-split-day.dto';
import { CreateSplitDayExerciseDto } from './dto/create-split-day-exercise.dto';
import { UpdateSplitDto } from './dto/update-split.dto';
import { UpdateSplitDayDto } from './dto/update-split-day.dto';
import { UpdateSplitDayExerciseDto } from './dto/update-split-day-exercise.dto';
import {
  normalizeSplitName,
  SplitDayExerciseRow,
  SplitDayExerciseView,
  SplitDayRow,
  SplitDayView,
  SplitDetailRow,
  SplitDetailView,
  SplitSummaryRow,
  SplitSummaryView,
  splitDayExerciseSelect,
  splitDaySelect,
  splitDetailSelect,
  splitSummarySelect,
  toSplitDayExerciseView,
  toSplitDayView,
  toSplitDetailView,
  toSplitSummaryView,
} from './split-select';

/**
 * Hard caps, so "these lists are bounded, therefore unpaginated" is a fact
 * rather than a hope - the same argument as MAX_CUSTOM_EXERCISES. The worst
 * case for one `GET /splits/:id` is 14 x 20 = 280 entry rows, and for
 * `GET /splits` it is 20 summary rows.
 *
 * The numbers are generous for a real lifter: nobody runs a 15-day split or
 * 21 exercises in one session.
 */
export const MAX_SPLITS_PER_USER = 20;
export const MAX_DAYS_PER_SPLIT = 14;
export const MAX_EXERCISES_PER_DAY = 20;

const SPLIT_NOT_FOUND = 'Split not found';
const DAY_NOT_FOUND = 'Split day not found';
const ENTRY_NOT_FOUND = 'Split day exercise not found';

@Injectable()
export class SplitsService {
  constructor(
    private readonly prisma: PrismaService,
    // Injected rather than re-implemented: "which exercises may this user
    // put in a plan" is one rule, and it lives with exercises.
    private readonly exercises: ExercisesService,
  ) {}

  // ---------------------------------------------------------------- splits

  /**
   * Create a split, optionally with its whole tree of days and exercises.
   *
   * The writes are a single Prisma nested `create`. Prisma runs nested writes
   * in one transaction, so there is no explicit `$transaction` here and
   * nothing can leave a half-built split behind: either the split, all its
   * days and all their entries exist, or none of them do.
   *
   * The reads that *validate* the tree happen before that write, and
   * deliberately outside it: they are the checks whose failure must produce a
   * 404 or a 409, and keeping them out of the transaction keeps the write
   * short. The cost is a race (an exercise archived in the millisecond
   * between the check and the insert), which would leave an entry pointing at
   * an archived exercise - harmless, and every read path tolerates it.
   */
  async create(userId: string, dto: CreateSplitDto): Promise<SplitDetailView> {
    const days = dto.days ?? [];

    // Belt and braces: @ArrayMaxSize on the DTO already rejects an oversized
    // tree with a 400 before this runs. This keeps the limit true for any
    // future caller that is not an HTTP request.
    if (days.length > MAX_DAYS_PER_SPLIT) {
      throw new ConflictException(
        `A split can have at most ${MAX_DAYS_PER_SPLIT} days`,
      );
    }

    for (const day of days) {
      const exercises = day.exercises ?? [];

      if (exercises.length > MAX_EXERCISES_PER_DAY) {
        throw new ConflictException(
          `A day can have at most ${MAX_EXERCISES_PER_DAY} exercises`,
        );
      }

      const ids = exercises.map((entry) => entry.exerciseId);
      if (new Set(ids).size !== ids.length) {
        throw new ConflictException(
          `"${day.name}" lists the same exercise twice`,
        );
      }
    }

    // One query for every exercise in the tree: visible to this user and not
    // archived, or 404.
    await this.exercises.assertUsableInPlan(
      userId,
      days.flatMap((day) => (day.exercises ?? []).map((e) => e.exerciseId)),
    );

    await this.assertUnderSplitLimit(userId);

    const row = await this.prisma.split.create({
      // userId comes from the verified token, never the body.
      data: {
        userId,
        name: normalizeSplitName(dto.name),
        days: {
          create: days.map((day, dayIndex) => ({
            name: day.name,
            // The server owns ordering: position in the array, not a number
            // the client sent.
            orderIndex: dayIndex,
            exercises: {
              create: (day.exercises ?? []).map((entry, entryIndex) => ({
                exerciseId: entry.exerciseId,
                orderIndex: entryIndex,
                targetSets: entry.targetSets,
                targetRepsMin: entry.targetRepsMin,
                targetRepsMax: entry.targetRepsMax,
              })),
            },
          })),
        },
      },
      select: splitDetailSelect,
    });

    return toSplitDetailView(row as SplitDetailRow);
  }

  /**
   * Newest first, with a day count instead of the tree. Not paginated: at
   * most MAX_SPLITS_PER_USER rows exist, and the mobile app shows all of them
   * on one screen.
   */
  async list(userId: string): Promise<SplitSummaryView[]> {
    const rows = await this.prisma.split.findMany({
      where: { userId },
      select: splitSummarySelect,
      orderBy: { createdAt: 'desc' },
    });

    return rows.map((row) => toSplitSummaryView(row as SplitSummaryRow));
  }

  async findOne(userId: string, splitId: string): Promise<SplitDetailView> {
    const row = await this.prisma.split.findFirst({
      // The ownership check is part of this query, not a second one: there is
      // no moment at which the row has been fetched but not yet authorized.
      where: { id: splitId, userId },
      select: splitDetailSelect,
    });

    if (!row) {
      throw new NotFoundException(SPLIT_NOT_FOUND);
    }

    return toSplitDetailView(row as SplitDetailRow);
  }

  async update(
    userId: string,
    splitId: string,
    dto: UpdateSplitDto,
  ): Promise<SplitSummaryView> {
    await this.assertSplitOrFail(userId, splitId);

    const row = await this.prisma.split.update({
      where: { id: splitId },
      data: { name: normalizeSplitName(dto.name) },
      select: splitSummarySelect,
    });

    return toSplitSummaryView(row as SplitSummaryRow);
  }

  /**
   * Cascades the plan: days and their entries go with the split (both
   * relations are onDelete: Cascade). History does not - a WorkoutSession's
   * `splitDayId` is onDelete: SetNull, so past sessions survive with a null
   * link. Task 6 will snapshot the day name onto the session so history can
   * still show "Push A" afterwards.
   */
  async remove(userId: string, splitId: string): Promise<void> {
    await this.assertSplitOrFail(userId, splitId);
    await this.prisma.split.delete({ where: { id: splitId } });
  }

  // ------------------------------------------------------------------ days

  async addDay(
    userId: string,
    splitId: string,
    dto: CreateSplitDayDto,
  ): Promise<SplitDayView> {
    await this.assertSplitOrFail(userId, splitId);

    const position = await this.nextDayPosition(splitId);

    const row = await this.prisma.splitDay.create({
      data: { splitId, name: dto.name, orderIndex: position },
      select: splitDaySelect,
    });

    return toSplitDayView(row as SplitDayRow);
  }

  async updateDay(
    userId: string,
    splitId: string,
    dayId: string,
    dto: UpdateSplitDayDto,
  ): Promise<SplitDayView> {
    await this.assertDayOrFail(userId, splitId, dayId);

    const row = await this.prisma.splitDay.update({
      where: { id: dayId },
      data: { name: dto.name },
      select: splitDaySelect,
    });

    return toSplitDayView(row as SplitDayRow);
  }

  /**
   * The remaining days keep their `orderIndex` values, so deleting day 1 of
   * 3 leaves 0 and 2. That is intentional: only the relative order matters,
   * every read sorts by the column, and renumbering would mean writing rows
   * nobody asked to change. The next reorder closes the gaps.
   */
  async removeDay(
    userId: string,
    splitId: string,
    dayId: string,
  ): Promise<void> {
    await this.assertDayOrFail(userId, splitId, dayId);
    await this.prisma.splitDay.delete({ where: { id: dayId } });
  }

  async reorderDays(
    userId: string,
    splitId: string,
    dayIds: string[],
  ): Promise<SplitDayView[]> {
    await this.assertSplitOrFail(userId, splitId);

    const current = await this.prisma.splitDay.findMany({
      where: { splitId },
      select: { id: true },
      orderBy: { orderIndex: 'asc' },
    });

    assertExactPermutation(
      current.map((day) => day.id),
      dayIds,
      'day',
    );

    // One transaction: a reorder that applied to half the days would leave
    // the split in an order the user never asked for. The array form is used
    // rather than an interactive callback because these updates do not
    // depend on each other's results.
    await this.prisma.$transaction(
      dayIds.map((id, index) =>
        this.prisma.splitDay.update({
          where: { id },
          data: { orderIndex: index },
        }),
      ),
    );

    const rows = await this.prisma.splitDay.findMany({
      where: { splitId },
      select: splitDaySelect,
      orderBy: { orderIndex: 'asc' },
    });

    return rows.map((row) => toSplitDayView(row as SplitDayRow));
  }

  // --------------------------------------------------------------- entries

  async addEntry(
    userId: string,
    splitId: string,
    dayId: string,
    dto: CreateSplitDayExerciseDto,
  ): Promise<SplitDayExerciseView> {
    await this.assertDayOrFail(userId, splitId, dayId);
    await this.exercises.assertUsableInPlan(userId, [dto.exerciseId]);

    const duplicate = await this.prisma.splitDayExercise.findFirst({
      where: { splitDayId: dayId, exerciseId: dto.exerciseId },
      select: { id: true },
    });

    // Checked here so the message is worth reading. The
    // @@unique([splitDayId, exerciseId]) constraint is the backstop for two
    // simultaneous adds, and AllExceptionsFilter maps its P2002 to the same
    // 409 - so the status code is identical either way.
    if (duplicate) {
      throw new ConflictException('That exercise is already on this day');
    }

    const position = await this.nextEntryPosition(dayId);

    const row = await this.prisma.splitDayExercise.create({
      data: {
        splitDayId: dayId,
        exerciseId: dto.exerciseId,
        orderIndex: position,
        targetSets: dto.targetSets,
        targetRepsMin: dto.targetRepsMin,
        targetRepsMax: dto.targetRepsMax,
      },
      select: splitDayExerciseSelect,
    });

    return toSplitDayExerciseView(row as SplitDayExerciseRow);
  }

  async updateEntry(
    userId: string,
    splitId: string,
    dayId: string,
    entryId: string,
    dto: UpdateSplitDayExerciseDto,
  ): Promise<SplitDayExerciseView> {
    const existing = await this.assertEntryOrFail(
      userId,
      splitId,
      dayId,
      entryId,
    );

    // The DTO's @AtLeast cannot judge a PATCH that sends only one side of the
    // range, because the other side is in the database. Merge, then check.
    const targetRepsMin = dto.targetRepsMin ?? existing.targetRepsMin;
    const targetRepsMax = dto.targetRepsMax ?? existing.targetRepsMax;

    if (targetRepsMin > targetRepsMax) {
      throw new BadRequestException(
        'targetRepsMax must be greater than or equal to targetRepsMin',
      );
    }

    const row = await this.prisma.splitDayExercise.update({
      where: { id: entryId },
      data: {
        ...(dto.targetSets !== undefined ? { targetSets: dto.targetSets } : {}),
        ...(dto.targetRepsMin !== undefined ? { targetRepsMin } : {}),
        ...(dto.targetRepsMax !== undefined ? { targetRepsMax } : {}),
      },
      select: splitDayExerciseSelect,
    });

    return toSplitDayExerciseView(row as SplitDayExerciseRow);
  }

  async removeEntry(
    userId: string,
    splitId: string,
    dayId: string,
    entryId: string,
  ): Promise<void> {
    await this.assertEntryOrFail(userId, splitId, dayId, entryId);
    await this.prisma.splitDayExercise.delete({ where: { id: entryId } });
  }

  async reorderEntries(
    userId: string,
    splitId: string,
    dayId: string,
    entryIds: string[],
  ): Promise<SplitDayExerciseView[]> {
    await this.assertDayOrFail(userId, splitId, dayId);

    const current = await this.prisma.splitDayExercise.findMany({
      where: { splitDayId: dayId },
      select: { id: true },
      orderBy: { orderIndex: 'asc' },
    });

    assertExactPermutation(
      current.map((entry) => entry.id),
      entryIds,
      'exercise',
    );

    await this.prisma.$transaction(
      entryIds.map((id, index) =>
        this.prisma.splitDayExercise.update({
          where: { id },
          data: { orderIndex: index },
        }),
      ),
    );

    const rows = await this.prisma.splitDayExercise.findMany({
      where: { splitDayId: dayId },
      select: splitDayExerciseSelect,
      orderBy: { orderIndex: 'asc' },
    });

    return rows.map((row) =>
      toSplitDayExerciseView(row as SplitDayExerciseRow),
    );
  }

  // -------------------------------------------------- ownership and bounds

  /**
   * The three helpers below are the whole authorization story for this
   * resource, and they share one shape: the ownership chain is expressed as
   * relation filters *inside the query*, so the database returns the row only
   * if the caller owns the whole chain. Nothing is fetched and then checked in
   * JavaScript, which is the pattern that produces "forgot the second if"
   * bugs.
   *
   * Every failure is a 404 with a fixed message, never a 403: a 403 would
   * confirm that the id exists, which is exactly what someone probing for ids
   * wants to know. A day id that belongs to another user's split - or to this
   * user's *other* split - is equally "not found" here.
   */
  private async assertSplitOrFail(
    userId: string,
    splitId: string,
  ): Promise<void> {
    const row = await this.prisma.split.findFirst({
      where: { id: splitId, userId },
      select: { id: true },
    });

    if (!row) {
      throw new NotFoundException(SPLIT_NOT_FOUND);
    }
  }

  private async assertDayOrFail(
    userId: string,
    splitId: string,
    dayId: string,
  ): Promise<void> {
    const row = await this.prisma.splitDay.findFirst({
      // day -> split -> user, in one query.
      where: { id: dayId, splitId, split: { userId } },
      select: { id: true },
    });

    if (!row) {
      throw new NotFoundException(DAY_NOT_FOUND);
    }
  }

  private async assertEntryOrFail(
    userId: string,
    splitId: string,
    dayId: string,
    entryId: string,
  ): Promise<{ targetRepsMin: number; targetRepsMax: number }> {
    const row = await this.prisma.splitDayExercise.findFirst({
      // entry -> day -> split -> user, in one query.
      where: {
        id: entryId,
        splitDayId: dayId,
        splitDay: { splitId, split: { userId } },
      },
      // The rep range comes back because updateEntry has to merge a partial
      // body over it; nothing else needs the row.
      select: { targetRepsMin: true, targetRepsMax: true },
    });

    if (!row) {
      throw new NotFoundException(ENTRY_NOT_FOUND);
    }

    return row;
  }

  private async assertUnderSplitLimit(userId: string): Promise<void> {
    const count = await this.prisma.split.count({ where: { userId } });

    if (count >= MAX_SPLITS_PER_USER) {
      throw new ConflictException(
        `You can have at most ${MAX_SPLITS_PER_USER} splits`,
      );
    }
  }

  /**
   * Append position, and the day limit, in one aggregate query: `_max` gives
   * the next index and `_count` enforces the cap, so adding a day costs two
   * round trips (ownership + this) rather than three.
   *
   * `null` means the split has no days yet, so the first index is 0.
   *
   * Known race, accepted: two simultaneous adds can both read the same max
   * and both append at the same index. There is deliberately no unique
   * constraint on (splitId, orderIndex) - it would break reorder - so the
   * result is two days sharing a position until the next reorder, not an
   * error. For a single-user app that is not worth a serializable
   * transaction.
   */
  private async nextDayPosition(splitId: string): Promise<number> {
    const aggregate = await this.prisma.splitDay.aggregate({
      where: { splitId },
      _max: { orderIndex: true },
      _count: { _all: true },
    });

    if (aggregate._count._all >= MAX_DAYS_PER_SPLIT) {
      throw new ConflictException(
        `A split can have at most ${MAX_DAYS_PER_SPLIT} days`,
      );
    }

    return (aggregate._max.orderIndex ?? -1) + 1;
  }

  private async nextEntryPosition(dayId: string): Promise<number> {
    const aggregate = await this.prisma.splitDayExercise.aggregate({
      where: { splitDayId: dayId },
      _max: { orderIndex: true },
      _count: { _all: true },
    });

    if (aggregate._count._all >= MAX_EXERCISES_PER_DAY) {
      throw new ConflictException(
        `A day can have at most ${MAX_EXERCISES_PER_DAY} exercises`,
      );
    }

    return (aggregate._max.orderIndex ?? -1) + 1;
  }
}

/**
 * The reorder contract: the submitted list must be an exact permutation of
 * the ids that are currently there - same ids, same count, no duplicates.
 *
 * Checking the whole set rather than accepting a partial list is what makes
 * the rewrite to 0..n-1 safe. A missing id would silently keep its old index
 * and could collide; an extra id could belong to another user's split, and
 * updating by id alone would then write a row the caller does not own. So
 * this is an authorization check as much as a validation one: by the time any
 * `update` runs, every id in the request has been proved to belong to the
 * chain that was verified above.
 */
export function assertExactPermutation(
  currentIds: readonly string[],
  requestedIds: readonly string[],
  label: string,
): void {
  const requested = new Set(requestedIds);

  if (requested.size !== requestedIds.length) {
    throw new BadRequestException(`The ${label} order lists a duplicate id`);
  }

  if (requestedIds.length !== currentIds.length) {
    throw new BadRequestException(
      `The ${label} order must list all ${currentIds.length} ids exactly once`,
    );
  }

  for (const id of currentIds) {
    if (!requested.has(id)) {
      throw new BadRequestException(
        `The ${label} order must list all ${currentIds.length} ids exactly once`,
      );
    }
  }
}
