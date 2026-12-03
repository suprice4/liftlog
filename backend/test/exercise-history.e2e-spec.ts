import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { PrismaService } from './../src/prisma/prisma.service';
import { UsersService } from './../src/users/users.service';

/**
 * `GET /exercises/:id/history`, against the real database. What is proved:
 *
 * 1. **Which sessions appear, and in what order.** Three finished bench
 *    sessions plus one in progress: the three come back newest first and the
 *    active one does not come back at all.
 * 2. A session where the user **only warmed up** on the lift is not history,
 *    matching the "last time" definition exactly - the first row here is the
 *    session `last-performance` reports.
 * 3. **The cursor**: two pages of one row stitch together into the same
 *    sequence as one page of two, with nothing skipped or repeated, and the
 *    last page reports `nextCursor: null`.
 * 4. **Per-entry numbers**: only this exercise's sets, warm-ups flagged but
 *    excluded from topSet, workingSetCount and volumeKg.
 * 5. **Isolation**: B asking for A's custom exercise is a **404** (not a 403,
 *    which would confirm the row exists), and A's history never contains B's
 *    sets of a shared default exercise.
 * 6. The validation boundary: a non-UUID id, limit 0, limit 51 and a junk
 *    cursor are all 400s.
 *
 * ThrottlerGuard is stubbed for the same reason as the other suites: this one
 * makes far more than 100 requests from one IP, and the per-IP limit has its
 * own spec.
 */
describe('Exercise history (e2e)', () => {
  let app: INestApplication<App>;
  let users: UsersService;
  let prisma: PrismaService;

  const password = 'correct horse battery staple';
  const stamp = Date.now();

  const userA = { email: `eh-a+${stamp}@liftlog.test`, id: '', token: '' };
  const userB = { email: `eh-b+${stamp}@liftlog.test`, id: '', token: '' };

  let bench = '';
  let squat = '';
  let curl = '';
  let pushDayId = '';
  let customId = '';
  let archivedId = '';

  let session1 = '';
  let session2 = '';
  let session3 = '';

  interface Entry {
    sessionId: string;
    startedAt: string;
    endedAt: string | null;
    splitName: string | null;
    splitDayName: string | null;
    sets: {
      setNumber: number;
      weight: number;
      reps: number;
      rpe: number | null;
      isWarmup: boolean;
    }[];
    topSet: { weight: number; reps: number };
    workingSetCount: number;
    volumeKg: number;
  }
  interface Page {
    items: Entry[];
    nextCursor: string | null;
  }

  function asUser(user: typeof userA) {
    return { Authorization: `Bearer ${user.token}` };
  }

  async function registerUser(user: typeof userA) {
    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: user.email, password })
      .expect(201);

    user.id = response.body.user.id as string;
    user.token = response.body.accessToken as string;
  }

  async function history(
    user: typeof userA,
    exerciseId: string,
    query = '',
  ): Promise<Page> {
    const response = await request(app.getHttpServer())
      .get(`/exercises/${exerciseId}/history${query}`)
      .set(asUser(user))
      .expect(200);

    return response.body as Page;
  }

  /** Start a session, log the given sets, finish it. Returns its id. */
  async function doWorkout(
    user: typeof userA,
    body: Record<string, unknown>,
    sets: Record<string, unknown>[],
  ): Promise<string> {
    const started = await request(app.getHttpServer())
      .post('/sessions')
      .set(asUser(user))
      .send(body)
      .expect(201);
    const id = started.body.id as string;

    for (const set of sets) {
      await request(app.getHttpServer())
        .post(`/sessions/${id}/sets`)
        .set(asUser(user))
        .send(set)
        .expect(201);
    }

    await request(app.getHttpServer())
      .post(`/sessions/${id}/finish`)
      .set(asUser(user))
      .expect(200);

    return id;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    const expressApp =
      moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(expressApp, expressApp.get(ConfigService));
    app = expressApp;
    await app.init();

    users = app.get(UsersService);
    prisma = app.get(PrismaService);

    await registerUser(userA);
    await registerUser(userB);

    const library = await request(app.getHttpServer())
      .get('/exercises')
      .set(asUser(userA))
      .expect(200);

    const byName = (name: string): string => {
      const found = (library.body as { id: string; name: string }[]).find(
        (exercise) => exercise.name === name,
      );
      if (!found) {
        throw new Error(
          `Seeded exercise "${name}" is missing - run npm run db:seed`,
        );
      }
      return found.id;
    };

    bench = byName('Barbell Bench Press');
    squat = byName('Back Squat');
    curl = byName('Barbell Curl');

    const split = await request(app.getHttpServer())
      .post('/splits')
      .set(asUser(userA))
      .send({
        name: 'PPL',
        days: [
          {
            name: 'Push',
            exercises: [
              {
                exerciseId: bench,
                targetSets: 3,
                targetRepsMin: 5,
                targetRepsMax: 8,
              },
            ],
          },
        ],
      })
      .expect(201);
    pushDayId = split.body.days[0].id as string;

    const custom = await request(app.getHttpServer())
      .post('/exercises')
      .set(asUser(userA))
      .send({
        name: `Cable Fly ${stamp}`,
        muscleGroup: 'CHEST',
        equipment: 'CABLE',
      })
      .expect(201);
    customId = custom.body.id as string;

    /**
     * A's workouts and B's are built **concurrently**, because they belong to
     * different users and nothing in one depends on the other. A's own chain
     * stays sequential: "one active session per user" is a service rule, so
     * two of A's workouts at once would 409.
     *
     * This hook makes about forty round trips to a free Supabase instance
     * while nine other suites are doing the same, and the house rule for a
     * slow hook is to parallelise what is independent rather than to raise
     * the timeout again.
     */
    await Promise.all([
      (async () => {
        // Three finished bench sessions, oldest first, plus squats in the
        // middle one so the per-exercise filter has something to exclude.
        session1 = await doWorkout(userA, { splitDayId: pushDayId }, [
          { exerciseId: bench, weight: 20, reps: 10, isWarmup: true },
          { exerciseId: bench, weight: 60, reps: 8 },
          { exerciseId: bench, weight: 60, reps: 7 },
        ]);
        session2 = await doWorkout(userA, { splitDayId: pushDayId }, [
          { exerciseId: bench, weight: 65, reps: 8, rpe: 8 },
          { exerciseId: squat, weight: 100, reps: 5 },
        ]);
        session3 = await doWorkout(userA, {}, [
          { exerciseId: bench, weight: 70, reps: 5 },
          { exerciseId: bench, weight: 70, reps: 6 },
        ]);

        // Warm-ups only: a session, but not a performance of the curl.
        await doWorkout(userA, {}, [
          { exerciseId: curl, weight: 15, reps: 12, isWarmup: true },
        ]);

        // A custom exercise that is used and then deleted, i.e. archived. Its
        // history has to survive that, which is what archiving exists for.
        const archived = await request(app.getHttpServer())
          .post('/exercises')
          .set(asUser(userA))
          .send({
            name: `Nautilus Press ${stamp}`,
            muscleGroup: 'CHEST',
            equipment: 'MACHINE',
          })
          .expect(201);
        archivedId = archived.body.id as string;

        await doWorkout(userA, {}, [
          { exerciseId: archivedId, weight: 50, reps: 10 },
        ]);
        await request(app.getHttpServer())
          .delete(`/exercises/${archivedId}`)
          .set(asUser(userA))
          .expect(204);
      })(),
      // B's own bench work, which must never appear in A's history.
      doWorkout(userB, {}, [{ exerciseId: bench, weight: 200, reps: 1 }]),
    ]);

    // Still running, and started last so every setup workout above could run:
    // one active session per user is enforced by the service.
    await request(app.getHttpServer())
      .post('/sessions')
      .set(asUser(userA))
      .send({})
      .expect(201);
  }, 180_000);

  afterAll(async () => {
    // History first, then the account: SetLog.exercise is onDelete: Restrict,
    // so a user whose custom exercise has logged sets cannot be cascaded away
    // in an order Postgres guarantees. Same reason as sessions.e2e-spec.ts.
    for (const user of [userA, userB]) {
      if (user.id) {
        await prisma.workoutSession.deleteMany({ where: { userId: user.id } });
        await users.deleteById(user.id);
      }
    }
    await app.close();
  });

  describe('which sessions it returns', () => {
    it('requires a token', async () => {
      await request(app.getHttpServer())
        .get(`/exercises/${bench}/history`)
        .expect(401);
    });

    it('returns the finished sessions, newest first', async () => {
      const page = await history(userA, bench);

      expect(page.items.map((item) => item.sessionId)).toEqual([
        session3,
        session2,
        session1,
      ]);
      expect(page.nextCursor).toBeNull();
    });

    it('excludes the active session', async () => {
      const active = await request(app.getHttpServer())
        .get('/sessions/active')
        .set(asUser(userA))
        .expect(200);

      const activeId = active.body.session.id as string;
      const page = await history(userA, bench);

      expect(page.items.map((item) => item.sessionId)).not.toContain(activeId);
    });

    it('does not count a session the user only warmed up in', async () => {
      // The same rule "last time" uses, so the two screens cannot disagree.
      const page = await history(userA, curl);

      expect(page.items).toEqual([]);
    });

    it('agrees with last-performance about the most recent session', async () => {
      const page = await history(userA, bench);
      const last = await request(app.getHttpServer())
        .get(`/exercises/${bench}/last-performance`)
        .set(asUser(userA))
        .expect(200);

      expect(page.items[0].sessionId).toBe(
        last.body.lastPerformance.sessionId as string,
      );
    });

    it('is an empty page, not a 404, for a lift with no history', async () => {
      const page = await history(userA, customId);

      expect(page).toEqual({ items: [], nextCursor: null });
    });

    it('still answers for an archived exercise', async () => {
      const page = await history(userA, archivedId);

      expect(page.items).toHaveLength(1);
      expect(page.items[0].topSet).toEqual({ weight: 50, reps: 10 });
    });
  });

  describe('what each entry says', () => {
    it('returns only this exercise and flags the warm-ups', async () => {
      const page = await history(userA, bench);
      const oldest = page.items[2];

      expect(oldest.sessionId).toBe(session1);
      expect(oldest.sets).toHaveLength(3);
      expect(oldest.sets[0]).toMatchObject({
        setNumber: 1,
        weight: 20,
        isWarmup: true,
      });
      // The squat set from session 2 is not in session 2's bench entry.
      expect(page.items[1].sets).toHaveLength(1);
      expect(page.items[1].sets[0].weight).toBe(65);
    });

    it('derives topSet, workingSetCount and volume from the working sets', async () => {
      const page = await history(userA, bench);
      const oldest = page.items[2];

      expect(oldest.topSet).toEqual({ weight: 60, reps: 8 });
      expect(oldest.workingSetCount).toBe(2);
      // The 20 kg warm-up is excluded: 60x8 + 60x7, not 20x10 as well.
      expect(oldest.volumeKg).toBe(900);
    });

    it('carries the split snapshots, and null for freestyle', async () => {
      const page = await history(userA, bench);

      expect(page.items[2]).toMatchObject({
        splitName: 'PPL',
        splitDayName: 'Push',
      });
      // session3 was started without a split day.
      expect(page.items[0]).toMatchObject({
        splitName: null,
        splitDayName: null,
      });
      expect(page.items[0].endedAt).not.toBeNull();
    });
  });

  describe('pagination', () => {
    it('stitches two pages into the same sequence as one', async () => {
      const whole = await history(userA, bench);

      const first = await history(userA, bench, '?limit=2');
      expect(first.items).toHaveLength(2);
      expect(first.nextCursor).not.toBeNull();

      const second = await history(
        userA,
        bench,
        `?limit=2&cursor=${encodeURIComponent(first.nextCursor as string)}`,
      );

      expect([...first.items, ...second.items].map((i) => i.sessionId)).toEqual(
        whole.items.map((i) => i.sessionId),
      );
      expect(second.nextCursor).toBeNull();
    });

    it('rejects a junk cursor with a 400', async () => {
      await request(app.getHttpServer())
        .get(`/exercises/${bench}/history?cursor=not-a-cursor`)
        .set(asUser(userA))
        .expect(400);
    });

    it('rejects a limit outside 1-50', async () => {
      for (const limit of [0, 51, -1, 'abc']) {
        await request(app.getHttpServer())
          .get(`/exercises/${bench}/history?limit=${limit}`)
          .set(asUser(userA))
          .expect(400);
      }
    });

    it('rejects a non-UUID exercise id with a 400', async () => {
      await request(app.getHttpServer())
        .get('/exercises/not-a-uuid/history')
        .set(asUser(userA))
        .expect(400);
    });
  });

  describe('isolation between users', () => {
    it("is a 404 for another user's custom exercise, not a 403", async () => {
      // A 403 would confirm the row exists. 404 is the only safe answer.
      await request(app.getHttpServer())
        .get(`/exercises/${customId}/history`)
        .set(asUser(userB))
        .expect(404);
    });

    it('never mixes two users on a shared default exercise', async () => {
      const mine = await history(userA, bench);
      const theirs = await history(userB, bench);

      expect(mine.items).toHaveLength(3);
      expect(theirs.items).toHaveLength(1);
      // B's 200 kg single is B's alone.
      expect(
        mine.items.flatMap((item) => item.sets.map((s) => s.weight)),
      ).not.toContain(200);
      expect(theirs.items[0].topSet).toEqual({ weight: 200, reps: 1 });
    });
  });
});
