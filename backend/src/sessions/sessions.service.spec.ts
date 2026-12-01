import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ExercisesService } from '../exercises/exercises.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  decodeSessionCursor,
  encodeSessionCursor,
  totalsOf,
} from './session-select';
import {
  MAX_SETS_PER_EXERCISE,
  MAX_SETS_PER_SESSION,
  SessionsService,
} from './sessions.service';

/**
 * Prisma is mocked, so this suite is offline and fast. As with splits, most
 * of what it asserts is the *arguments* handed to Prisma - the ownership
 * chain in each `where`, the `setNumber` that gets written, the order of the
 * renumbering statements - because that is where an authorization, ordering
 * or history-corrupting bug would live. The e2e suite proves the same things
 * over real HTTP against the real database.
 */
const USER_ID = 'user-1';
const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_SESSION_ID = '99999999-9999-4999-8999-999999999999';
const DAY_ID = '22222222-2222-4222-8222-222222222222';
const SET_ID = '33333333-3333-4333-8333-333333333333';
const SET_ID_2 = '44444444-4444-4444-8444-444444444444';
const SET_ID_3 = '55555555-5555-4555-8555-555555555555';
const EXERCISE_ID = '66666666-6666-4666-8666-666666666666';
const CLIENT_SET_ID = '77777777-7777-4777-8777-777777777777';

const startedAt = new Date('2026-11-30T17:00:00.000Z');
const endedAt = new Date('2026-11-30T18:05:00.000Z');

function setRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SET_ID,
    setNumber: 1,
    weight: 60,
    reps: 8,
    rpe: null,
    isWarmup: false,
    createdAt: startedAt,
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

function detailRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_ID,
    splitDayId: null,
    splitName: null,
    splitDayName: null,
    startedAt,
    endedAt,
    notes: null,
    setLogs: [setRow()],
    ...overrides,
  };
}

/**
 * The exact shape Prisma 7 + @prisma/adapter-pg throws for a unique
 * violation: no `meta.target`, the constraint's index name buried in the
 * driver adapter's cause. Captured from the live database rather than
 * guessed, because telling a primary-key collision apart from the
 * (sessionId, exerciseId, setNumber) one is the whole point of the check it
 * feeds.
 */
function uniqueViolation(index: string) {
  return {
    code: 'P2002',
    meta: {
      driverAdapterError: {
        name: 'DriverAdapterError',
        cause: {
          originalCode: '23505',
          kind: 'UniqueConstraintViolation',
          constraint: { index },
          table: 'SetLog',
        },
      },
      modelName: 'SetLog',
    },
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
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
    aggregate: jest
      .fn()
      .mockResolvedValue({ _max: { setNumber: null }, _count: { _all: 0 } }),
  };
}

describe('SessionsService', () => {
  let service: SessionsService;
  let workoutSession: Delegate;
  let setLog: Delegate;
  let splitDay: Delegate;
  let splitDayExercise: Delegate;
  let transaction: jest.Mock;
  let assertUsableInPlan: jest.Mock;

  beforeEach(async () => {
    workoutSession = delegate();
    setLog = delegate();
    splitDay = delegate();
    splitDayExercise = delegate();
    transaction = jest.fn().mockResolvedValue([]);
    assertUsableInPlan = jest.fn().mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SessionsService,
        {
          provide: PrismaService,
          useValue: {
            workoutSession,
            setLog,
            splitDay,
            splitDayExercise,
            $transaction: transaction,
          },
        },
        { provide: ExercisesService, useValue: { assertUsableInPlan } },
      ],
    }).compile();

    service = module.get(SessionsService);
  });

  // ------------------------------------------------------------------ start

  describe('create', () => {
    it('starts a freestyle session with null snapshots', async () => {
      workoutSession.findFirst.mockResolvedValue(null);
      workoutSession.create.mockResolvedValue(detailRow({ setLogs: [] }));

      await service.create(USER_ID, {});

      expect(workoutSession.create.mock.calls[0][0].data).toEqual({
        userId: USER_ID,
        splitDayId: null,
        splitName: null,
        splitDayName: null,
      });
      // No split day given, so the plan is never looked up.
      expect(splitDay.findFirst).not.toHaveBeenCalled();
    });

    it('rejects a second active session with 409 and the active id', async () => {
      workoutSession.findFirst.mockResolvedValue({
        id: OTHER_SESSION_ID,
        startedAt,
      });

      const error = await service.create(USER_ID, {}).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      // The app needs the id to offer "Resume or discard", so it travels in
      // the error body rather than only in the message.
      expect((error as ConflictException).getResponse()).toMatchObject({
        details: {
          activeSessionId: OTHER_SESSION_ID,
          startedAt: startedAt.toISOString(),
        },
      });
      expect(workoutSession.create).not.toHaveBeenCalled();
    });

    it('asks for the active session scoped to the user and endedAt null', async () => {
      workoutSession.findFirst.mockResolvedValue(null);
      workoutSession.create.mockResolvedValue(detailRow({ setLogs: [] }));

      await service.create(USER_ID, {});

      expect(workoutSession.findFirst.mock.calls[0][0].where).toEqual({
        userId: USER_ID,
        endedAt: null,
      });
    });

    it('snapshots the split and day names at start time', async () => {
      workoutSession.findFirst.mockResolvedValue(null);
      splitDay.findFirst.mockResolvedValue({
        id: DAY_ID,
        name: 'Push',
        split: { name: 'PPL' },
      });
      workoutSession.create.mockResolvedValue(
        detailRow({
          splitDayId: DAY_ID,
          splitName: 'PPL',
          splitDayName: 'Push',
          setLogs: [],
        }),
      );

      const session = await service.create(USER_ID, { splitDayId: DAY_ID });

      expect(workoutSession.create.mock.calls[0][0].data).toEqual({
        userId: USER_ID,
        splitDayId: DAY_ID,
        splitName: 'PPL',
        splitDayName: 'Push',
      });
      expect(session.splitName).toBe('PPL');
      expect(session.splitDayName).toBe('Push');
    });

    it("404s on a split day that is not in one of the user's splits", async () => {
      workoutSession.findFirst.mockResolvedValue(null);
      splitDay.findFirst.mockResolvedValue(null);

      await expect(
        service.create(USER_ID, { splitDayId: DAY_ID }),
      ).rejects.toBeInstanceOf(NotFoundException);

      // The chain is checked inside the query: day -> split -> user.
      expect(splitDay.findFirst.mock.calls[0][0].where).toEqual({
        id: DAY_ID,
        split: { userId: USER_ID },
      });
      expect(workoutSession.create).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------------------- read

  describe('findActive', () => {
    it('returns null rather than throwing when nothing is running', async () => {
      workoutSession.findFirst.mockResolvedValue(null);

      await expect(service.findActive(USER_ID)).resolves.toBeNull();
    });

    it("includes the day's plan while the session is active", async () => {
      workoutSession.findFirst.mockResolvedValue(
        detailRow({ splitDayId: DAY_ID, endedAt: null, setLogs: [] }),
      );
      splitDayExercise.findMany.mockResolvedValue([
        {
          id: 'entry-1',
          orderIndex: 0,
          targetSets: 4,
          targetRepsMin: 6,
          targetRepsMax: 8,
          exercise: {
            id: EXERCISE_ID,
            userId: null,
            name: 'Barbell Bench Press',
            muscleGroup: 'CHEST',
            equipment: 'BARBELL',
          },
        },
      ]);

      const session = await service.findActive(USER_ID);

      expect(session?.plan).toHaveLength(1);
      expect(session?.plan?.[0].targetSets).toBe(4);
      expect(splitDayExercise.findMany.mock.calls[0][0].where).toEqual({
        splitDayId: DAY_ID,
      });
    });
  });

  describe('findOne', () => {
    it('scopes the lookup to the user and 404s otherwise', async () => {
      workoutSession.findFirst.mockResolvedValue(null);

      await expect(
        service.findOne(USER_ID, SESSION_ID),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(workoutSession.findFirst.mock.calls[0][0].where).toEqual({
        id: SESSION_ID,
        userId: USER_ID,
      });
    });

    it('groups sets by exercise in first-logged order and omits the plan when finished', async () => {
      const other = {
        id: EXERCISE_ID,
        userId: 'someone',
        name: 'Lateral Raise',
        muscleGroup: 'SHOULDERS',
        equipment: 'DUMBBELL',
      };

      workoutSession.findFirst.mockResolvedValue(
        detailRow({
          splitDayId: DAY_ID,
          setLogs: [
            setRow({ setNumber: 1 }),
            setRow({ id: SET_ID_2, setNumber: 2 }),
            setRow({
              id: SET_ID_3,
              setNumber: 1,
              exercise: { ...other, id: 'ex-2' },
            }),
          ],
        }),
      );

      const session = await service.findOne(USER_ID, SESSION_ID);

      expect(session.exercises).toHaveLength(2);
      expect(session.exercises[0].sets.map((s) => s.setNumber)).toEqual([1, 2]);
      expect(session.exercises[1].exercise.id).toBe('ex-2');
      // The owner id never leaves the API; it becomes a boolean.
      expect(session.exercises[1].exercise).not.toHaveProperty('userId');
      expect(session.exercises[1].exercise.isCustom).toBe(true);
      // Finished: the plan is history's problem, not the app's.
      expect(session.plan).toBeUndefined();
      expect(splitDayExercise.findMany).not.toHaveBeenCalled();
    });

    it('computes duration from the two timestamps', async () => {
      workoutSession.findFirst.mockResolvedValue(detailRow());

      const session = await service.findOne(USER_ID, SESSION_ID);

      expect(session.durationSeconds).toBe(65 * 60);
    });
  });

  // ------------------------------------------------------------------ sets

  describe('addSet', () => {
    beforeEach(() => {
      workoutSession.findFirst
        .mockResolvedValueOnce({ id: SESSION_ID })
        .mockResolvedValue(detailRow());
    });

    it('appends setNumber as max + 1 and writes the flags', async () => {
      setLog.aggregate.mockResolvedValue({
        _max: { setNumber: 2 },
        _count: { _all: 2 },
      });

      await service.addSet(USER_ID, SESSION_ID, {
        exerciseId: EXERCISE_ID,
        weight: 62.5,
        reps: 8,
        rpe: 8.5,
      });

      expect(setLog.create.mock.calls[0][0].data).toEqual({
        sessionId: SESSION_ID,
        exerciseId: EXERCISE_ID,
        setNumber: 3,
        weight: 62.5,
        reps: 8,
        rpe: 8.5,
        isWarmup: false,
      });
    });

    it('starts at 1 for the first set of an exercise', async () => {
      await service.addSet(USER_ID, SESSION_ID, {
        exerciseId: EXERCISE_ID,
        weight: 0,
        reps: 12,
      });

      expect(setLog.create.mock.calls[0][0].data.setNumber).toBe(1);
      // 0 kg is bodyweight, not a missing value.
      expect(setLog.create.mock.calls[0][0].data.weight).toBe(0);
      expect(setLog.create.mock.calls[0][0].data.rpe).toBeNull();
    });

    it('404s on an archived or invisible exercise, before writing anything', async () => {
      assertUsableInPlan.mockRejectedValue(
        new NotFoundException('Exercise not found'),
      );

      await expect(
        service.addSet(USER_ID, SESSION_ID, {
          exerciseId: EXERCISE_ID,
          weight: 60,
          reps: 8,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(setLog.create).not.toHaveBeenCalled();
    });

    it('409s at the per-exercise set limit', async () => {
      setLog.aggregate.mockResolvedValue({
        _max: { setNumber: MAX_SETS_PER_EXERCISE },
        _count: { _all: MAX_SETS_PER_EXERCISE },
      });

      await expect(
        service.addSet(USER_ID, SESSION_ID, {
          exerciseId: EXERCISE_ID,
          weight: 60,
          reps: 8,
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(setLog.create).not.toHaveBeenCalled();
    });

    it('409s at the per-session set limit', async () => {
      setLog.count.mockResolvedValue(MAX_SETS_PER_SESSION);

      await expect(
        service.addSet(USER_ID, SESSION_ID, {
          exerciseId: EXERCISE_ID,
          weight: 60,
          reps: 8,
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(setLog.create).not.toHaveBeenCalled();
    });

    it('allows one below each limit', async () => {
      setLog.count.mockResolvedValue(MAX_SETS_PER_SESSION - 1);
      setLog.aggregate.mockResolvedValue({
        _max: { setNumber: MAX_SETS_PER_EXERCISE - 1 },
        _count: { _all: MAX_SETS_PER_EXERCISE - 1 },
      });

      await service.addSet(USER_ID, SESSION_ID, {
        exerciseId: EXERCISE_ID,
        weight: 60,
        reps: 8,
      });

      expect(setLog.create).toHaveBeenCalledTimes(1);
    });
  });

  /**
   * Part A of Task 7: the client may generate the set's id so that a retry
   * over bad gym Wi-Fi cannot create a duplicate set.
   *
   * These tests assert the three outcomes and the race, because the whole
   * point of the feature is what happens when the *same* request arrives
   * twice - which is exactly the case a happy-path test never covers.
   */
  describe('addSet with a client-generated id', () => {
    const payload = {
      id: CLIENT_SET_ID,
      exerciseId: EXERCISE_ID,
      weight: 62.5,
      reps: 8,
      rpe: 8.5,
      isWarmup: false,
    };

    function storedSet(overrides: Record<string, unknown> = {}) {
      return {
        sessionId: SESSION_ID,
        exerciseId: EXERCISE_ID,
        weight: 62.5,
        reps: 8,
        rpe: 8.5,
        isWarmup: false,
        ...overrides,
      };
    }

    beforeEach(() => {
      workoutSession.findFirst
        .mockResolvedValueOnce({ id: SESSION_ID })
        .mockResolvedValue(detailRow());
      setLog.create.mockResolvedValue({ id: CLIENT_SET_ID });
    });

    it('creates the set with the id the client chose', async () => {
      setLog.findFirst.mockResolvedValue(null);

      const result = await service.addSet(USER_ID, SESSION_ID, payload);

      expect(result.created).toBe(true);
      expect(setLog.create.mock.calls[0][0].data).toMatchObject({
        id: CLIENT_SET_ID,
        setNumber: 1,
      });
    });

    it('looks the id up scoped to the user, never globally', async () => {
      setLog.findFirst.mockResolvedValue(null);

      await service.addSet(USER_ID, SESSION_ID, payload);

      expect(setLog.findFirst.mock.calls[0][0].where).toEqual({
        id: CLIENT_SET_ID,
        session: { userId: USER_ID },
      });
    });

    it('treats an identical repeat as a retry: nothing created, created=false', async () => {
      setLog.findFirst.mockResolvedValue(storedSet());

      const result = await service.addSet(USER_ID, SESSION_ID, payload);

      expect(result.created).toBe(false);
      expect(setLog.create).not.toHaveBeenCalled();
      expect(result.session.id).toBe(SESSION_ID);
    });

    it('treats an absent rpe and an absent isWarmup as null/false when comparing', async () => {
      setLog.findFirst.mockResolvedValue(
        storedSet({ rpe: null, isWarmup: false }),
      );

      const result = await service.addSet(USER_ID, SESSION_ID, {
        id: CLIENT_SET_ID,
        exerciseId: EXERCISE_ID,
        weight: 62.5,
        reps: 8,
      });

      expect(result.created).toBe(false);
    });

    it('409s when the same id arrives with a different payload', async () => {
      setLog.findFirst.mockResolvedValue(storedSet({ reps: 10 }));

      await expect(
        service.addSet(USER_ID, SESSION_ID, payload),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(setLog.create).not.toHaveBeenCalled();
    });

    it('409s when the id is already used in another of this user’s sessions', async () => {
      setLog.findFirst.mockResolvedValue(
        storedSet({ sessionId: OTHER_SESSION_ID }),
      );

      await expect(
        service.addSet(USER_ID, SESSION_ID, payload),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(setLog.create).not.toHaveBeenCalled();
    });

    it('turns the P2002 race into a 200 when the winner wrote the same set', async () => {
      // Two identical retries in flight: the first check saw nothing, the
      // other request inserted, our insert loses on the primary key.
      setLog.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValue(storedSet());
      setLog.create.mockRejectedValue(uniqueViolation('SetLog_pkey'));

      const result = await service.addSet(USER_ID, SESSION_ID, payload);

      expect(result.created).toBe(false);
      expect(setLog.findFirst).toHaveBeenCalledTimes(2);
    });

    it('409s on the P2002 race when the id belongs to somebody else', async () => {
      setLog.findFirst.mockResolvedValue(null);
      setLog.create.mockRejectedValue(uniqueViolation('SetLog_pkey'));

      await expect(
        service.addSet(USER_ID, SESSION_ID, payload),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('lets a setNumber race bubble instead of blaming the id', async () => {
      setLog.findFirst.mockResolvedValue(null);
      setLog.create.mockRejectedValue(
        uniqueViolation('SetLog_sessionId_exerciseId_setNumber_key'),
      );

      await expect(
        service.addSet(USER_ID, SESSION_ID, payload),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('also understands the plain meta.target shape', async () => {
      setLog.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValue(storedSet());
      setLog.create.mockRejectedValue({
        code: 'P2002',
        meta: { target: ['id'] },
      });

      const result = await service.addSet(USER_ID, SESSION_ID, payload);

      expect(result.created).toBe(false);
    });

    it('does not look an id up at all when the client sent none', async () => {
      await service.addSet(USER_ID, SESSION_ID, {
        exerciseId: EXERCISE_ID,
        weight: 60,
        reps: 8,
      });

      expect(setLog.findFirst).not.toHaveBeenCalled();
      expect(setLog.create.mock.calls[0][0].data.id).toBeUndefined();
    });
  });

  describe('updateSet', () => {
    beforeEach(() => {
      setLog.findFirst.mockResolvedValue({
        exerciseId: EXERCISE_ID,
        setNumber: 2,
      });
      workoutSession.findFirst.mockResolvedValue(detailRow());
    });

    it('verifies set -> session -> user inside the query', async () => {
      await service.updateSet(USER_ID, SESSION_ID, SET_ID, { reps: 9 });

      expect(setLog.findFirst.mock.calls[0][0].where).toEqual({
        id: SET_ID,
        sessionId: SESSION_ID,
        session: { userId: USER_ID },
      });
    });

    it('writes only the fields that were sent, and treats null rpe as "clear"', async () => {
      await service.updateSet(USER_ID, SESSION_ID, SET_ID, { rpe: null });

      expect(setLog.update.mock.calls[0][0].data).toEqual({ rpe: null });
    });

    it('leaves rpe alone when the field is absent', async () => {
      await service.updateSet(USER_ID, SESSION_ID, SET_ID, { weight: 65 });

      expect(setLog.update.mock.calls[0][0].data).toEqual({ weight: 65 });
    });

    it('404s on a set that is not in this session', async () => {
      setLog.findFirst.mockResolvedValue(null);

      await expect(
        service.updateSet(USER_ID, SESSION_ID, SET_ID, { reps: 9 }),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(setLog.update).not.toHaveBeenCalled();
    });
  });

  describe('removeSet', () => {
    it('renumbers the later sets down by one, in ascending order, in one transaction', async () => {
      setLog.findFirst.mockResolvedValue({
        exerciseId: EXERCISE_ID,
        setNumber: 2,
      });
      setLog.findMany.mockResolvedValue([
        { id: SET_ID_2, setNumber: 3 },
        { id: SET_ID_3, setNumber: 4 },
      ]);
      setLog.delete.mockImplementation((args: unknown) => args);
      setLog.update.mockImplementation((args: unknown) => args);

      await service.removeSet(USER_ID, SESSION_ID, SET_ID);

      // Only the later sets of the *same* exercise move.
      expect(setLog.findMany.mock.calls[0][0].where).toEqual({
        sessionId: SESSION_ID,
        exerciseId: EXERCISE_ID,
        setNumber: { gt: 2 },
      });
      // Ascending, so each intermediate state is free of a unique-constraint
      // collision: 3 -> 2 is safe because 2 has just been deleted.
      expect(setLog.findMany.mock.calls[0][0].orderBy).toEqual({
        setNumber: 'asc',
      });

      expect(transaction).toHaveBeenCalledTimes(1);
      const statements = transaction.mock.calls[0][0] as {
        where: { id: string };
        data?: { setNumber: number };
      }[];
      expect(statements).toHaveLength(3);
      expect(statements[0].where.id).toBe(SET_ID);
      expect(statements[1]).toMatchObject({
        where: { id: SET_ID_2 },
        data: { setNumber: 2 },
      });
      expect(statements[2]).toMatchObject({
        where: { id: SET_ID_3 },
        data: { setNumber: 3 },
      });
    });

    it('deletes the last set with nothing to renumber', async () => {
      setLog.findFirst.mockResolvedValue({
        exerciseId: EXERCISE_ID,
        setNumber: 3,
      });
      setLog.findMany.mockResolvedValue([]);
      setLog.delete.mockImplementation((args: unknown) => args);

      await service.removeSet(USER_ID, SESSION_ID, SET_ID);

      expect(
        (transaction.mock.calls[0][0] as unknown[]).length,
      ).toBe(1);
    });

    it('404s without touching anything when the set is not the caller’s', async () => {
      setLog.findFirst.mockResolvedValue(null);

      await expect(
        service.removeSet(USER_ID, SESSION_ID, SET_ID),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(transaction).not.toHaveBeenCalled();
    });
  });

  // ----------------------------------------------------------------- finish

  describe('finish', () => {
    it('409s when no sets were logged', async () => {
      workoutSession.findFirst.mockResolvedValue({
        id: SESSION_ID,
        endedAt: null,
        _count: { setLogs: 0 },
      });

      const error = await service
        .finish(USER_ID, SESSION_ID)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).message).toContain('discard');
      expect(workoutSession.update).not.toHaveBeenCalled();
    });

    it('sets endedAt once', async () => {
      workoutSession.findFirst
        .mockResolvedValueOnce({
          id: SESSION_ID,
          endedAt: null,
          _count: { setLogs: 3 },
        })
        .mockResolvedValue(detailRow());

      await service.finish(USER_ID, SESSION_ID);

      expect(workoutSession.update).toHaveBeenCalledTimes(1);
      expect(
        workoutSession.update.mock.calls[0][0].data.endedAt,
      ).toBeInstanceOf(Date);
    });

    it('is idempotent: a second finish leaves endedAt alone', async () => {
      workoutSession.findFirst
        .mockResolvedValueOnce({
          id: SESSION_ID,
          endedAt,
          _count: { setLogs: 3 },
        })
        .mockResolvedValue(detailRow());

      const session = await service.finish(USER_ID, SESSION_ID);

      expect(workoutSession.update).not.toHaveBeenCalled();
      expect(session.endedAt).toEqual(endedAt);
    });

    it('404s on another user’s session', async () => {
      workoutSession.findFirst.mockResolvedValue(null);

      await expect(
        service.finish(USER_ID, SESSION_ID),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('remove', () => {
    it('404s before deleting anything', async () => {
      workoutSession.findFirst.mockResolvedValue(null);

      await expect(
        service.remove(USER_ID, SESSION_ID),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(workoutSession.delete).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------------- pagination

  describe('list', () => {
    const summaryRow = (id: string, at: Date) => ({
      id,
      startedAt: at,
      endedAt,
      splitName: 'PPL',
      splitDayName: 'Push',
      setLogs: [],
    });

    it('asks for one row more than the page size and reports no next page', async () => {
      workoutSession.findMany.mockResolvedValue([
        summaryRow(SESSION_ID, startedAt),
      ]);

      const page = await service.list(USER_ID, { limit: 2 });

      expect(workoutSession.findMany.mock.calls[0][0].take).toBe(3);
      expect(workoutSession.findMany.mock.calls[0][0].orderBy).toEqual([
        { startedAt: 'desc' },
        { id: 'desc' },
      ]);
      expect(page.items).toHaveLength(1);
      expect(page.nextCursor).toBeNull();
    });

    it('trims the extra row and encodes the last kept row as the cursor', async () => {
      workoutSession.findMany.mockResolvedValue([
        summaryRow(SESSION_ID, startedAt),
        summaryRow(OTHER_SESSION_ID, startedAt),
        summaryRow(SET_ID, startedAt),
      ]);

      const page = await service.list(USER_ID, { limit: 2 });

      expect(page.items).toHaveLength(2);
      expect(page.nextCursor).not.toBeNull();
      expect(decodeSessionCursor(page.nextCursor as string)).toEqual({
        startedAt,
        id: OTHER_SESSION_ID,
      });
    });

    it('turns a cursor into a keyset predicate with an id tiebreak', async () => {
      workoutSession.findMany.mockResolvedValue([]);

      await service.list(USER_ID, {
        cursor: encodeSessionCursor({ startedAt, id: SESSION_ID }),
      });

      expect(workoutSession.findMany.mock.calls[0][0].where).toEqual({
        userId: USER_ID,
        OR: [
          { startedAt: { lt: startedAt } },
          { startedAt, id: { lt: SESSION_ID } },
        ],
      });
    });

    it('defaults to 20 per page', async () => {
      workoutSession.findMany.mockResolvedValue([]);

      await service.list(USER_ID, {});

      expect(workoutSession.findMany.mock.calls[0][0].take).toBe(21);
    });

    it('rejects a malformed cursor with a 400 before querying', async () => {
      for (const bad of [
        'not-base64-at-all!!',
        Buffer.from('no-separator').toString('base64url'),
        Buffer.from(`nonsense|${SESSION_ID}`).toString('base64url'),
        Buffer.from(`${startedAt.toISOString()}|not-a-uuid`).toString(
          'base64url',
        ),
      ]) {
        await expect(
          service.list(USER_ID, { cursor: bad }),
        ).rejects.toBeInstanceOf(BadRequestException);
      }

      expect(workoutSession.findMany).not.toHaveBeenCalled();
    });
  });

  describe('totals', () => {
    it('excludes warm-ups from volume and the working-set count, but not from the exercise count', () => {
      expect(
        totalsOf([
          { exerciseId: 'a', weight: 20, reps: 10, isWarmup: true },
          { exerciseId: 'a', weight: 60, reps: 8, isWarmup: false },
          { exerciseId: 'a', weight: 62.5, reps: 8, isWarmup: false },
          { exerciseId: 'b', weight: 40, reps: 12, isWarmup: true },
        ]),
      ).toEqual({
        exerciseCount: 2,
        workingSetCount: 2,
        // 60 x 8 + 62.5 x 8, and nothing from the two warm-ups.
        totalVolumeKg: 980,
      });
    });

    it('rounds away floating-point noise', () => {
      expect(
        totalsOf([
          { exerciseId: 'a', weight: 0.1, reps: 3, isWarmup: false },
          { exerciseId: 'a', weight: 0.2, reps: 1, isWarmup: false },
        ]).totalVolumeKg,
      ).toBe(0.5);
    });

    it('is all zeroes for a session with nothing logged', () => {
      expect(totalsOf([])).toEqual({
        exerciseCount: 0,
        workingSetCount: 0,
        totalVolumeKg: 0,
      });
    });
  });

  describe('cursor encoding', () => {
    it('round-trips', () => {
      const cursor = { startedAt, id: SESSION_ID };

      expect(decodeSessionCursor(encodeSessionCursor(cursor))).toEqual(cursor);
    });

    it('is opaque and URL-safe', () => {
      const encoded = encodeSessionCursor({ startedAt, id: SESSION_ID });

      expect(encoded).not.toContain(SESSION_ID);
      expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    });
  });
});
