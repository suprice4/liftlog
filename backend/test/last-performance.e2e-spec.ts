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
 * Task 7 Part B, against the real database. What is being proved:
 *
 * 1. **Which session wins.** A benches in two finished sessions and then
 *    starts a third and benches in that too; "last time" must be session 2 -
 *    the latest *finished* one, not the one in progress and not the oldest.
 * 2. A lift the user has only ever warmed up on has no last performance.
 * 3. An **archived** custom exercise still answers, because that is the case
 *    a history screen exists for. (Contrast `POST .../sets`, which refuses an
 *    archived exercise - planning and history differ on purpose.)
 * 4. **Isolation**: B asking about A's custom exercise is a 404, not a 403,
 *    and B's own bench history never appears in A's answer.
 * 5. The validation boundary: 21 ids, a duplicate id and a non-UUID are all
 *    400s.
 *
 * ThrottlerGuard is stubbed for the same reason as in the other suites: this
 * one makes well over 100 requests from a single IP, and the per-IP limit is
 * covered by throttle.e2e-spec.ts.
 */
describe('Last performance (e2e)', () => {
  let app: INestApplication<App>;
  let users: UsersService;
  let prisma: PrismaService;

  const password = 'correct horse battery staple';
  const stamp = Date.now();

  const userA = { email: `lp-a+${stamp}@liftlog.test`, id: '', token: '' };
  const userB = { email: `lp-b+${stamp}@liftlog.test`, id: '', token: '' };

  let bench = '';
  let squat = '';
  let curl = '';
  let pushDayId = '';
  let customId = '';

  let session1 = '';
  let session2 = '';
  let session3 = '';

  interface LastPerformance {
    sessionId: string;
    startedAt: string;
    splitDayName: string | null;
    sets: {
      setNumber: number;
      weight: number;
      reps: number;
      rpe: number | null;
      isWarmup: boolean;
    }[];
    topSet: { weight: number; reps: number };
  }
  interface Item {
    exerciseId: string;
    lastPerformance: LastPerformance | null;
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

  async function ask(
    user: typeof userA,
    exerciseIds: string[],
  ): Promise<Item[]> {
    const response = await request(app.getHttpServer())
      .get(`/exercises/last-performance?exerciseIds=${exerciseIds.join(',')}`)
      .set(asUser(user))
      .expect(200);

    return (response.body as { items: Item[] }).items;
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
        name: `Pec Deck ${stamp}`,
        muscleGroup: 'CHEST',
        equipment: 'MACHINE',
      })
      .expect(201);
    customId = custom.body.id as string;
  }, 120_000);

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

  // ------------------------------------------------- the question it answers

  describe('picking the right session', () => {
    it('requires a token', async () => {
      await request(app.getHttpServer())
        .get(`/exercises/last-performance?exerciseIds=${bench}`)
        .expect(401);
    });

    it('returns null before the user has done anything', async () => {
      const items = await ask(userA, [bench]);

      expect(items).toEqual([{ exerciseId: bench, lastPerformance: null }]);
    }, 30_000);

    it('does two Push sessions and one that is still in progress', async () => {
      session1 = await doWorkout(userA, { splitDayId: pushDayId }, [
        { exerciseId: bench, weight: 60, reps: 8 },
        { exerciseId: bench, weight: 60, reps: 8 },
      ]);

      session2 = await doWorkout(userA, { splitDayId: pushDayId }, [
        { exerciseId: bench, weight: 20, reps: 10, isWarmup: true },
        { exerciseId: bench, weight: 65, reps: 6, rpe: 8 },
        { exerciseId: bench, weight: 65, reps: 7, rpe: 9 },
        // Only ever warmed up, in any session: no last performance.
        { exerciseId: curl, weight: 15, reps: 12, isWarmup: true },
      ]);

      const started = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userA))
        .send({ splitDayId: pushDayId })
        .expect(201);
      session3 = started.body.id as string;

      // Much heavier than session 2, and it must still be ignored: the
      // session the user is standing in is not "last time".
      await request(app.getHttpServer())
        .post(`/sessions/${session3}/sets`)
        .set(asUser(userA))
        .send({ exerciseId: bench, weight: 90, reps: 3 })
        .expect(201);

      expect(session1).not.toBe(session2);
    }, 120_000);

    it('answers with session 2: the latest finished one', async () => {
      const [item] = await ask(userA, [bench]);
      const last = item.lastPerformance;

      expect(last?.sessionId).toBe(session2);
      expect(last?.splitDayName).toBe('Push');
      // Every set of that exercise in that session, warm-up included and
      // flagged, in setNumber order.
      expect(last?.sets).toEqual([
        { setNumber: 1, weight: 20, reps: 10, rpe: null, isWarmup: true },
        { setNumber: 2, weight: 65, reps: 6, rpe: 8, isWarmup: false },
        { setNumber: 3, weight: 65, reps: 7, rpe: 9, isWarmup: false },
      ]);
      // Heaviest working set, tie on weight broken by the extra rep.
      expect(last?.topSet).toEqual({ weight: 65, reps: 7 });
    }, 30_000);

    it('returns null for a lift the user has only warmed up on', async () => {
      const [item] = await ask(userA, [curl]);

      expect(item.lastPerformance).toBeNull();
    }, 30_000);

    it('keeps the requested order and reports the untouched lift as null', async () => {
      const items = await ask(userA, [squat, bench, curl]);

      expect(items.map((item) => item.exerciseId)).toEqual([
        squat,
        bench,
        curl,
      ]);
      expect(items[0].lastPerformance).toBeNull();
      expect(items[1].lastPerformance?.sessionId).toBe(session2);
      expect(items[2].lastPerformance).toBeNull();
    }, 30_000);

    it('gives the same answer through the single-exercise route', async () => {
      const response = await request(app.getHttpServer())
        .get(`/exercises/${bench}/last-performance`)
        .set(asUser(userA))
        .expect(200);

      const item = response.body as Item;
      expect(item.exerciseId).toBe(bench);
      expect(item.lastPerformance?.sessionId).toBe(session2);
    }, 30_000);

    it('moves on to session 3 once it is finished', async () => {
      await request(app.getHttpServer())
        .post(`/sessions/${session3}/finish`)
        .set(asUser(userA))
        .expect(200);

      const [item] = await ask(userA, [bench]);

      expect(item.lastPerformance?.sessionId).toBe(session3);
      expect(item.lastPerformance?.topSet).toEqual({ weight: 90, reps: 3 });
    }, 30_000);
  });

  // ------------------------------------------------------ archived exercises

  describe('an archived exercise with history', () => {
    it('logs the custom exercise, then archives it', async () => {
      await doWorkout(userA, {}, [
        { exerciseId: customId, weight: 40, reps: 12 },
      ]);

      // It has logged sets, so DELETE archives rather than deletes it.
      await request(app.getHttpServer())
        .delete(`/exercises/${customId}`)
        .set(asUser(userA))
        .expect(204);

      // Gone from the picker...
      const list = await request(app.getHttpServer())
        .get('/exercises')
        .set(asUser(userA))
        .expect(200);
      expect(
        (list.body as { id: string }[]).some((row) => row.id === customId),
      ).toBe(false);
    }, 120_000);

    it('still reports its last performance', async () => {
      const [item] = await ask(userA, [customId]);

      expect(item.lastPerformance?.topSet).toEqual({ weight: 40, reps: 12 });
      // Freestyle session, so there is no day name to snapshot.
      expect(item.lastPerformance?.splitDayName).toBeNull();
    }, 30_000);
  });

  // --------------------------------------------------------------- isolation

  describe("user B against user A's data", () => {
    it("404s on A's custom exercise instead of answering", async () => {
      await request(app.getHttpServer())
        .get(`/exercises/last-performance?exerciseIds=${customId}`)
        .set(asUser(userB))
        .expect(404);

      await request(app.getHttpServer())
        .get(`/exercises/${customId}/last-performance`)
        .set(asUser(userB))
        .expect(404);
    }, 30_000);

    it('404s on the whole batch when one id is not visible', async () => {
      // Not a partial answer: one bad id fails the request, so a caller
      // cannot probe ids by watching which entries come back null.
      await request(app.getHttpServer())
        .get(`/exercises/last-performance?exerciseIds=${bench},${customId}`)
        .set(asUser(userB))
        .expect(404);
    }, 30_000);

    it("does not let B's bench history into A's answer, or A's into B's", async () => {
      await doWorkout(userB, {}, [{ exerciseId: bench, weight: 150, reps: 1 }]);

      const [forA] = await ask(userA, [bench]);
      expect(forA.lastPerformance?.sessionId).toBe(session3);
      expect(forA.lastPerformance?.topSet.weight).toBe(90);

      const [forB] = await ask(userB, [bench]);
      expect(forB.lastPerformance?.topSet).toEqual({ weight: 150, reps: 1 });
      expect(forB.lastPerformance?.sessionId).not.toBe(session3);
    }, 120_000);
  });

  // -------------------------------------------------------------- validation

  describe('the batch boundary', () => {
    it('rejects an empty or missing list', async () => {
      await request(app.getHttpServer())
        .get('/exercises/last-performance')
        .set(asUser(userA))
        .expect(400);

      await request(app.getHttpServer())
        .get('/exercises/last-performance?exerciseIds=')
        .set(asUser(userA))
        .expect(400);
    }, 30_000);

    it('rejects a non-UUID id', async () => {
      await request(app.getHttpServer())
        .get(`/exercises/last-performance?exerciseIds=${bench},nope`)
        .set(asUser(userA))
        .expect(400);
    }, 30_000);

    it('rejects a duplicate id', async () => {
      await request(app.getHttpServer())
        .get(`/exercises/last-performance?exerciseIds=${bench},${bench}`)
        .set(asUser(userA))
        .expect(400);
    }, 30_000);

    it('rejects 21 ids and accepts 20', async () => {
      const library = await request(app.getHttpServer())
        .get('/exercises')
        .set(asUser(userA))
        .expect(200);
      const ids = (library.body as { id: string }[])
        .map((row) => row.id)
        .slice(0, 21);
      expect(ids).toHaveLength(21);

      await request(app.getHttpServer())
        .get(`/exercises/last-performance?exerciseIds=${ids.join(',')}`)
        .set(asUser(userA))
        .expect(400);

      const ok = await ask(userA, ids.slice(0, 20));
      expect(ok).toHaveLength(20);
    }, 60_000);

    it("does not treat 'last-performance' as an exercise id", async () => {
      // The batch route is declared before `:id`; this is the regression test
      // for that ordering.
      const response = await request(app.getHttpServer())
        .get(`/exercises/last-performance?exerciseIds=${bench}`)
        .set(asUser(userA))
        .expect(200);

      expect(response.body.items).toHaveLength(1);
    }, 30_000);
  });
});
