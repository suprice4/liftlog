import {
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { ExercisesService } from './exercises.service';
import { LastPerformanceService } from './last-performance.service';

/**
 * Prisma is mocked, so this suite is offline. Two things are worth noticing
 * about what it asserts:
 *
 * 1. The **arguments** of the raw query - specifically that the user id and
 *    the exercise ids travel as bound parameters and never as text inside the
 *    SQL. That is the only unit-testable guarantee that this one raw query is
 *    injection-safe.
 * 2. The **assembly**: which session wins, which sets come back, and what
 *    counts as the top set. The selection itself is Postgres' job (DISTINCT
 *    ON), and the e2e suite proves that against the real database; here the
 *    raw result is a fixture, so the JavaScript half can be pinned down
 *    exactly.
 */
const USER_ID = 'user-1';
const BENCH = '11111111-1111-4111-8111-111111111111';
const SQUAT = '22222222-2222-4222-8222-222222222222';
const SESSION_1 = '33333333-3333-4333-8333-333333333333';
const SESSION_2 = '44444444-4444-4444-8444-444444444444';

const startedAt = new Date('2026-11-28T17:00:00.000Z');

function latestRow(overrides: Record<string, unknown> = {}) {
  return {
    exerciseId: BENCH,
    sessionId: SESSION_1,
    startedAt,
    splitDayName: 'Push',
    ...overrides,
  };
}

function setRow(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: SESSION_1,
    exerciseId: BENCH,
    setNumber: 1,
    weight: 60,
    reps: 8,
    rpe: null,
    isWarmup: false,
    ...overrides,
  };
}

describe('LastPerformanceService', () => {
  let service: LastPerformanceService;
  let queryRaw: jest.Mock;
  let setLogFindMany: jest.Mock;
  let assertVisible: jest.Mock;

  beforeEach(async () => {
    queryRaw = jest.fn().mockResolvedValue([]);
    setLogFindMany = jest.fn().mockResolvedValue([]);
    assertVisible = jest.fn().mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LastPerformanceService,
        {
          provide: PrismaService,
          useValue: {
            $queryRaw: queryRaw,
            setLog: { findMany: setLogFindMany },
          },
        },
        { provide: ExercisesService, useValue: { assertVisible } },
      ],
    }).compile();

    service = module.get(LastPerformanceService);
  });

  it('returns null for an exercise the user has never finished a working set of', async () => {
    const result = await service.findMany(USER_ID, [BENCH]);

    expect(result.items).toEqual([
      { exerciseId: BENCH, lastPerformance: null },
    ]);
    // Nothing qualified, so the second query is skipped entirely - an
    // `OR: []` would have matched every set in the database.
    expect(setLogFindMany).not.toHaveBeenCalled();
  });

  it('keeps the requested order, including the exercises with no history', async () => {
    queryRaw.mockResolvedValue([latestRow({ exerciseId: SQUAT })]);
    setLogFindMany.mockResolvedValue([setRow({ exerciseId: SQUAT })]);

    const result = await service.findMany(USER_ID, [BENCH, SQUAT]);

    expect(result.items.map((item) => item.exerciseId)).toEqual([BENCH, SQUAT]);
    expect(result.items[0].lastPerformance).toBeNull();
    expect(result.items[1].lastPerformance).not.toBeNull();
  });

  it('returns every set of that exercise in that session, warm-ups flagged', async () => {
    queryRaw.mockResolvedValue([latestRow()]);
    setLogFindMany.mockResolvedValue([
      setRow({ setNumber: 1, weight: 20, reps: 10, isWarmup: true }),
      setRow({ setNumber: 2, weight: 60, reps: 8, rpe: 8 }),
    ]);

    const result = await service.findMany(USER_ID, [BENCH]);
    const last = result.items[0].lastPerformance;

    expect(last).toMatchObject({
      sessionId: SESSION_1,
      startedAt,
      splitDayName: 'Push',
    });
    expect(last?.sets).toEqual([
      { setNumber: 1, weight: 20, reps: 10, rpe: null, isWarmup: true },
      { setNumber: 2, weight: 60, reps: 8, rpe: 8, isWarmup: false },
    ]);
  });

  it('picks the heaviest working set as the top set, ignoring warm-ups', async () => {
    queryRaw.mockResolvedValue([latestRow()]);
    setLogFindMany.mockResolvedValue([
      // A heavier warm-up would be nonsense, but the rule has to be the flag
      // and not the weight, or one mislabelled set changes the headline.
      setRow({ setNumber: 1, weight: 100, reps: 1, isWarmup: true }),
      setRow({ setNumber: 2, weight: 80, reps: 5 }),
    ]);

    const result = await service.findMany(USER_ID, [BENCH]);

    expect(result.items[0].lastPerformance?.topSet).toEqual({
      weight: 80,
      reps: 5,
    });
  });

  it('breaks a top-set tie on reps', async () => {
    queryRaw.mockResolvedValue([latestRow()]);
    setLogFindMany.mockResolvedValue([
      setRow({ setNumber: 1, weight: 80, reps: 5 }),
      setRow({ setNumber: 2, weight: 80, reps: 7 }),
      setRow({ setNumber: 3, weight: 80, reps: 6 }),
    ]);

    const result = await service.findMany(USER_ID, [BENCH]);

    expect(result.items[0].lastPerformance?.topSet).toEqual({
      weight: 80,
      reps: 7,
    });
  });

  it('keeps each exercise to the session the raw query chose for it', async () => {
    queryRaw.mockResolvedValue([
      latestRow({ exerciseId: BENCH, sessionId: SESSION_1 }),
      latestRow({ exerciseId: SQUAT, sessionId: SESSION_2 }),
    ]);
    setLogFindMany.mockResolvedValue([
      setRow({ exerciseId: BENCH, sessionId: SESSION_1, weight: 60 }),
      setRow({ exerciseId: SQUAT, sessionId: SESSION_2, weight: 100 }),
      // A row for the right exercise in the wrong session must not be picked
      // up; the pair query should never return it, but the grouping must not
      // rely on that.
      setRow({ exerciseId: SQUAT, sessionId: SESSION_1, weight: 90 }),
    ]);

    const result = await service.findMany(USER_ID, [BENCH, SQUAT]);

    expect(result.items[1].lastPerformance?.sets).toHaveLength(1);
    expect(result.items[1].lastPerformance?.topSet.weight).toBe(100);
  });

  it('asks for the sets of exactly the (session, exercise) pairs that won', async () => {
    queryRaw.mockResolvedValue([
      latestRow({ exerciseId: BENCH, sessionId: SESSION_1 }),
      latestRow({ exerciseId: SQUAT, sessionId: SESSION_2 }),
    ]);

    await service.findMany(USER_ID, [BENCH, SQUAT]);

    expect(setLogFindMany).toHaveBeenCalledTimes(1);
    expect(setLogFindMany.mock.calls[0][0].where).toEqual({
      OR: [
        { sessionId: SESSION_1, exerciseId: BENCH },
        { sessionId: SESSION_2, exerciseId: SQUAT },
      ],
    });
  });

  it('runs one raw query no matter how many exercises are asked for', async () => {
    await service.findMany(USER_ID, [BENCH, SQUAT]);

    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('binds the user id and the exercise ids as parameters, never as SQL text', async () => {
    await service.findMany(USER_ID, [BENCH, SQUAT]);

    const [strings, ...values] = queryRaw.mock.calls[0] as [
      readonly string[],
      ...unknown[],
    ];
    const sql = [...strings].join('?');

    // The literal values appear nowhere in the statement itself.
    expect(sql).not.toContain(USER_ID);
    expect(sql).not.toContain(BENCH);
    // ...they are bound values: the user id directly, the ids inside the
    // Prisma.join fragment, whose own values are the ids.
    expect(values[0]).toBe(USER_ID);
    expect(
      values.flatMap((value) =>
        typeof value === 'object' && value !== null && 'values' in value
          ? (value as { values: unknown[] }).values
          : [value],
      ),
    ).toEqual(expect.arrayContaining([BENCH, SQUAT]));
  });

  it('de-duplicates the ids before querying but answers once per request', async () => {
    await service.findMany(USER_ID, [BENCH, BENCH]);

    expect(assertVisible).toHaveBeenCalledWith(USER_ID, [BENCH]);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('404s before any query when an id is not visible to the user', async () => {
    assertVisible.mockRejectedValue(new NotFoundException());

    await expect(service.findMany(USER_ID, [BENCH])).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('refuses a raw result that is not the shape it declared', async () => {
    // Raw SQL has no compile-time guarantee that the rows match the type
    // parameter, so the one place in the codebase that uses it checks.
    queryRaw.mockResolvedValue([{ exerciseId: BENCH, sessionId: 42 }]);

    await expect(service.findMany(USER_ID, [BENCH])).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('returns nothing for an empty request without touching the database', async () => {
    const result = await service.findMany(USER_ID, []);

    expect(result.items).toEqual([]);
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
