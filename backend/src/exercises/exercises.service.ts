import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateExerciseDto } from './dto/create-exercise.dto';
import { ListExercisesQueryDto } from './dto/list-exercises-query.dto';
import { UpdateExerciseDto } from './dto/update-exercise.dto';
import {
  exerciseSelect,
  ExerciseRow,
  ExerciseView,
  normalizeExerciseName,
  toExerciseView,
} from './exercise-select';

/**
 * Cap on non-archived custom exercises per user.
 *
 * The list endpoint is exempt from pagination because it is bounded - but
 * "bounded" has to be enforced somewhere, or the exemption is just a hope.
 * 200 is far more than any real lifter needs (the default library is 35) and
 * keeps the worst-case response small.
 */
export const MAX_CUSTOM_EXERCISES = 200;

const DEFAULTS_ARE_READ_ONLY = 'Default exercises are read-only';

@Injectable()
export class ExercisesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The default library plus this user's own exercises, archived ones
   * excluded, sorted by name.
   *
   * Note the shape of the `where`: `OR: [{ userId: null }, { userId }]` is
   * the whole visibility rule, and it is applied on every read path in this
   * service. Another user's exercise is not "forbidden", it simply is not in
   * the result set - which is why the single-item lookups below can return
   * 404 without having to decide whether a 403 would leak something.
   */
  async list(
    userId: string,
    query: ListExercisesQueryDto,
  ): Promise<ExerciseView[]> {
    const rows = await this.prisma.exercise.findMany({
      where: {
        OR: [{ userId: null }, { userId }],
        archivedAt: null,
        ...(query.muscleGroup ? { muscleGroup: query.muscleGroup } : {}),
        ...(query.equipment ? { equipment: query.equipment } : {}),
        ...(query.search
          ? { name: { contains: query.search, mode: 'insensitive' } }
          : {}),
      },
      select: exerciseSelect,
      orderBy: { name: 'asc' },
    });

    return rows.map((row) => toExerciseView(row as ExerciseRow));
  }

  /**
   * Archived exercises are included here on purpose: a history screen showing
   * last month's session still has to render the name of a lift the user has
   * since retired.
   */
  async findOne(userId: string, id: string): Promise<ExerciseView> {
    return toExerciseView(await this.findVisibleOrFail(userId, id));
  }

  async create(userId: string, dto: CreateExerciseDto): Promise<ExerciseView> {
    const name = normalizeExerciseName(dto.name);

    await this.assertNameAvailable(userId, name);
    await this.assertUnderCustomLimit(userId);

    const row = await this.prisma.exercise.create({
      // userId comes from the verified token, never from the body, so one
      // user cannot create an exercise that belongs to another - or, by
      // passing null, add a row to the shared default library.
      data: {
        userId,
        name,
        muscleGroup: dto.muscleGroup,
        equipment: dto.equipment,
      },
      select: exerciseSelect,
    });

    return toExerciseView(row as ExerciseRow);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateExerciseDto,
  ): Promise<ExerciseView> {
    const existing = await this.findVisibleOrFail(userId, id);

    // 403, not 404: the user can see this row in their list, so pretending it
    // does not exist would be confusing rather than protective. Nothing is
    // leaked - every user sees the same default library.
    if (existing.userId === null) {
      throw new ForbiddenException(DEFAULTS_ARE_READ_ONLY);
    }
    // 404 for an archived one: it is no longer part of the user's plan, so
    // for the purposes of editing it is gone.
    if (existing.archivedAt !== null) {
      throw new NotFoundException('Exercise not found');
    }

    const name =
      dto.name === undefined ? undefined : normalizeExerciseName(dto.name);

    // Only re-check when the name actually changes, so a PATCH that edits
    // only the equipment does not collide with the exercise's own name.
    if (
      name !== undefined &&
      name.toLowerCase() !== existing.name.toLowerCase()
    ) {
      await this.assertNameAvailable(userId, name);
    }

    const row = await this.prisma.exercise.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(dto.muscleGroup !== undefined
          ? { muscleGroup: dto.muscleGroup }
          : {}),
        ...(dto.equipment !== undefined ? { equipment: dto.equipment } : {}),
      },
      select: exerciseSelect,
    });

    return toExerciseView(row as ExerciseRow);
  }

  /**
   * Archive or hard delete, depending on whether history points at it.
   *
   * This is the plan/history separation from CLAUDE.md in one method. A
   * SetLog must keep naming the exercise it was logged against, and
   * `SetLog.exercise` is `onDelete: Restrict` precisely so the database
   * refuses to let us break that. So when history exists we retire the
   * exercise instead: set `archivedAt`, and remove it from every split day
   * so it stops appearing in future workouts.
   *
   * Both writes go in one transaction. Half of this - rows removed from the
   * plan but the exercise still active, or archived but still scheduled -
   * would be worse than neither.
   */
  async remove(userId: string, id: string): Promise<void> {
    const existing = await this.findVisibleOrFail(userId, id);

    if (existing.userId === null) {
      throw new ForbiddenException(DEFAULTS_ARE_READ_ONLY);
    }
    // Already archived: nothing left to do. DELETE is idempotent, so this is
    // a 204 rather than a 404 - the caller's intent is already satisfied.
    if (existing.archivedAt !== null) {
      return;
    }

    const loggedSets = await this.prisma.setLog.count({
      where: { exerciseId: id },
    });

    if (loggedSets > 0) {
      await this.prisma.$transaction([
        this.prisma.splitDayExercise.deleteMany({ where: { exerciseId: id } }),
        this.prisma.exercise.update({
          where: { id },
          data: { archivedAt: new Date() },
        }),
      ]);
      return;
    }

    // No history, so the row can go. SplitDayExercise is onDelete: Cascade,
    // which removes the plan entries for us.
    await this.prisma.exercise.delete({ where: { id } });
  }

  /**
   * "Can these exercises be put into a plan?" - the check SplitsService runs
   * before attaching exercises to a split day.
   *
   * Two rules in one query: the exercise must be visible to the caller
   * (default library or their own) and it must not be archived. Archived is
   * excluded here even though `findOne` allows it, because the two have
   * different jobs: history has to render a retired lift's name, but nothing
   * should be *scheduled* for next Tuesday.
   *
   * Takes an array and does a single `findMany`, so the one-shot
   * `POST /splits` validates a whole PPL in one round trip instead of one
   * per exercise. A missing or invisible id is a 404 with the same message
   * as a nonexistent one, so the response cannot be used to discover that
   * somebody else's exercise id is real.
   */
  async assertUsableInPlan(
    userId: string,
    exerciseIds: readonly string[],
  ): Promise<void> {
    const unique = [...new Set(exerciseIds)];
    if (unique.length === 0) {
      return;
    }

    const found = await this.prisma.exercise.findMany({
      where: {
        id: { in: unique },
        archivedAt: null,
        OR: [{ userId: null }, { userId }],
      },
      select: { id: true },
    });

    if (found.length !== unique.length) {
      throw new NotFoundException('Exercise not found');
    }
  }

  /**
   * "May this user ask about these exercises at all?" - the visibility half
   * of `assertUsableInPlan`, without the archived filter.
   *
   * The difference is deliberate and is the plan/history split again: you
   * must not *schedule* a retired lift, but you must still be able to read
   * its history, which is what the last-performance endpoints do. Everything
   * else is the same: one `findMany` for the whole batch, and a 404 with a
   * fixed message for any id that is missing or belongs to someone else, so
   * the response cannot be used to discover that an id is real.
   */
  async assertVisible(
    userId: string,
    exerciseIds: readonly string[],
  ): Promise<void> {
    const unique = [...new Set(exerciseIds)];
    if (unique.length === 0) {
      return;
    }

    const found = await this.prisma.exercise.findMany({
      where: {
        id: { in: unique },
        OR: [{ userId: null }, { userId }],
      },
      select: { id: true },
    });

    if (found.length !== unique.length) {
      throw new NotFoundException('Exercise not found');
    }
  }

  /**
   * One place for "can this user see this row at all", used by every
   * single-item path. Returns the row including `userId` and `archivedAt`,
   * because the callers need both to decide between 403, 404 and success.
   */
  private async findVisibleOrFail(
    userId: string,
    id: string,
  ): Promise<ExerciseRow> {
    const row = await this.prisma.exercise.findFirst({
      where: { id, OR: [{ userId: null }, { userId }] },
      select: exerciseSelect,
    });

    // 404 and not 403 for another user's exercise: a 403 would confirm that
    // the id exists, which is itself information the caller should not have.
    if (!row) {
      throw new NotFoundException('Exercise not found');
    }

    return row as ExerciseRow;
  }

  /**
   * Names are unique per user, case- and whitespace-insensitively, across
   * everything that user can see: their own non-archived exercises and the
   * default library. Two entries called "Deadlift" and "deadlift" in one
   * picker would be a bug, not a feature.
   *
   * Race condition, knowingly accepted: two simultaneous creates can both
   * pass this check and both insert. The `@@unique([userId, name])` index
   * catches only the exactly-equal case, and a case-insensitive database
   * constraint would need a functional unique index on `lower(name)`, which
   * Prisma's schema language cannot express (it would have to be raw SQL in
   * a migration). The cost of losing the race is one duplicate row in one
   * user's own list, which they can rename or delete - not worth the extra
   * machinery at this stage.
   */
  private async assertNameAvailable(
    userId: string,
    name: string,
  ): Promise<void> {
    const clash = await this.prisma.exercise.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        archivedAt: null,
        OR: [{ userId: null }, { userId }],
      },
      select: { id: true, userId: true, name: true },
    });

    if (!clash) {
      return;
    }

    throw new ConflictException(
      clash.userId === null
        ? `"${clash.name}" is already in the default exercise library`
        : `You already have an exercise called "${clash.name}"`,
    );
  }

  private async assertUnderCustomLimit(userId: string): Promise<void> {
    const count = await this.prisma.exercise.count({
      // Archived ones do not count: they are not in the list the cap exists
      // to bound, and a user who has retired lifts over years should not be
      // locked out of adding new ones.
      where: { userId, archivedAt: null },
    });

    if (count >= MAX_CUSTOM_EXERCISES) {
      throw new ConflictException('Custom exercise limit reached');
    }
  }
}
