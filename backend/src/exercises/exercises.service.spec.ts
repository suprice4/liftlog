import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { ExercisesService, MAX_CUSTOM_EXERCISES } from './exercises.service';

/**
 * Prisma is mocked, so these tests are fast and offline. What they assert is
 * mostly the *arguments* the service passes to Prisma - the visibility rule
 * (`userId: null OR mine`), the archived filter and the transaction - because
 * that is exactly where an authorization bug would live.
 */
type ExerciseDelegate = {
  findMany: jest.Mock;
  findFirst: jest.Mock;
  create: jest.Mock;
  update: jest.Mock;
  delete: jest.Mock;
  count: jest.Mock;
};

const USER_ID = 'user-1';
const OTHER_USER_ID = 'user-2';
const EXERCISE_ID = '11111111-1111-4111-8111-111111111111';

const defaultRow = {
  id: 'df6be43e-0486-4224-9509-e2584011948f',
  userId: null,
  name: 'Barbell Bench Press',
  muscleGroup: 'CHEST',
  equipment: 'BARBELL',
  archivedAt: null,
  createdAt: new Date('2026-11-30T00:00:00.000Z'),
};

const ownRow = {
  id: EXERCISE_ID,
  userId: USER_ID,
  name: 'Pec Deck',
  muscleGroup: 'CHEST',
  equipment: 'MACHINE',
  archivedAt: null,
  createdAt: new Date('2026-11-30T00:00:00.000Z'),
};

describe('ExercisesService', () => {
  let service: ExercisesService;
  let exercise: ExerciseDelegate;
  let setLog: { count: jest.Mock };
  let splitDayExercise: { deleteMany: jest.Mock };
  let transaction: jest.Mock;

  beforeEach(async () => {
    exercise = {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
    };
    setLog = { count: jest.fn().mockResolvedValue(0) };
    splitDayExercise = { deleteMany: jest.fn() };
    transaction = jest.fn().mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExercisesService,
        {
          provide: PrismaService,
          useValue: {
            exercise,
            setLog,
            splitDayExercise,
            $transaction: transaction,
          },
        },
      ],
    }).compile();

    service = module.get(ExercisesService);
  });

  describe('list', () => {
    it("asks for defaults plus the user's own, excluding archived, sorted by name", async () => {
      exercise.findMany.mockResolvedValue([defaultRow, ownRow]);

      await service.list(USER_ID, {});

      expect(exercise.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [{ userId: null }, { userId: USER_ID }],
            archivedAt: null,
          }),
          orderBy: { name: 'asc' },
        }),
      );
    });

    it("marks the user's own exercises as custom and never returns a userId", async () => {
      exercise.findMany.mockResolvedValue([defaultRow, ownRow]);

      const result = await service.list(USER_ID, {});

      expect(result).toEqual([
        expect.objectContaining({
          name: 'Barbell Bench Press',
          isCustom: false,
        }),
        expect.objectContaining({ name: 'Pec Deck', isCustom: true }),
      ]);
      expect(JSON.stringify(result)).not.toContain(USER_ID);
      expect(result[0]).not.toHaveProperty('userId');
    });

    it('passes the filters through, and omits the ones not supplied', async () => {
      exercise.findMany.mockResolvedValue([]);

      await service.list(USER_ID, { muscleGroup: 'CHEST', search: 'bench' });

      const { where } = exercise.findMany.mock.calls[0][0];
      expect(where).toMatchObject({
        muscleGroup: 'CHEST',
        name: { contains: 'bench', mode: 'insensitive' },
      });
      expect(where).not.toHaveProperty('equipment');
    });
  });

  describe('findOne', () => {
    it('includes archived exercises, so history screens can name them', async () => {
      exercise.findFirst.mockResolvedValue({
        ...ownRow,
        archivedAt: new Date('2026-11-01T00:00:00.000Z'),
      });

      const result = await service.findOne(USER_ID, EXERCISE_ID);

      expect(result.archivedAt).not.toBeNull();
      // No archivedAt filter: the only condition is visibility.
      expect(exercise.findFirst).toHaveBeenCalledWith({
        where: { id: EXERCISE_ID, OR: [{ userId: null }, { userId: USER_ID }] },
        select: expect.anything(),
      });
    });

    it("404s for another user's exercise rather than 403, so the id is not confirmed", async () => {
      // The visibility filter simply does not match, so Prisma returns null.
      exercise.findFirst.mockResolvedValue(null);

      await expect(service.findOne(OTHER_USER_ID, EXERCISE_ID)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('create', () => {
    it('takes userId from the caller, not the payload', async () => {
      exercise.findFirst.mockResolvedValue(null);
      exercise.create.mockResolvedValue(ownRow);

      await service.create(USER_ID, {
        name: 'Pec Deck',
        muscleGroup: 'CHEST',
        equipment: 'MACHINE',
      });

      expect(exercise.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            userId: USER_ID,
            name: 'Pec Deck',
            muscleGroup: 'CHEST',
            equipment: 'MACHINE',
          },
        }),
      );
    });

    it('trims the name before storing it', async () => {
      exercise.findFirst.mockResolvedValue(null);
      exercise.create.mockResolvedValue(ownRow);

      await service.create(USER_ID, {
        name: '  Pec Deck  ',
        muscleGroup: 'CHEST',
        equipment: 'MACHINE',
      });

      expect(exercise.create.mock.calls[0][0].data.name).toBe('Pec Deck');
    });

    it('409s on a case-insensitive clash with a default exercise', async () => {
      exercise.findFirst.mockResolvedValue(defaultRow);

      await expect(
        service.create(USER_ID, {
          name: 'barbell bench press',
          muscleGroup: 'CHEST',
          equipment: 'BARBELL',
        }),
      ).rejects.toThrow(
        '"Barbell Bench Press" is already in the default exercise library',
      );
      expect(exercise.create).not.toHaveBeenCalled();
    });

    it("409s on a case-insensitive clash with the user's own exercise", async () => {
      exercise.findFirst.mockResolvedValue(ownRow);

      await expect(
        service.create(USER_ID, {
          name: 'PEC DECK',
          muscleGroup: 'CHEST',
          equipment: 'MACHINE',
        }),
      ).rejects.toThrow('You already have an exercise called "Pec Deck"');
    });

    it('does the uniqueness check case-insensitively against defaults and own only', async () => {
      exercise.findFirst.mockResolvedValue(null);
      exercise.create.mockResolvedValue(ownRow);

      await service.create(USER_ID, {
        name: 'Pec Deck',
        muscleGroup: 'CHEST',
        equipment: 'MACHINE',
      });

      expect(exercise.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            name: { equals: 'Pec Deck', mode: 'insensitive' },
            archivedAt: null,
            OR: [{ userId: null }, { userId: USER_ID }],
          }),
        }),
      );
    });

    it(`409s when the user already has ${MAX_CUSTOM_EXERCISES} non-archived custom exercises`, async () => {
      exercise.findFirst.mockResolvedValue(null);
      exercise.count.mockResolvedValue(MAX_CUSTOM_EXERCISES);

      await expect(
        service.create(USER_ID, {
          name: 'One Too Many',
          muscleGroup: 'CHEST',
          equipment: 'MACHINE',
        }),
      ).rejects.toThrow('Custom exercise limit reached');
      expect(exercise.create).not.toHaveBeenCalled();
    });

    it(`allows the ${MAX_CUSTOM_EXERCISES}th, and counts only non-archived ones`, async () => {
      exercise.findFirst.mockResolvedValue(null);
      exercise.count.mockResolvedValue(MAX_CUSTOM_EXERCISES - 1);
      exercise.create.mockResolvedValue(ownRow);

      await expect(
        service.create(USER_ID, {
          name: 'Just In Time',
          muscleGroup: 'CHEST',
          equipment: 'MACHINE',
        }),
      ).resolves.toBeDefined();

      expect(exercise.count).toHaveBeenCalledWith({
        where: { userId: USER_ID, archivedAt: null },
      });
    });

    it('rejects the duplicate before counting, so the limit message cannot mask a clash', async () => {
      exercise.findFirst.mockResolvedValue(ownRow);
      exercise.count.mockResolvedValue(MAX_CUSTOM_EXERCISES);

      await expect(
        service.create(USER_ID, {
          name: 'Pec Deck',
          muscleGroup: 'CHEST',
          equipment: 'MACHINE',
        }),
      ).rejects.toThrow(ConflictException);
      expect(exercise.count).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('403s on a default exercise, which every user can see', async () => {
      exercise.findFirst.mockResolvedValue(defaultRow);

      await expect(
        service.update(USER_ID, defaultRow.id, { name: 'My Bench' }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.update(USER_ID, defaultRow.id, { name: 'My Bench' }),
      ).rejects.toThrow('Default exercises are read-only');
      expect(exercise.update).not.toHaveBeenCalled();
    });

    it("404s on another user's exercise", async () => {
      exercise.findFirst.mockResolvedValue(null);

      await expect(
        service.update(OTHER_USER_ID, EXERCISE_ID, { name: 'Nope' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('404s on an archived exercise', async () => {
      exercise.findFirst.mockResolvedValue({
        ...ownRow,
        archivedAt: new Date(),
      });

      await expect(
        service.update(USER_ID, EXERCISE_ID, { name: 'Revived' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('applies only the supplied fields', async () => {
      exercise.findFirst.mockResolvedValue(ownRow);
      exercise.update.mockResolvedValue({ ...ownRow, equipment: 'CABLE' });

      await service.update(USER_ID, EXERCISE_ID, { equipment: 'CABLE' });

      expect(exercise.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: EXERCISE_ID },
          data: { equipment: 'CABLE' },
        }),
      );
    });

    it('skips the uniqueness check when the name is unchanged apart from case', async () => {
      exercise.findFirst.mockResolvedValue(ownRow);
      exercise.update.mockResolvedValue(ownRow);

      await service.update(USER_ID, EXERCISE_ID, { name: 'pec deck' });

      // One call only: the visibility lookup. Without the guard clause the
      // exercise would collide with itself and 409.
      expect(exercise.findFirst).toHaveBeenCalledTimes(1);
      expect(exercise.update).toHaveBeenCalled();
    });

    it('409s when renaming onto another visible name', async () => {
      exercise.findFirst
        .mockResolvedValueOnce(ownRow)
        .mockResolvedValueOnce(defaultRow);

      await expect(
        service.update(USER_ID, EXERCISE_ID, { name: 'Barbell Bench Press' }),
      ).rejects.toThrow(ConflictException);
      expect(exercise.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('403s on a default exercise', async () => {
      exercise.findFirst.mockResolvedValue(defaultRow);

      await expect(service.remove(USER_ID, defaultRow.id)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it("404s on another user's exercise", async () => {
      exercise.findFirst.mockResolvedValue(null);

      await expect(service.remove(OTHER_USER_ID, EXERCISE_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('hard deletes when no set has ever been logged against it', async () => {
      exercise.findFirst.mockResolvedValue(ownRow);
      setLog.count.mockResolvedValue(0);

      await service.remove(USER_ID, EXERCISE_ID);

      expect(exercise.delete).toHaveBeenCalledWith({
        where: { id: EXERCISE_ID },
      });
      expect(transaction).not.toHaveBeenCalled();
    });

    it('archives and leaves the plan when history references it, in one transaction', async () => {
      exercise.findFirst.mockResolvedValue(ownRow);
      setLog.count.mockResolvedValue(12);

      await service.remove(USER_ID, EXERCISE_ID);

      // Never deleted: SetLog.exercise is onDelete: Restrict, so a hard
      // delete here would be refused by Postgres and lose the history.
      expect(exercise.delete).not.toHaveBeenCalled();
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(splitDayExercise.deleteMany).toHaveBeenCalledWith({
        where: { exerciseId: EXERCISE_ID },
      });
      expect(exercise.update).toHaveBeenCalledWith({
        where: { id: EXERCISE_ID },
        data: { archivedAt: expect.any(Date) },
      });
    });

    it('is idempotent on an already-archived exercise', async () => {
      exercise.findFirst.mockResolvedValue({
        ...ownRow,
        archivedAt: new Date(),
      });

      await expect(
        service.remove(USER_ID, EXERCISE_ID),
      ).resolves.toBeUndefined();

      expect(exercise.delete).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
      expect(setLog.count).not.toHaveBeenCalled();
    });
  });
  describe('assertUsableInPlan', () => {
    it('asks for all the ids at once, visible and not archived', async () => {
      exercise.findMany.mockResolvedValue([
        { id: EXERCISE_ID },
        { id: defaultRow.id },
      ]);

      await service.assertUsableInPlan(USER_ID, [EXERCISE_ID, defaultRow.id]);

      expect(exercise.findMany).toHaveBeenCalledTimes(1);
      expect(exercise.findMany.mock.calls[0][0].where).toEqual({
        id: { in: [EXERCISE_ID, defaultRow.id] },
        archivedAt: null,
        OR: [{ userId: null }, { userId: USER_ID }],
      });
    });

    it('de-duplicates before querying, so the same lift on two days is one id', async () => {
      exercise.findMany.mockResolvedValue([{ id: EXERCISE_ID }]);

      await service.assertUsableInPlan(USER_ID, [EXERCISE_ID, EXERCISE_ID]);

      expect(exercise.findMany.mock.calls[0][0].where.id).toEqual({
        in: [EXERCISE_ID],
      });
    });

    it('404s when one id is missing, archived or owned by someone else', async () => {
      exercise.findMany.mockResolvedValue([{ id: EXERCISE_ID }]);

      await expect(
        service.assertUsableInPlan(USER_ID, [EXERCISE_ID, OTHER_USER_ID]),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('does not query at all for an empty list', async () => {
      await service.assertUsableInPlan(USER_ID, []);

      expect(exercise.findMany).not.toHaveBeenCalled();
    });
  });
  /**
   * The sibling of assertUsableInPlan, for history rather than planning: an
   * archived lift must still be answerable, because a history screen has to
   * render the last time you did it.
   */
  describe('assertVisible', () => {
    it('allows archived exercises, unlike assertUsableInPlan', async () => {
      exercise.findMany.mockResolvedValue([{ id: EXERCISE_ID }]);

      await service.assertVisible(USER_ID, [EXERCISE_ID]);

      expect(exercise.findMany.mock.calls[0][0].where).toEqual({
        id: { in: [EXERCISE_ID] },
        OR: [{ userId: null }, { userId: USER_ID }],
      });
    });

    it('asks once for the whole list', async () => {
      exercise.findMany.mockResolvedValue([
        { id: EXERCISE_ID },
        { id: defaultRow.id },
      ]);

      await service.assertVisible(USER_ID, [EXERCISE_ID, defaultRow.id]);

      expect(exercise.findMany).toHaveBeenCalledTimes(1);
    });

    it("404s on another user's exercise rather than 403", async () => {
      exercise.findMany.mockResolvedValue([]);

      await expect(
        service.assertVisible(USER_ID, [EXERCISE_ID]),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('does not query at all for an empty list', async () => {
      await service.assertVisible(USER_ID, []);

      expect(exercise.findMany).not.toHaveBeenCalled();
    });
  });
});
