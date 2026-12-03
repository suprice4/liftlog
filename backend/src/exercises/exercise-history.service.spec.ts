import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { decodeSessionCursor } from '../sessions/session-select';
import { ExerciseHistoryService } from './exercise-history.service';
import { ExercisesService } from './exercises.service';

/**
 * Prisma is mocked, so this suite is offline and pins down the parts that are
 * this service's own: the `where` it builds (ownership, finished-only, the
 * working-set filter), the `take: limit + 1` paging trick, and the per-entry
 * derivation of topSet, working-set count and volume. Whether Postgres
 * actually returns the right rows for that `where` is the e2e suite's job.
 */
const USER_ID = 'user-1';
const BENCH = '11111111-1111-4111-8111-111111111111';
const SESSION_1 = '33333333-3333-4333-8333-333333333333';
const SESSION_2 = '44444444-4444-4444-8444-444444444444';

function set(overrides: Record<string, unknown> = {}) {
  return {
    setNumber: 1,
    weight: 60,
    reps: 8,
    rpe: null,
    isWarmup: false,
    ...overrides,
  };
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_1,
    startedAt: new Date('2026-11-28T17:00:00.000Z'),
    endedAt: new Date('2026-11-28T18:00:00.000Z'),
    splitName: 'PPL',
    splitDayName: 'Push',
    setLogs: [set()],
    ...overrides,
  };
}

describe('ExerciseHistoryService', () => {
  let service: ExerciseHistoryService;
  let findMany: jest.Mock;
  let assertVisible: jest.Mock;

  beforeEach(async () => {
    findMany = jest.fn().mockResolvedValue([]);
    assertVisible = jest.fn().mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExerciseHistoryService,
        {
          provide: PrismaService,
          useValue: { workoutSession: { findMany } },
        },
        { provide: ExercisesService, useValue: { assertVisible } },
      ],
    }).compile();

    service = module.get(ExerciseHistoryService);
  });

  it('checks visibility before querying, and lets the 404 through', async () => {
    assertVisible.mockRejectedValue(new NotFoundException());

    await expect(service.findMany(USER_ID, BENCH, {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(findMany).not.toHaveBeenCalled();
  });

  it('scopes to the user, to finished sessions, and to working sets of this exercise', async () => {
    await service.findMany(USER_ID, BENCH, {});

    const args = findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({
      userId: USER_ID,
      endedAt: { not: null },
      setLogs: { some: { exerciseId: BENCH, isWarmup: false } },
    });
    // Only this exercise's sets are selected, so a 12-exercise session does
    // not transfer 40 rows to answer a question about one lift.
    expect(args.select.setLogs.where).toEqual({ exerciseId: BENCH });
    // The order has to match the cursor's tiebreak exactly.
    expect(args.orderBy).toEqual([{ startedAt: 'desc' }, { id: 'desc' }]);
  });

  it('has no history as an empty page, not an error', async () => {
    const page = await service.findMany(USER_ID, BENCH, {});

    expect(page).toEqual({ items: [], nextCursor: null });
  });

  it('derives the top set, the working-set count and the volume', async () => {
    findMany.mockResolvedValue([
      row({
        setLogs: [
          set({ setNumber: 1, weight: 20, reps: 10, isWarmup: true }),
          set({ setNumber: 2, weight: 80, reps: 8 }),
          set({ setNumber: 3, weight: 80, reps: 10 }),
          set({ setNumber: 4, weight: 75, reps: 10 }),
        ],
      }),
    ]);

    const [entry] = (await service.findMany(USER_ID, BENCH, {})).items;

    // Heaviest first, then most reps at that weight - so 80 x 10, not 80 x 8.
    expect(entry.topSet).toEqual({ weight: 80, reps: 10 });
    // The warm-up counts towards neither.
    expect(entry.workingSetCount).toBe(3);
    expect(entry.volumeKg).toBe(80 * 8 + 80 * 10 + 75 * 10);
    // ...but it is still returned, flagged, so the screen can dim it.
    expect(entry.sets).toHaveLength(4);
    expect(entry.sets[0].isWarmup).toBe(true);
  });

  it('rounds the volume, because a float sum is not exact', async () => {
    findMany.mockResolvedValue([
      row({
        setLogs: [
          set({ weight: 62.5, reps: 7 }),
          set({ weight: 0.1, reps: 3 }),
        ],
      }),
    ]);

    const [entry] = (await service.findMany(USER_ID, BENCH, {})).items;

    expect(entry.volumeKg).toBe(437.8);
  });

  it('takes one more row than the page size and reports the cursor', async () => {
    findMany.mockResolvedValue([
      row({ id: SESSION_1 }),
      row({ id: SESSION_2, startedAt: new Date('2026-11-26T17:00:00.000Z') }),
    ]);

    const page = await service.findMany(USER_ID, BENCH, { limit: 1 });

    expect(findMany.mock.calls[0][0].take).toBe(2);
    // The extra row is the *detection* of a next page, not part of this one.
    expect(page.items).toHaveLength(1);
    expect(page.items[0].sessionId).toBe(SESSION_1);
    expect(page.nextCursor).not.toBeNull();
    // The cursor is the sort key of the last row *returned*, so the next page
    // starts just after it.
    expect(decodeSessionCursor(page.nextCursor as string)).toEqual({
      startedAt: new Date('2026-11-28T17:00:00.000Z'),
      id: SESSION_1,
    });
  });

  it('reports no cursor on the last page', async () => {
    findMany.mockResolvedValue([row()]);

    const page = await service.findMany(USER_ID, BENCH, { limit: 1 });

    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
  });

  it('narrows the window when a cursor is passed', async () => {
    const first = await service.findMany(USER_ID, BENCH, { limit: 1 });
    expect(first).toBeDefined();

    findMany.mockResolvedValue([]);
    await service.findMany(USER_ID, BENCH, {
      cursor: Buffer.from(
        `2026-11-28T17:00:00.000Z|${SESSION_1}`,
        'utf8',
      ).toString('base64url'),
    });

    const args = findMany.mock.calls[1][0];
    expect(args.where.OR).toEqual([
      { startedAt: { lt: new Date('2026-11-28T17:00:00.000Z') } },
      {
        startedAt: new Date('2026-11-28T17:00:00.000Z'),
        id: { lt: SESSION_1 },
      },
    ]);
  });

  /**
   * The `some` filter guarantees a working set exists, so this can only
   * happen if one is deleted between the filter and the read. Dropping the
   * row is honest; inventing a topSet would not be.
   */
  it('drops a row that somehow has no working set', async () => {
    findMany.mockResolvedValue([
      row({ setLogs: [set({ isWarmup: true })] }),
      row({ id: SESSION_2 }),
    ]);

    const page = await service.findMany(USER_ID, BENCH, {});

    expect(page.items.map((item) => item.sessionId)).toEqual([SESSION_2]);
  });
});
