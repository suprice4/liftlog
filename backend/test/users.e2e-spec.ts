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
 * DELETE /users/me against the real database.
 *
 * Account deletion is the one endpoint whose bug cannot be undone, so the
 * assertions are about what is *still there* as much as what is gone:
 *
 * 1. A wrong password changes nothing - the account, and its data, survive
 *    and the token still works.
 * 2. A correct password erases the user and everything under them, and the
 *    token immediately stops working on /auth/me.
 * 3. **The cascade order actually holds.** User A's session logs sets against
 *    a *custom* exercise of theirs. `SetLog.exercise` is onDelete: Restrict,
 *    so a naive `DELETE FROM users` can be refused by that constraint
 *    depending on the order Postgres cascades siblings. This is the test that
 *    would fail if the sessions-first transaction were removed.
 * 4. A second user with an identical-looking dataset is untouched.
 *
 * ThrottlerGuard is stubbed for the same reason as in the other suites: the
 * endpoint carries the 5/min AUTH_THROTTLE, three deletions plus the
 * fixture-building traffic would trip it, and the limit itself is covered by
 * throttle.e2e-spec.ts.
 */
describe('Account deletion (e2e)', () => {
  // Jest's default is 5s per hook. beforeAll builds three complete datasets,
  // which means three argon2 hashes (deliberately slow - that is the point of
  // the algorithm) plus about two dozen round trips to Supabase. Scoped to
  // this file rather than raised in jest-e2e.json, so the other suites keep
  // the tight default and a genuine hang still fails fast.
  jest.setTimeout(60_000);

  let app: INestApplication<App>;
  let users: UsersService;
  let prisma: PrismaService;

  const password = 'correct horse battery staple';
  const stamp = Date.now();

  interface TestUser {
    email: string;
    id: string;
    token: string;
    exerciseId: string;
    splitId: string;
    sessionId: string;
    deleted: boolean;
  }

  const blank = (email: string): TestUser => ({
    email,
    id: '',
    token: '',
    exerciseId: '',
    splitId: '',
    sessionId: '',
    deleted: false,
  });

  // A: deleted successfully. B: the bystander, must survive A's deletion.
  // C: tries with the wrong password and must survive that.
  const userA = blank(`ud-a+${stamp}@liftlog.test`);
  const userB = blank(`ud-b+${stamp}@liftlog.test`);
  const userC = blank(`ud-c+${stamp}@liftlog.test`);

  function asUser(user: TestUser) {
    return { Authorization: `Bearer ${user.token}` };
  }

  /**
   * Gives a user one of everything the delete has to cope with: a custom
   * exercise, a split that schedules it, and a finished session with sets
   * logged against it.
   */
  async function buildDataset(user: TestUser, label: string): Promise<void> {
    const registered = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: user.email, password })
      .expect(201);

    user.id = registered.body.user.id as string;
    user.token = registered.body.accessToken as string;

    const exercise = await request(app.getHttpServer())
      .post('/exercises')
      .set(asUser(user))
      .send({
        name: `${label} Machine Press`,
        muscleGroup: 'CHEST',
        equipment: 'MACHINE',
      })
      .expect(201);
    user.exerciseId = exercise.body.id as string;

    const split = await request(app.getHttpServer())
      .post('/splits')
      .set(asUser(user))
      .send({
        name: `${label} PPL`,
        days: [
          {
            name: 'Push',
            exercises: [
              {
                exerciseId: user.exerciseId,
                targetSets: 3,
                targetRepsMin: 8,
                targetRepsMax: 12,
              },
            ],
          },
        ],
      })
      .expect(201);
    user.splitId = split.body.id as string;
    const pushDayId = split.body.days[0].id as string;

    const session = await request(app.getHttpServer())
      .post('/sessions')
      .set(asUser(user))
      .send({ splitDayId: pushDayId })
      .expect(201);
    user.sessionId = session.body.id as string;

    // Two sets on the *custom* exercise. These are the SetLog rows whose
    // Restrict on Exercise is what makes the delete order matter.
    for (const reps of [10, 8]) {
      await request(app.getHttpServer())
        .post(`/sessions/${user.sessionId}/sets`)
        .set(asUser(user))
        .send({ exerciseId: user.exerciseId, weight: 60, reps })
        .expect(201);
    }

    await request(app.getHttpServer())
      .post(`/sessions/${user.sessionId}/finish`)
      .set(asUser(user))
      .expect(200);
  }

  /** Counts the rows that should be gone once a user is deleted. */
  async function countRows(userId: string) {
    const [splits, exercises, sessions, sets] = await Promise.all([
      prisma.split.count({ where: { userId } }),
      prisma.exercise.count({ where: { userId } }),
      prisma.workoutSession.count({ where: { userId } }),
      prisma.setLog.count({ where: { session: { userId } } }),
    ]);
    return { splits, exercises, sessions, sets };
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

    await buildDataset(userA, 'A');
    await buildDataset(userB, 'B');
    await buildDataset(userC, 'C');
  });

  afterAll(async () => {
    // Only the users the tests did not delete. Sessions first, for exactly
    // the reason deleteAccount does it in that order.
    for (const user of [userA, userB, userC]) {
      if (user.id && !user.deleted) {
        await prisma.workoutSession.deleteMany({ where: { userId: user.id } });
        await users.deleteById(user.id);
      }
    }
    await app.close();
  });

  // ------------------------------------------------------------ the guards

  describe('authentication and validation', () => {
    it('requires a token', async () => {
      await request(app.getHttpServer())
        .delete('/users/me')
        .send({ password })
        .expect(401);
    });

    it('requires a password in the body', async () => {
      await request(app.getHttpServer())
        .delete('/users/me')
        .set(asUser(userC))
        .send({})
        .expect(400);
    });

    it('rejects an empty password without reaching the hasher', async () => {
      await request(app.getHttpServer())
        .delete('/users/me')
        .set(asUser(userC))
        .send({ password: '' })
        .expect(400);
    });

    it('rejects an unknown property instead of ignoring it', async () => {
      // forbidNonWhitelisted: a smuggled userId must not be silently dropped.
      await request(app.getHttpServer())
        .delete('/users/me')
        .set(asUser(userC))
        .send({ password, userId: userA.id })
        .expect(400);
    });
  });

  // ------------------------------------------------------ wrong password

  describe('a wrong password', () => {
    it('is a 401', async () => {
      const response = await request(app.getHttpServer())
        .delete('/users/me')
        .set(asUser(userC))
        .send({ password: 'not my password' })
        .expect(401);

      expect(response.body.message).toBeDefined();
      // The standard error shape, same as everywhere else.
      expect(response.body).toMatchObject({
        statusCode: 401,
        path: '/users/me',
      });
    });

    it('leaves the account and every row of its data in place', async () => {
      await request(app.getHttpServer())
        .get('/auth/me')
        .set(asUser(userC))
        .expect(200);

      expect(await countRows(userC.id)).toEqual({
        splits: 1,
        exercises: 1,
        sessions: 1,
        sets: 2,
      });
    });

    it('still lets the user log in', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: userC.email, password })
        .expect(200);
    });
  });

  // --------------------------------------------------- the real deletion

  describe('the correct password', () => {
    it('returns 204 with no body', async () => {
      const response = await request(app.getHttpServer())
        .delete('/users/me')
        .set(asUser(userA))
        .send({ password })
        .expect(204);

      userA.deleted = true;
      expect(response.body).toEqual({});
      expect(response.text).toBe('');
    });

    it('stops the token working on /auth/me', async () => {
      // Not because the token expired - it is still perfectly valid and
      // correctly signed. AuthService.getCurrentUser re-reads the user on
      // every request, so a token for a deleted account resolves to nothing.
      await request(app.getHttpServer())
        .get('/auth/me')
        .set(asUser(userA))
        .expect(401);
    });

    /**
     * Documents a real limitation rather than asserting a wish.
     *
     * JwtAuthGuard is stateless by design: it verifies the signature and the
     * exp claim and nothing else, so a correctly-signed token for a deleted
     * account still passes it. /auth/me returns 401 only because
     * AuthService.getCurrentUser re-reads the user; the data routes do not.
     *
     * Nothing leaks, because every query is scoped to the token's user id and
     * that user now owns no rows - reads come back empty. That is the
     * property worth pinning down here: an orphaned token is useless, even
     * though it is not yet rejected. See docs/SECURITY.md for the two ways to
     * close it properly and why neither is in this task.
     */
    it('leaves an orphaned token able to authenticate, but with nothing to read', async () => {
      const sessions = await request(app.getHttpServer())
        .get('/sessions')
        .set(asUser(userA))
        .expect(200);
      expect(sessions.body.items).toEqual([]);

      const splits = await request(app.getHttpServer())
        .get('/splits')
        .set(asUser(userA))
        .expect(200);
      expect(splits.body).toEqual([]);

      // And it cannot create anything either: the userId in the token no
      // longer satisfies the foreign key, which AllExceptionsFilter maps
      // P2003 -> 409. Not a 401, but not a write that succeeds either.
      await request(app.getHttpServer())
        .post('/splits')
        .set(asUser(userA))
        .send({ name: 'Ghost split' })
        .expect(409);
    });

    it('makes logging in again impossible', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: userA.email, password })
        .expect(401);
    });

    it('leaves no splits, exercises, sessions or sets behind', async () => {
      // The assertion that proves the sessions-first ordering: with a plain
      // user.delete() this suite fails here (or, more likely, the 204 above
      // would have been a 409 from the Restrict on SetLog.exercise).
      expect(await countRows(userA.id)).toEqual({
        splits: 0,
        exercises: 0,
        sessions: 0,
        sets: 0,
      });
    });

    it('frees the email for a fresh registration', async () => {
      const again = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: userA.email, password })
        .expect(201);

      // A genuinely new account: new id, and none of the old data.
      const newId = again.body.user.id as string;
      expect(newId).not.toBe(userA.id);
      expect(await countRows(newId)).toEqual({
        splits: 0,
        exercises: 0,
        sessions: 0,
        sets: 0,
      });

      await users.deleteById(newId);
    });
  });

  // ---------------------------------------------------- the other tenant

  describe('isolation', () => {
    it('leaves the other user every row of their data', async () => {
      expect(await countRows(userB.id)).toEqual({
        splits: 1,
        exercises: 1,
        sessions: 1,
        sets: 2,
      });
    });

    it('leaves the other user able to read their own history', async () => {
      const history = await request(app.getHttpServer())
        .get('/sessions')
        .set(asUser(userB))
        .expect(200);

      expect(history.body.items).toHaveLength(1);
      expect(history.body.items[0].id).toBe(userB.sessionId);

      const detail = await request(app.getHttpServer())
        .get(`/sessions/${userB.sessionId}`)
        .set(asUser(userB))
        .expect(200);
      expect(detail.body.exercises[0].sets).toHaveLength(2);
    });

    it('leaves the default exercise library intact', async () => {
      // The library is userId: null, so it must be untouched by any cascade.
      const library = await request(app.getHttpServer())
        .get('/exercises')
        .set(asUser(userB))
        .expect(200);

      const defaults = (library.body as { isCustom: boolean }[]).filter(
        (exercise) => !exercise.isCustom,
      );
      expect(defaults).toHaveLength(35);
    });
  });
});
