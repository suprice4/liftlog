import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ExercisesService } from '../exercises/exercises.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  MAX_DAYS_PER_SPLIT,
  MAX_EXERCISES_PER_DAY,
  MAX_SPLITS_PER_USER,
  SplitsService,
} from './splits.service';

/**
 * Prisma is mocked, so this suite is offline and fast. What it asserts is
 * mostly the *arguments* handed to Prisma - the ownership chain in each
 * `where`, the orderIndex that gets written, and the fact that a reorder is
 * one transaction - because that is where an authorization or ordering bug
 * would live. The e2e suite then proves the same things over real HTTP.
 */
const USER_ID = 'user-1';
const SPLIT_ID = '11111111-1111-4111-8111-111111111111';
const DAY_ID = '22222222-2222-4222-8222-222222222222';
const DAY_ID_2 = '33333333-3333-4333-8333-333333333333';
const DAY_ID_3 = '44444444-4444-4444-8444-444444444444';
const ENTRY_ID = '55555555-5555-4555-8555-555555555555';
const ENTRY_ID_2 = '66666666-6666-4666-8666-666666666666';
const EXERCISE_ID = '77777777-7777-4777-8777-777777777777';
const EXERCISE_ID_2 = '88888888-8888-4888-8888-888888888888';

const now = new Date('2026-11-30T12:00:00.000Z');

function entryRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: ENTRY_ID,
    orderIndex: 0,
    targetSets: 3,
    targetRepsMin: 8,
    targetRepsMax: 12,
    exercise: {
      id: EXERCISE_ID,
      userId: null,
      name: 'Barbell Bench Press',
      muscleGroup: 'CHEST',
      equipment: 'BARBELL',
    },
    ...overrides,
  };
}

function dayRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: DAY_ID,
    name: 'Push',
    orderIndex: 0,
    exercises: [],
    ...overrides,
  };
}

type Delegate = {
  findMany: jest.Mock;
  findFirst: jest.Mock;
  create: jest.Mock;
  update: jest.Mock;
  delete: jest.Mock;
  count: jest.Mock;
  aggregate: jest.Mock;
};

function delegate(): Delegate {
  return {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
    aggregate: jest
      .fn()
      .mockResolvedValue({ _max: { orderIndex: null }, _count: { _all: 0 } }),
  };
}

describe('SplitsService', () => {
  let service: SplitsService;
  let split: Delegate;
  let splitDay: Delegate;
  let splitDayExercise: Delegate;
  let transaction: jest.Mock;
  let assertUsableInPlan: jest.Mock;

  beforeEach(async () => {
    split = delegate();
    splitDay = delegate();
    splitDayExercise = delegate();
    transaction = jest.fn().mockResolvedValue([]);
    assertUsableInPlan = jest.fn().mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SplitsService,
        {
          provide: PrismaService,
          useValue: {
            split,
            splitDay,
            splitDayExercise,
            $transaction: transaction,
          },
        },
        { provide: ExercisesService, useValue: { assertUsableInPlan } },
      ],
    }).compile();

    service = module.get(SplitsService);
  });

  describe('create', () => {
    const ppl = {
      name: '  PPL  ',
      days: [
        {
          name: 'Push',
          exercises: [
            {
              exerciseId: EXERCISE_ID,
              targetSets: 3,
              targetRepsMin: 8,
              targetRepsMax: 12,
            },
            {
              exerciseId: EXERCISE_ID_2,
              targetSets: 4,
              targetRepsMin: 10,
              targetRepsMax: 10,
            },
          ],
        },
        { name: 'Pull' },
      ],
    };

    it('writes the whole tree in one nested create, numbering the order itself', async () => {
      split.create.mockResolvedValue({
        id: SPLIT_ID,
        name: 'PPL',
        createdAt: now,
        updatedAt: now,
        days: [dayRow({ exercises: [entryRow()] })],
      });

      await service.create(USER_ID, ppl);

      // One call: Prisma wraps a nested create in a single transaction, so
      // there is no half-built split to clean up.
      expect(split.create).toHaveBeenCalledTimes(1);
      const data = split.create.mock.calls[0][0].data;

      expect(data.userId).toBe(USER_ID);
      // Trimmed.
      expect(data.name).toBe('PPL');
      expect(data.days.create).toHaveLength(2);
      expect(data.days.create[0].orderIndex).toBe(0);
      expect(data.days.create[1].orderIndex).toBe(1);
      expect(data.days.create[1].exercises.create).toEqual([]);

      const entries = data.days.create[0].exercises.create;
      expect(entries.map((e: { orderIndex: number }) => e.orderIndex)).toEqual([
        0, 1,
      ]);
      expect(entries[0]).toEqual({
        exerciseId: EXERCISE_ID,
        orderIndex: 0,
        targetSets: 3,
        targetRepsMin: 8,
        targetRepsMax: 12,
      });
    });

    it('validates every exercise in the tree in one call before writing', async () => {
      split.create.mockResolvedValue({
        id: SPLIT_ID,
        name: 'PPL',
        createdAt: now,
        updatedAt: now,
        days: [],
      });

      await service.create(USER_ID, ppl);

      expect(assertUsableInPlan).toHaveBeenCalledTimes(1);
      expect(assertUsableInPlan).toHaveBeenCalledWith(USER_ID, [
        EXERCISE_ID,
        EXERCISE_ID_2,
      ]);
    });

    it('is atomic in the sense that matters: an unusable exercise means no write at all', async () => {
      assertUsableInPlan.mockRejectedValue(
        new NotFoundException('Exercise not found'),
      );

      await expect(service.create(USER_ID, ppl)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(split.create).not.toHaveBeenCalled();
    });

    it('rejects the same exercise twice in one day with a 409 and writes nothing', async () => {
      const dto = {
        name: 'PPL',
        days: [
          {
            name: 'Push',
            exercises: [
              {
                exerciseId: EXERCISE_ID,
                targetSets: 3,
                targetRepsMin: 8,
                targetRepsMax: 12,
              },
              {
                exerciseId: EXERCISE_ID,
                targetSets: 3,
                targetRepsMin: 8,
                targetRepsMax: 12,
              },
            ],
          },
        ],
      };

      await expect(service.create(USER_ID, dto)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(split.create).not.toHaveBeenCalled();
      expect(assertUsableInPlan).not.toHaveBeenCalled();
    });

    it(`rejects split number ${MAX_SPLITS_PER_USER + 1} with a 409`, async () => {
      split.count.mockResolvedValue(MAX_SPLITS_PER_USER);

      await expect(
        service.create(USER_ID, { name: 'One more' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(split.create).not.toHaveBeenCalled();
      expect(split.count).toHaveBeenCalledWith({ where: { userId: USER_ID } });
    });

    it(`allows split number ${MAX_SPLITS_PER_USER}`, async () => {
      split.count.mockResolvedValue(MAX_SPLITS_PER_USER - 1);
      split.create.mockResolvedValue({
        id: SPLIT_ID,
        name: 'Last one',
        createdAt: now,
        updatedAt: now,
        days: [],
      });

      await expect(
        service.create(USER_ID, { name: 'Last one' }),
      ).resolves.toMatchObject({ name: 'Last one', days: [] });
    });

    it(`rejects a day with more than ${MAX_EXERCISES_PER_DAY} exercises with a 409`, async () => {
      const exercises = Array.from(
        { length: MAX_EXERCISES_PER_DAY + 1 },
        (_, index) => ({
          exerciseId: `${index}`,
          targetSets: 3,
          targetRepsMin: 8,
          targetRepsMax: 12,
        }),
      );

      await expect(
        service.create(USER_ID, {
          name: 'Too much',
          days: [{ name: 'Everything', exercises }],
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(split.create).not.toHaveBeenCalled();
    });

    it(`rejects more than ${MAX_DAYS_PER_SPLIT} days with a 409`, async () => {
      const days = Array.from({ length: MAX_DAYS_PER_SPLIT + 1 }, (_, i) => ({
        name: `Day ${i}`,
      }));

      await expect(
        service.create(USER_ID, { name: 'Too many', days }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(split.create).not.toHaveBeenCalled();
    });
  });

  describe('reads', () => {
    it('lists the user own splits newest first, with a day count', async () => {
      split.findMany.mockResolvedValue([
        {
          id: SPLIT_ID,
          name: 'PPL',
          createdAt: now,
          updatedAt: now,
          _count: { days: 3 },
        },
      ]);

      await expect(service.list(USER_ID)).resolves.toEqual([
        {
          id: SPLIT_ID,
          name: 'PPL',
          dayCount: 3,
          createdAt: now,
          updatedAt: now,
        },
      ]);

      const args = split.findMany.mock.calls[0][0];
      expect(args.where).toEqual({ userId: USER_ID });
      expect(args.orderBy).toEqual({ createdAt: 'desc' });
    });

    it('scopes the detail read to the user in the query itself', async () => {
      split.findFirst.mockResolvedValue({
        id: SPLIT_ID,
        name: 'PPL',
        createdAt: now,
        updatedAt: now,
        days: [dayRow({ exercises: [entryRow()] })],
      });

      const result = await service.findOne(USER_ID, SPLIT_ID);

      expect(split.findFirst.mock.calls[0][0].where).toEqual({
        id: SPLIT_ID,
        userId: USER_ID,
      });
      // userId becomes isCustom; no owner id leaves the API.
      expect(result.days[0].exercises[0].exercise).toEqual({
        id: EXERCISE_ID,
        name: 'Barbell Bench Press',
        muscleGroup: 'CHEST',
        equipment: 'BARBELL',
        isCustom: false,
      });
      expect(JSON.stringify(result)).not.toContain('userId');
    });

    it("404s rather than 403s for another user's split", async () => {
      split.findFirst.mockResolvedValue(null);

      await expect(service.findOne(USER_ID, SPLIT_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('days', () => {
    it('appends a new day at max + 1', async () => {
      split.findFirst.mockResolvedValue({ id: SPLIT_ID });
      splitDay.aggregate.mockResolvedValue({
        _max: { orderIndex: 4 },
        _count: { _all: 5 },
      });
      splitDay.create.mockResolvedValue(dayRow({ orderIndex: 5 }));

      await service.addDay(USER_ID, SPLIT_ID, { name: 'Legs' });

      expect(splitDay.create.mock.calls[0][0].data).toEqual({
        splitId: SPLIT_ID,
        name: 'Legs',
        orderIndex: 5,
      });
    });

    it('starts at 0 for the first day', async () => {
      split.findFirst.mockResolvedValue({ id: SPLIT_ID });
      splitDay.create.mockResolvedValue(dayRow());

      await service.addDay(USER_ID, SPLIT_ID, { name: 'Push' });

      expect(splitDay.create.mock.calls[0][0].data.orderIndex).toBe(0);
    });

    it(`rejects day number ${MAX_DAYS_PER_SPLIT + 1} with a 409`, async () => {
      split.findFirst.mockResolvedValue({ id: SPLIT_ID });
      splitDay.aggregate.mockResolvedValue({
        _max: { orderIndex: MAX_DAYS_PER_SPLIT - 1 },
        _count: { _all: MAX_DAYS_PER_SPLIT },
      });

      await expect(
        service.addDay(USER_ID, SPLIT_ID, { name: 'One more' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(splitDay.create).not.toHaveBeenCalled();
    });

    it("404s when the split is not the user's, before touching the day table", async () => {
      split.findFirst.mockResolvedValue(null);

      await expect(
        service.addDay(USER_ID, SPLIT_ID, { name: 'Push' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(splitDay.aggregate).not.toHaveBeenCalled();
      expect(splitDay.create).not.toHaveBeenCalled();
    });

    it('verifies day -> split -> user in one query, and 404s on a mismatched chain', async () => {
      splitDay.findFirst.mockResolvedValue(null);

      await expect(
        service.updateDay(USER_ID, SPLIT_ID, DAY_ID, { name: 'Push A' }),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(splitDay.findFirst.mock.calls[0][0].where).toEqual({
        id: DAY_ID,
        splitId: SPLIT_ID,
        split: { userId: USER_ID },
      });
      expect(splitDay.update).not.toHaveBeenCalled();
    });

    it('deletes a day only after the chain checks out', async () => {
      splitDay.findFirst.mockResolvedValue({ id: DAY_ID });

      await service.removeDay(USER_ID, SPLIT_ID, DAY_ID);

      expect(splitDay.delete).toHaveBeenCalledWith({ where: { id: DAY_ID } });
    });
  });

  describe('reorderDays', () => {
    const current = [{ id: DAY_ID }, { id: DAY_ID_2 }, { id: DAY_ID_3 }];

    beforeEach(() => {
      split.findFirst.mockResolvedValue({ id: SPLIT_ID });
      splitDay.findMany
        .mockResolvedValueOnce(current)
        .mockResolvedValueOnce([dayRow()]);
    });

    it('rewrites orderIndex to 0..n-1 in one transaction', async () => {
      await service.reorderDays(USER_ID, SPLIT_ID, [
        DAY_ID_3,
        DAY_ID,
        DAY_ID_2,
      ]);

      expect(transaction).toHaveBeenCalledTimes(1);
      expect(transaction.mock.calls[0][0]).toHaveLength(3);
      expect(
        splitDay.update.mock.calls.map(
          (call: [{ where: { id: string }; data: { orderIndex: number } }]) => [
            call[0].where.id,
            call[0].data.orderIndex,
          ],
        ),
      ).toEqual([
        [DAY_ID_3, 0],
        [DAY_ID, 1],
        [DAY_ID_2, 2],
      ]);
    });

    it('rejects a missing id with a 400 and writes nothing', async () => {
      await expect(
        service.reorderDays(USER_ID, SPLIT_ID, [DAY_ID_3, DAY_ID]),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(transaction).not.toHaveBeenCalled();
      expect(splitDay.update).not.toHaveBeenCalled();
    });

    it('rejects an extra id with a 400', async () => {
      await expect(
        service.reorderDays(USER_ID, SPLIT_ID, [
          DAY_ID,
          DAY_ID_2,
          DAY_ID_3,
          ENTRY_ID,
        ]),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('rejects a duplicate id with a 400', async () => {
      await expect(
        service.reorderDays(USER_ID, SPLIT_ID, [DAY_ID, DAY_ID, DAY_ID_2]),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('rejects a swapped-in id from another split, even though it is a real id', async () => {
      // Same length, no duplicates - only the set membership check catches
      // this one, which is why it is an authorization check as much as a
      // validation one.
      await expect(
        service.reorderDays(USER_ID, SPLIT_ID, [DAY_ID, DAY_ID_2, ENTRY_ID]),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(splitDay.update).not.toHaveBeenCalled();
    });
  });

  describe('entries', () => {
    beforeEach(() => {
      splitDay.findFirst.mockResolvedValue({ id: DAY_ID });
    });

    it('appends at max + 1 after checking the exercise is usable', async () => {
      splitDayExercise.findFirst.mockResolvedValue(null);
      splitDayExercise.aggregate.mockResolvedValue({
        _max: { orderIndex: 2 },
        _count: { _all: 3 },
      });
      splitDayExercise.create.mockResolvedValue(entryRow({ orderIndex: 3 }));

      await service.addEntry(USER_ID, SPLIT_ID, DAY_ID, {
        exerciseId: EXERCISE_ID,
        targetSets: 3,
        targetRepsMin: 8,
        targetRepsMax: 12,
      });

      expect(assertUsableInPlan).toHaveBeenCalledWith(USER_ID, [EXERCISE_ID]);
      expect(splitDayExercise.create.mock.calls[0][0].data).toEqual({
        splitDayId: DAY_ID,
        exerciseId: EXERCISE_ID,
        orderIndex: 3,
        targetSets: 3,
        targetRepsMin: 8,
        targetRepsMax: 12,
      });
    });

    it('404s for an archived or invisible exercise, and writes nothing', async () => {
      assertUsableInPlan.mockRejectedValue(
        new NotFoundException('Exercise not found'),
      );

      await expect(
        service.addEntry(USER_ID, SPLIT_ID, DAY_ID, {
          exerciseId: EXERCISE_ID,
          targetSets: 3,
          targetRepsMin: 8,
          targetRepsMax: 12,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(splitDayExercise.create).not.toHaveBeenCalled();
    });

    it('rejects the same exercise twice on one day with a 409', async () => {
      splitDayExercise.findFirst.mockResolvedValue({ id: ENTRY_ID });

      await expect(
        service.addEntry(USER_ID, SPLIT_ID, DAY_ID, {
          exerciseId: EXERCISE_ID,
          targetSets: 3,
          targetRepsMin: 8,
          targetRepsMax: 12,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(splitDayExercise.create).not.toHaveBeenCalled();
    });

    it(`rejects exercise number ${MAX_EXERCISES_PER_DAY + 1} on a day with a 409`, async () => {
      splitDayExercise.findFirst.mockResolvedValue(null);
      splitDayExercise.aggregate.mockResolvedValue({
        _max: { orderIndex: MAX_EXERCISES_PER_DAY - 1 },
        _count: { _all: MAX_EXERCISES_PER_DAY },
      });

      await expect(
        service.addEntry(USER_ID, SPLIT_ID, DAY_ID, {
          exerciseId: EXERCISE_ID,
          targetSets: 3,
          targetRepsMin: 8,
          targetRepsMax: 12,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(splitDayExercise.create).not.toHaveBeenCalled();
    });

    it('verifies entry -> day -> split -> user in one query', async () => {
      splitDayExercise.findFirst.mockResolvedValue(null);

      await expect(
        service.updateEntry(USER_ID, SPLIT_ID, DAY_ID, ENTRY_ID, {
          targetSets: 4,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(splitDayExercise.findFirst.mock.calls[0][0].where).toEqual({
        id: ENTRY_ID,
        splitDayId: DAY_ID,
        splitDay: { splitId: SPLIT_ID, split: { userId: USER_ID } },
      });
      expect(splitDayExercise.update).not.toHaveBeenCalled();
    });

    it('patches only the targets that were sent', async () => {
      splitDayExercise.findFirst.mockResolvedValue({
        targetRepsMin: 8,
        targetRepsMax: 12,
      });
      splitDayExercise.update.mockResolvedValue(entryRow({ targetSets: 5 }));

      await service.updateEntry(USER_ID, SPLIT_ID, DAY_ID, ENTRY_ID, {
        targetSets: 5,
      });

      expect(splitDayExercise.update.mock.calls[0][0].data).toEqual({
        targetSets: 5,
      });
    });

    it('400s when a partial patch would invert the stored rep range', async () => {
      // Stored 8-12; the body raises the minimum past the stored maximum, so
      // neither value is invalid on its own - only the merge is.
      splitDayExercise.findFirst.mockResolvedValue({
        targetRepsMin: 8,
        targetRepsMax: 12,
      });

      await expect(
        service.updateEntry(USER_ID, SPLIT_ID, DAY_ID, ENTRY_ID, {
          targetRepsMin: 15,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(splitDayExercise.update).not.toHaveBeenCalled();
    });

    it('accepts a patch that keeps min equal to max', async () => {
      splitDayExercise.findFirst.mockResolvedValue({
        targetRepsMin: 8,
        targetRepsMax: 12,
      });
      splitDayExercise.update.mockResolvedValue(entryRow());

      await expect(
        service.updateEntry(USER_ID, SPLIT_ID, DAY_ID, ENTRY_ID, {
          targetRepsMin: 12,
        }),
      ).resolves.toBeDefined();
    });

    it('reorders a day entries to 0..n-1 in one transaction', async () => {
      splitDayExercise.findMany
        .mockResolvedValueOnce([{ id: ENTRY_ID }, { id: ENTRY_ID_2 }])
        .mockResolvedValueOnce([entryRow()]);

      await service.reorderEntries(USER_ID, SPLIT_ID, DAY_ID, [
        ENTRY_ID_2,
        ENTRY_ID,
      ]);

      expect(transaction).toHaveBeenCalledTimes(1);
      expect(
        splitDayExercise.update.mock.calls.map(
          (call: [{ where: { id: string }; data: { orderIndex: number } }]) => [
            call[0].where.id,
            call[0].data.orderIndex,
          ],
        ),
      ).toEqual([
        [ENTRY_ID_2, 0],
        [ENTRY_ID, 1],
      ]);
    });

    it('rejects an entry order that is not an exact permutation', async () => {
      splitDayExercise.findMany.mockResolvedValueOnce([
        { id: ENTRY_ID },
        { id: ENTRY_ID_2 },
      ]);

      await expect(
        service.reorderEntries(USER_ID, SPLIT_ID, DAY_ID, [ENTRY_ID]),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('removes an entry only after the chain checks out', async () => {
      splitDayExercise.findFirst.mockResolvedValue({
        targetRepsMin: 8,
        targetRepsMax: 12,
      });

      await service.removeEntry(USER_ID, SPLIT_ID, DAY_ID, ENTRY_ID);

      expect(splitDayExercise.delete).toHaveBeenCalledWith({
        where: { id: ENTRY_ID },
      });
    });
  });
});
