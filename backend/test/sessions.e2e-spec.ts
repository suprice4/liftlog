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
 * Three real users against the real database. What is being proved:
 *
 * 1. The workout a user actually does: start from a Push day, log sets on the
 *    planned lifts plus one that was not planned, fix a set, delete the
 *    middle set of three and watch the rest renumber, see it as the active
 *    session with its plan attached, finish it, find it in history with the
 *    right volume.
 * 2. **Snapshots.** Deleting the split day afterwards leaves the session with
 *    `splitDayId: null` and `splitDayName: "Push"` - history outliving the
 *    plan, which is the whole point of the two snapshot columns.
 * 3. **The archive path promised in Task 3**, now that there is history to
 *    archive against: deleting a custom exercise that has logged sets
 *    archives it instead, strips it from split days, keeps it readable by id,
 *    and leaves the session's sets alone.
 * 4. Cursor pagination over 25 finished sessions, with no duplicates or gaps.
 * 5. Isolation: user B gets a 404 on every session and set route using A's
 *    real ids.
 *
 * ThrottlerGuard is stubbed out for the same reason as in splits.e2e-spec.ts:
 * this suite makes several hundred requests from one IP, and the per-IP limit
 * is covered by throttle.e2e-spec.ts.
 */
describe('Sessions (e2e)', () => {
  let app: INestApplication<App>;
  let users: UsersService;
  let prisma: PrismaService;

  const password = 'correct horse battery staple';
  const stamp = Date.now();

  const userA = { email: `se-a+${stamp}@liftlog.test`, id: '', token: '' };
  const userB = { email: `se-b+${stamp}@liftlog.test`, id: '', token: '' };
  const userC = { email: `se-c+${stamp}@liftlog.test`, id: '', token: '' };
  // Only used by the idempotency block, so finishing sessions there cannot
  // disturb another block's history assertions.
  const userD = { email: `se-d+${stamp}@liftlog.test`, id: '', token: '' };

  let bench = '';
  let overheadPress = '';
  let barbellRow = '';

  let splitId = '';
  let pushDayId = '';
  let pullDayId = '';

  let sessionId = '';
  let benchSetIds: string[] = [];

  interface SetView {
    id: string;
    setNumber: number;
    weight: number;
    reps: number;
    rpe: number | null;
    isWarmup: boolean;
  }
  interface ExerciseGroup {
    exercise: { id: string; name: string; isCustom: boolean };
    sets: SetView[];
  }
  interface SessionDetail {
    id: string;
    splitDayId: string | null;
    splitName: string | null;
    splitDayName: string | null;
    startedAt: string;
    endedAt: string | null;
    durationSeconds: number | null;
    notes: string | null;
    exerciseCount: number;
    workingSetCount: number;
    totalVolumeKg: number;
    exercises: ExerciseGroup[];
    plan?: { exercise: { id: string }; targetSets: number }[];
  }

  async function registerUser(user: typeof userA) {
    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: user.email, password })
      .expect(201);

    user.id = response.body.user.id as string;
    user.token = response.body.accessToken as string;
  }

  function asUser(user: typeof userA) {
    return { Authorization: `Bearer ${user.token}` };
  }

  function groupFor(session: SessionDetail, exerciseId: string): ExerciseGroup {
    const group = session.exercises.find(
      (entry) => entry.exercise.id === exerciseId,
    );
    if (!group) {
      throw new Error(`No sets logged for exercise ${exerciseId}`);
    }
    return group;
  }

  async function logSet(
    user: typeof userA,
    session: string,
    body: Record<string, unknown>,
  ): Promise<SessionDetail> {
    const response = await request(app.getHttpServer())
      .post(`/sessions/${session}/sets`)
      .set(asUser(user))
      .send(body)
      .expect(201);

    return response.body as SessionDetail;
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
    await registerUser(userC);
    await registerUser(userD);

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
    overheadPress = byName('Overhead Press');
    barbellRow = byName('Barbell Row');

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
                targetRepsMin: 6,
                targetRepsMax: 8,
              },
              {
                exerciseId: overheadPress,
                targetSets: 3,
                targetRepsMin: 8,
                targetRepsMax: 10,
              },
            ],
          },
          { name: 'Pull' },
        ],
      })
      .expect(201);

    splitId = split.body.id as string;
    pushDayId = split.body.days[0].id as string;
    pullDayId = split.body.days[1].id as string;
  }, 120_000);

  afterAll(async () => {
    // Sessions go first, then the accounts. `SetLog.exercise` is
    // onDelete: Restrict, so deleting a user whose custom exercise has logged
    // sets could be refused depending on the order Postgres applies the
    // cascades; removing the history explicitly makes the cleanup
    // deterministic.
    for (const user of [userA, userB, userC, userD]) {
      if (user.id) {
        await prisma.workoutSession.deleteMany({ where: { userId: user.id } });
        await users.deleteById(user.id);
      }
    }
    await app.close();
  });

  // ------------------------------------------------------- 1. full workout

  describe('a whole workout, start to finish', () => {
    it('requires a token', async () => {
      await request(app.getHttpServer()).get('/sessions').expect(401);
      await request(app.getHttpServer()).get('/sessions/active').expect(401);
    });

    it('reports no active session before anything starts', async () => {
      const response = await request(app.getHttpServer())
        .get('/sessions/active')
        .set(asUser(userA))
        .expect(200);

      expect(response.body).toEqual({ session: null });
    }, 30_000);

    it('starts from the Push day and snapshots the names', async () => {
      const response = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userA))
        .send({ splitDayId: pushDayId })
        .expect(201);

      const session = response.body as SessionDetail;
      sessionId = session.id;

      expect(session).toMatchObject({
        splitDayId: pushDayId,
        splitName: 'PPL',
        splitDayName: 'Push',
        endedAt: null,
        durationSeconds: null,
        exerciseCount: 0,
        workingSetCount: 0,
        totalVolumeKg: 0,
      });
      expect(session.exercises).toEqual([]);
      // Active and the day still exists, so the plan rides along.
      expect(session.plan?.map((entry) => entry.exercise.id)).toEqual([
        bench,
        overheadPress,
      ]);
    }, 30_000);

    it('409s on a second session and names the active one', async () => {
      const response = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userA))
        .send({ splitDayId: pushDayId })
        .expect(409);

      expect(response.body.details).toMatchObject({
        activeSessionId: sessionId,
      });
      expect(typeof response.body.details.startedAt).toBe('string');
    }, 30_000);

    it("404s on another user's split day instead of starting a session", async () => {
      await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userB))
        .send({ splitDayId: pushDayId })
        .expect(404);
    }, 30_000);

    it('logs three sets of bench, numbering them 1, 2, 3', async () => {
      await logSet(userA, sessionId, {
        exerciseId: bench,
        weight: 60,
        reps: 8,
      });
      await logSet(userA, sessionId, {
        exerciseId: bench,
        weight: 60,
        reps: 8,
      });
      const session = await logSet(userA, sessionId, {
        exerciseId: bench,
        weight: 60,
        reps: 6,
        rpe: 9,
      });

      const group = groupFor(session, bench);
      expect(group.sets.map((set) => set.setNumber)).toEqual([1, 2, 3]);
      benchSetIds = group.sets.map((set) => set.id);
      expect(group.sets[2].rpe).toBe(9);
    }, 60_000);

    it('logs the second planned exercise and one that was not planned', async () => {
      await logSet(userA, sessionId, {
        exerciseId: overheadPress,
        weight: 40,
        reps: 10,
      });
      await logSet(userA, sessionId, {
        exerciseId: overheadPress,
        weight: 40,
        reps: 8,
      });

      // Barbell Row is not on the Push day. Adding a lift mid-workout is
      // allowed on purpose.
      await logSet(userA, sessionId, {
        exerciseId: barbellRow,
        weight: 50,
        reps: 10,
        isWarmup: true,
      });
      const session = await logSet(userA, sessionId, {
        exerciseId: barbellRow,
        weight: 70,
        reps: 8,
      });

      // Grouped in the order the user first touched each lift.
      expect(session.exercises.map((group) => group.exercise.id)).toEqual([
        bench,
        overheadPress,
        barbellRow,
      ]);
      expect(session.exerciseCount).toBe(3);
      // The warm-up is logged but not counted.
      expect(groupFor(session, barbellRow).sets).toHaveLength(2);
      expect(session.workingSetCount).toBe(6);
    }, 60_000);

    it('404s on a set for an exercise the user cannot see', async () => {
      const foreign = await request(app.getHttpServer())
        .post('/exercises')
        .set(asUser(userB))
        .send({
          name: `B Only ${stamp}`,
          muscleGroup: 'CHEST',
          equipment: 'MACHINE',
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/sessions/${sessionId}/sets`)
        .set(asUser(userA))
        .send({ exerciseId: foreign.body.id, weight: 20, reps: 10 })
        .expect(404);

      await request(app.getHttpServer())
        .delete(`/exercises/${foreign.body.id}`)
        .set(asUser(userB))
        .expect(204);
    }, 60_000);

    it('corrects the first bench set', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/sessions/${sessionId}/sets/${benchSetIds[0]}`)
        .set(asUser(userA))
        .send({ weight: 65 })
        .expect(200);

      const group = groupFor(response.body as SessionDetail, bench);
      expect(group.sets[0]).toMatchObject({
        setNumber: 1,
        weight: 65,
        reps: 8,
      });
    }, 30_000);

    it('refuses to move a set to another exercise', async () => {
      await request(app.getHttpServer())
        .patch(`/sessions/${sessionId}/sets/${benchSetIds[0]}`)
        .set(asUser(userA))
        .send({ exerciseId: overheadPress })
        .expect(400);
    }, 30_000);

    it('deletes bench set 2 of 3 and renumbers the rest to 1, 2', async () => {
      await request(app.getHttpServer())
        .delete(`/sessions/${sessionId}/sets/${benchSetIds[1]}`)
        .set(asUser(userA))
        .expect(204);

      const response = await request(app.getHttpServer())
        .get(`/sessions/${sessionId}`)
        .set(asUser(userA))
        .expect(200);

      const group = groupFor(response.body as SessionDetail, bench);
      expect(group.sets.map((set) => set.setNumber)).toEqual([1, 2]);
      // The surviving rows are the first and the third, in that order - the
      // third kept its identity and only its number moved.
      expect(group.sets.map((set) => set.id)).toEqual([
        benchSetIds[0],
        benchSetIds[2],
      ]);
      expect(group.sets.map((set) => set.reps)).toEqual([8, 6]);
    }, 30_000);

    it('shows it as the active session, with the plan', async () => {
      const response = await request(app.getHttpServer())
        .get('/sessions/active')
        .set(asUser(userA))
        .expect(200);

      const session = response.body.session as SessionDetail;
      expect(session.id).toBe(sessionId);
      expect(session.endedAt).toBeNull();
      expect(session.plan?.map((entry) => entry.exercise.id)).toEqual([
        bench,
        overheadPress,
      ]);
    }, 30_000);

    it('takes notes', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/sessions/${sessionId}`)
        .set(asUser(userA))
        .send({ notes: 'Bench moved well.' })
        .expect(200);

      expect(response.body.notes).toBe('Bench moved well.');
    }, 30_000);

    it('finishes, and finishing again changes nothing', async () => {
      const first = await request(app.getHttpServer())
        .post(`/sessions/${sessionId}/finish`)
        .set(asUser(userA))
        .expect(200);

      const finished = first.body as SessionDetail;
      expect(finished.endedAt).not.toBeNull();
      expect(finished.durationSeconds).not.toBeNull();
      // Finished, so the plan is no longer part of the payload.
      expect(finished.plan).toBeUndefined();

      const second = await request(app.getHttpServer())
        .post(`/sessions/${sessionId}/finish`)
        .set(asUser(userA))
        .expect(200);

      expect(second.body.endedAt).toBe(finished.endedAt);
    }, 30_000);

    it('frees the "one active session" slot once finished', async () => {
      const response = await request(app.getHttpServer())
        .get('/sessions/active')
        .set(asUser(userA))
        .expect(200);

      expect(response.body).toEqual({ session: null });
    }, 30_000);

    it('appears in history with the right volume', async () => {
      const response = await request(app.getHttpServer())
        .get('/sessions')
        .set(asUser(userA))
        .expect(200);

      const summary = (
        response.body.items as { id: string; totalVolumeKg: number }[]
      ).find((item) => item.id === sessionId);

      expect(summary).toMatchObject({
        splitName: 'PPL',
        splitDayName: 'Push',
        exerciseCount: 3,
        workingSetCount: 5,
        // 65x8 + 60x6 (bench) + 40x10 + 40x8 (OHP) + 70x8 (row).
        // The 50x10 row warm-up contributes nothing.
        totalVolumeKg: 2160,
      });
      expect(response.body.nextCursor).toBeNull();
    }, 30_000);

    it('still allows edits after the session is finished', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/sessions/${sessionId}/sets/${benchSetIds[0]}`)
        .set(asUser(userA))
        .send({ reps: 7 })
        .expect(200);

      const session = response.body as SessionDetail;
      expect(groupFor(session, bench).sets[0].reps).toBe(7);
      // 65x7 instead of 65x8 is 65kg less.
      expect(session.totalVolumeKg).toBe(2095);

      // Put it back, so the snapshot test below can keep asserting on 2160.
      await request(app.getHttpServer())
        .patch(`/sessions/${sessionId}/sets/${benchSetIds[0]}`)
        .set(asUser(userA))
        .send({ reps: 8 })
        .expect(200);
    }, 30_000);

    it('409s on finishing a session with nothing logged, and discards it instead', async () => {
      const started = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userA))
        .send({})
        .expect(201);

      const emptyId = started.body.id as string;
      // Freestyle: no day, so no snapshots and no plan.
      expect(started.body.splitDayId).toBeNull();
      expect(started.body.splitName).toBeNull();
      expect(started.body.plan).toBeUndefined();

      await request(app.getHttpServer())
        .post(`/sessions/${emptyId}/finish`)
        .set(asUser(userA))
        .expect(409);

      await request(app.getHttpServer())
        .delete(`/sessions/${emptyId}`)
        .set(asUser(userA))
        .expect(204);

      await request(app.getHttpServer())
        .get(`/sessions/${emptyId}`)
        .set(asUser(userA))
        .expect(404);
    }, 60_000);

    it('rejects out-of-bounds set input', async () => {
      const started = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userA))
        .send({})
        .expect(201);
      const id = started.body.id as string;

      for (const body of [
        { exerciseId: bench, weight: -1, reps: 8 },
        { exerciseId: bench, weight: 1001, reps: 8 },
        { exerciseId: bench, weight: 60.125, reps: 8 },
        { exerciseId: bench, weight: 60, reps: 0 },
        { exerciseId: bench, weight: 60, reps: 101 },
        { exerciseId: bench, weight: 60, reps: 8.5 },
        { exerciseId: bench, weight: 60, reps: 8, rpe: 8.25 },
        { exerciseId: bench, weight: 60, reps: 8, rpe: 11 },
        // The server owns setNumber, so sending one is a 400.
        { exerciseId: bench, weight: 60, reps: 8, setNumber: 1 },
      ]) {
        await request(app.getHttpServer())
          .post(`/sessions/${id}/sets`)
          .set(asUser(userA))
          .send(body)
          .expect(400);
      }

      await request(app.getHttpServer())
        .patch(`/sessions/${id}`)
        .set(asUser(userA))
        .send({ notes: 'x'.repeat(501) })
        .expect(400);

      await request(app.getHttpServer())
        .delete(`/sessions/${id}`)
        .set(asUser(userA))
        .expect(204);
    }, 120_000);
  });

  // ----------------------------------------------------------- 2. snapshot

  // --------------------------------------- 1b. idempotent set logging (A)

  /**
   * Part A of Task 7. The scenario is the real one: the phone sends the set,
   * the response is lost on gym Wi-Fi, the app retries the *same* request.
   * Without a client-generated id that produces two sets; with one it must
   * produce exactly one, and the retry must still get the session back so the
   * UI can render.
   */
  describe('idempotent set logging', () => {
    let idemSessionId = '';
    const clientSetId = '0e1ba1de-0000-4000-8000-00000000f00d';
    const body = {
      id: clientSetId,
      exerciseId: '',
      weight: 80,
      reps: 5,
      rpe: 9,
      isWarmup: false,
    };

    it('starts a freestyle session for user D', async () => {
      const response = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userD))
        .send({})
        .expect(201);

      idemSessionId = response.body.id as string;
      body.exerciseId = bench;
    }, 30_000);

    it('creates the set with the id the client chose', async () => {
      const response = await request(app.getHttpServer())
        .post(`/sessions/${idemSessionId}/sets`)
        .set(asUser(userD))
        .send(body)
        .expect(201);

      const group = groupFor(response.body as SessionDetail, bench);
      expect(group.sets).toHaveLength(1);
      expect(group.sets[0].id).toBe(clientSetId);
    }, 30_000);

    it('answers the identical retry with 200 and still one set', async () => {
      const response = await request(app.getHttpServer())
        .post(`/sessions/${idemSessionId}/sets`)
        .set(asUser(userD))
        .send(body)
        // 200, not 201: nothing was created.
        .expect(200);

      const group = groupFor(response.body as SessionDetail, bench);
      expect(group.sets).toHaveLength(1);
      expect(group.sets[0].setNumber).toBe(1);
      expect((response.body as SessionDetail).workingSetCount).toBe(1);
    }, 30_000);

    it('409s when the same id comes back with different numbers', async () => {
      await request(app.getHttpServer())
        .post(`/sessions/${idemSessionId}/sets`)
        .set(asUser(userD))
        .send({ ...body, reps: 6 })
        .expect(409);
    }, 30_000);

    it("409s when the id is reused in another of D's sessions", async () => {
      await request(app.getHttpServer())
        .post(`/sessions/${idemSessionId}/finish`)
        .set(asUser(userD))
        .expect(200);

      const second = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userD))
        .send({})
        .expect(201);
      const secondId = second.body.id as string;

      await request(app.getHttpServer())
        .post(`/sessions/${secondId}/sets`)
        .set(asUser(userD))
        .send(body)
        .expect(409);

      await request(app.getHttpServer())
        .delete(`/sessions/${secondId}`)
        .set(asUser(userD))
        .expect(204);
    }, 60_000);

    it("409s for user A reusing D's id, without saying whose it is", async () => {
      const started = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userA))
        .send({})
        .expect(201);
      const aSessionId = started.body.id as string;

      const response = await request(app.getHttpServer())
        .post(`/sessions/${aSessionId}/sets`)
        .set(asUser(userA))
        .send(body)
        .expect(409);

      // The same generic message B got for a payload mismatch: nothing in it
      // distinguishes "yours, different" from "somebody else's".
      expect(response.body.message).toBe('Set id already used');

      await request(app.getHttpServer())
        .delete(`/sessions/${aSessionId}`)
        .set(asUser(userA))
        .expect(204);
    }, 60_000);

    it('rejects a non-UUID id with a 400', async () => {
      const started = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userD))
        .send({})
        .expect(201);
      const id = started.body.id as string;

      await request(app.getHttpServer())
        .post(`/sessions/${id}/sets`)
        .set(asUser(userD))
        .send({ ...body, id: 'not-a-uuid' })
        .expect(400);

      await request(app.getHttpServer())
        .delete(`/sessions/${id}`)
        .set(asUser(userD))
        .expect(204);
    }, 60_000);
  });

  describe('history outliving the plan', () => {
    it('keeps the day name after the split day is deleted', async () => {
      await request(app.getHttpServer())
        .delete(`/splits/${splitId}/days/${pushDayId}`)
        .set(asUser(userA))
        .expect(204);

      const response = await request(app.getHttpServer())
        .get(`/sessions/${sessionId}`)
        .set(asUser(userA))
        .expect(200);

      const session = response.body as SessionDetail;
      // The link is gone (onDelete: SetNull) but the snapshot is not.
      expect(session.splitDayId).toBeNull();
      expect(session.splitDayName).toBe('Push');
      expect(session.splitName).toBe('PPL');
      expect(session.totalVolumeKg).toBe(2160);
      expect(session.exercises).toHaveLength(3);
    }, 30_000);
  });

  // ------------------------------------------------------ 3. archive path

  describe('archiving an exercise that has history', () => {
    let customId = '';
    let archiveSessionId = '';

    it('sets up a custom exercise on a split day, with a logged set', async () => {
      const created = await request(app.getHttpServer())
        .post('/exercises')
        .set(asUser(userA))
        .send({
          name: `Cable Crossover ${stamp}`,
          muscleGroup: 'CHEST',
          equipment: 'CABLE',
        })
        .expect(201);
      customId = created.body.id as string;

      await request(app.getHttpServer())
        .post(`/splits/${splitId}/days/${pullDayId}/exercises`)
        .set(asUser(userA))
        .send({
          exerciseId: customId,
          targetSets: 3,
          targetRepsMin: 12,
          targetRepsMax: 15,
        })
        .expect(201);

      const started = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userA))
        .send({ splitDayId: pullDayId })
        .expect(201);
      archiveSessionId = started.body.id as string;

      await logSet(userA, archiveSessionId, {
        exerciseId: customId,
        weight: 15,
        reps: 15,
      });

      await request(app.getHttpServer())
        .post(`/sessions/${archiveSessionId}/finish`)
        .set(asUser(userA))
        .expect(200);
    }, 120_000);

    it('archives rather than deletes, and strips it from the split day', async () => {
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
        (list.body as { id: string }[]).some((item) => item.id === customId),
      ).toBe(false);

      // ...but still readable by id, because history has to render its name.
      const byId = await request(app.getHttpServer())
        .get(`/exercises/${customId}`)
        .set(asUser(userA))
        .expect(200);
      expect(byId.body.id).toBe(customId);

      // ...and off the plan.
      const split = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);
      const pull = (
        split.body.days as { id: string; exercises: unknown[] }[]
      ).find((day) => day.id === pullDayId);
      expect(pull?.exercises).toEqual([]);
    }, 60_000);

    it('leaves the session and its sets untouched', async () => {
      const response = await request(app.getHttpServer())
        .get(`/sessions/${archiveSessionId}`)
        .set(asUser(userA))
        .expect(200);

      const session = response.body as SessionDetail;
      const group = groupFor(session, customId);
      expect(group.exercise.name).toBe(`Cable Crossover ${stamp}`);
      expect(group.sets).toEqual([
        expect.objectContaining({ setNumber: 1, weight: 15, reps: 15 }),
      ]);
      expect(session.splitDayName).toBe('Pull');
    }, 30_000);

    it('refuses to log a new set on an archived exercise', async () => {
      const started = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userA))
        .send({})
        .expect(201);
      const id = started.body.id as string;

      await request(app.getHttpServer())
        .post(`/sessions/${id}/sets`)
        .set(asUser(userA))
        .send({ exerciseId: customId, weight: 15, reps: 12 })
        .expect(404);

      await request(app.getHttpServer())
        .delete(`/sessions/${id}`)
        .set(asUser(userA))
        .expect(204);
    }, 60_000);
  });

  // --------------------------------------------------------- 4. pagination

  describe('cursor pagination over history', () => {
    const total = 25;
    const createdIds: string[] = [];

    it('creates 25 finished sessions', async () => {
      for (let index = 0; index < total; index += 1) {
        const started = await request(app.getHttpServer())
          .post('/sessions')
          .set(asUser(userC))
          .send({})
          .expect(201);
        const id = started.body.id as string;
        createdIds.push(id);

        await logSet(userC, id, { exerciseId: bench, weight: 50, reps: 5 });
        await request(app.getHttpServer())
          .post(`/sessions/${id}/finish`)
          .set(asUser(userC))
          .expect(200);
      }

      expect(createdIds).toHaveLength(total);
    }, 600_000);

    it('pages 20 then 5, with no duplicates and no gaps', async () => {
      const first = await request(app.getHttpServer())
        .get('/sessions')
        .set(asUser(userC))
        .expect(200);

      expect(first.body.items).toHaveLength(20);
      expect(first.body.nextCursor).not.toBeNull();

      const second = await request(app.getHttpServer())
        .get('/sessions')
        .query({ cursor: first.body.nextCursor })
        .set(asUser(userC))
        .expect(200);

      expect(second.body.items).toHaveLength(5);
      expect(second.body.nextCursor).toBeNull();

      const rows = [
        ...(first.body.items as { id: string; startedAt: string }[]),
        ...(second.body.items as { id: string; startedAt: string }[]),
      ];
      const seen = rows.map((item) => item.id);

      // No duplicates, no gaps: the two pages together are exactly the 25
      // sessions that were created, each once.
      expect(seen).toHaveLength(total);
      expect(new Set(seen)).toEqual(new Set(createdIds));

      // Newest first, across the page boundary as well as inside each page.
      const times = rows.map((item) => Date.parse(item.startedAt));
      expect(times).toEqual([...times].sort((a, b) => b - a));
    }, 60_000);

    it('honours limit and rejects a malformed cursor', async () => {
      const page = await request(app.getHttpServer())
        .get('/sessions')
        .query({ limit: 5 })
        .set(asUser(userC))
        .expect(200);

      expect(page.body.items).toHaveLength(5);

      await request(app.getHttpServer())
        .get('/sessions')
        .query({ cursor: 'not-a-real-cursor' })
        .set(asUser(userC))
        .expect(400);

      await request(app.getHttpServer())
        .get('/sessions')
        .query({ limit: 51 })
        .set(asUser(userC))
        .expect(400);

      await request(app.getHttpServer())
        .get('/sessions')
        .query({ limit: 0 })
        .set(asUser(userC))
        .expect(400);
    }, 60_000);

    it("does not leak another user's sessions into the page", async () => {
      const page = await request(app.getHttpServer())
        .get('/sessions')
        .set(asUser(userB))
        .expect(200);

      expect(page.body.items).toEqual([]);
      expect(page.body.nextCursor).toBeNull();
    }, 30_000);
  });

  // ---------------------------------------------------------- 5. isolation

  describe("user B against user A's real ids", () => {
    it('404s on every session and set route', async () => {
      const setId = benchSetIds[0];
      const server = app.getHttpServer();

      await request(server)
        .get(`/sessions/${sessionId}`)
        .set(asUser(userB))
        .expect(404);
      await request(server)
        .patch(`/sessions/${sessionId}`)
        .set(asUser(userB))
        .send({ notes: 'mine now' })
        .expect(404);
      await request(server)
        .post(`/sessions/${sessionId}/finish`)
        .set(asUser(userB))
        .expect(404);
      await request(server)
        .post(`/sessions/${sessionId}/sets`)
        .set(asUser(userB))
        .send({ exerciseId: bench, weight: 60, reps: 8 })
        .expect(404);
      await request(server)
        .patch(`/sessions/${sessionId}/sets/${setId}`)
        .set(asUser(userB))
        .send({ reps: 1 })
        .expect(404);
      await request(server)
        .delete(`/sessions/${sessionId}/sets/${setId}`)
        .set(asUser(userB))
        .expect(404);
      await request(server)
        .delete(`/sessions/${sessionId}`)
        .set(asUser(userB))
        .expect(404);
    }, 120_000);

    it("A's set id under A's other session is a 404 too", async () => {
      const started = await request(app.getHttpServer())
        .post('/sessions')
        .set(asUser(userA))
        .send({})
        .expect(201);
      const otherId = started.body.id as string;

      // The chain check, not the ownership check: both rows are A's, but the
      // set is not in this session.
      await request(app.getHttpServer())
        .patch(`/sessions/${otherId}/sets/${benchSetIds[0]}`)
        .set(asUser(userA))
        .send({ reps: 1 })
        .expect(404);

      await request(app.getHttpServer())
        .delete(`/sessions/${otherId}`)
        .set(asUser(userA))
        .expect(204);
    }, 60_000);

    it("A's session survived all of that intact", async () => {
      const response = await request(app.getHttpServer())
        .get(`/sessions/${sessionId}`)
        .set(asUser(userA))
        .expect(200);

      expect((response.body as SessionDetail).totalVolumeKg).toBe(2160);
      expect(response.body.notes).toBe('Bench moved well.');
    }, 30_000);

    it('rejects a non-UUID id with a 400 before any query', async () => {
      await request(app.getHttpServer())
        .get('/sessions/not-a-uuid')
        .set(asUser(userA))
        .expect(400);
      await request(app.getHttpServer())
        .delete(`/sessions/${sessionId}/sets/not-a-uuid`)
        .set(asUser(userA))
        .expect(400);
    }, 30_000);
  });
});
