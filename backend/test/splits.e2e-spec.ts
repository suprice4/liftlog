import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { UsersService } from './../src/users/users.service';

/**
 * Two real users against the real database. Two things are being proved:
 *
 * 1. The happy path a user actually walks: build a PPL in one call, reorder
 *    the days, add/edit/remove/reorder exercises on a day, delete a day - and
 *    `GET` reflects every change, in order, every time.
 * 2. Isolation. User B gets a 404 on every split route for user A's split,
 *    including the nested ones called with A's *real* day and entry ids - the
 *    case a naive "update by id" implementation gets wrong. And A's own day
 *    id under A's *other* split is a 404 too, which is the chain check rather
 *    than the ownership check.
 *
 * ThrottlerGuard is stubbed out: this suite makes more than 100 requests from
 * one IP, and the per-IP limit is tested in throttle.e2e-spec.ts. Leaving it
 * on would make this suite fail for a reason that has nothing to do with
 * splits.
 */
describe('Splits (e2e)', () => {
  let app: INestApplication<App>;
  let users: UsersService;

  const password = 'correct horse battery staple';
  const stamp = Date.now();

  const userA = { email: `sp-a+${stamp}@liftlog.test`, id: '', token: '' };
  const userB = { email: `sp-b+${stamp}@liftlog.test`, id: '', token: '' };

  // Default-library exercise ids, read once and reused.
  let bench = '';
  let overheadPress = '';
  let row = '';
  let squat = '';
  let lateralRaise = '';

  let splitId = '';
  let otherSplitId = '';
  const dayIds: Record<string, string> = {};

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
    overheadPress = byName('Overhead Press');
    row = byName('Barbell Row');
    squat = byName('Back Squat');
    lateralRaise = byName('Lateral Raise');
  }, 60_000);

  afterAll(async () => {
    // User -> Split is onDelete: Cascade, so the splits, days and entries go
    // with the accounts. The seeded default exercises have userId = null and
    // are untouched.
    for (const user of [userA, userB]) {
      if (user.id) {
        await users.deleteById(user.id);
      }
    }
    await app.close();
  });

  describe('building a PPL in one call', () => {
    it('requires a token', async () => {
      await request(app.getHttpServer()).get('/splits').expect(401);
    });

    it('creates the whole tree and numbers the order itself', async () => {
      const response = await request(app.getHttpServer())
        .post('/splits')
        .set(asUser(userA))
        .send({
          name: '  PPL  ',
          days: [
            {
              name: 'Push',
              exercises: [
                {
                  exerciseId: bench,
                  targetSets: 4,
                  targetRepsMin: 6,
                  targetRepsMax: 8,
                },
                {
                  exerciseId: overheadPress,
                  targetSets: 3,
                  targetRepsMin: 8,
                  targetRepsMax: 12,
                },
              ],
            },
            {
              name: 'Pull',
              exercises: [
                {
                  exerciseId: row,
                  targetSets: 4,
                  targetRepsMin: 8,
                  targetRepsMax: 10,
                },
              ],
            },
            {
              name: 'Legs',
              exercises: [
                {
                  exerciseId: squat,
                  targetSets: 5,
                  targetRepsMin: 5,
                  targetRepsMax: 5,
                },
              ],
            },
          ],
        })
        .expect(201);

      splitId = response.body.id as string;

      expect(response.body.name).toBe('PPL');
      expect(
        response.body.days.map((day: { name: string }) => day.name),
      ).toEqual(['Push', 'Pull', 'Legs']);
      expect(
        response.body.days.map((day: { orderIndex: number }) => day.orderIndex),
      ).toEqual([0, 1, 2]);

      const push = response.body.days[0];
      expect(push.exercises).toHaveLength(2);
      expect(push.exercises[0].exercise.name).toBe('Barbell Bench Press');
      expect(push.exercises[0].exercise.isCustom).toBe(false);
      expect(push.exercises[0].orderIndex).toBe(0);
      expect(push.exercises[1].orderIndex).toBe(1);
      expect(push.exercises[0]).toMatchObject({
        targetSets: 4,
        targetRepsMin: 6,
        targetRepsMax: 8,
      });

      // No owner ids anywhere in the tree.
      expect(JSON.stringify(response.body)).not.toContain(userA.id);

      for (const day of response.body.days as { id: string; name: string }[]) {
        dayIds[day.name] = day.id;
      }
    }, 30_000);

    it('rolls the whole tree back when one exercise is not usable', async () => {
      const before = await request(app.getHttpServer())
        .get('/splits')
        .set(asUser(userA))
        .expect(200);

      await request(app.getHttpServer())
        .post('/splits')
        .set(asUser(userA))
        .send({
          name: 'Doomed',
          days: [
            { name: 'Fine', exercises: [] },
            {
              name: 'Broken',
              exercises: [
                {
                  exerciseId: '99999999-9999-4999-8999-999999999999',
                  targetSets: 3,
                  targetRepsMin: 8,
                  targetRepsMax: 12,
                },
              ],
            },
          ],
        })
        .expect(404);

      const after = await request(app.getHttpServer())
        .get('/splits')
        .set(asUser(userA))
        .expect(200);

      expect(after.body).toHaveLength(before.body.length);
      expect(
        (after.body as { name: string }[]).map((split) => split.name),
      ).not.toContain('Doomed');
    }, 30_000);

    it('rejects an inverted rep range with a 400 naming the nested path', async () => {
      const response = await request(app.getHttpServer())
        .post('/splits')
        .set(asUser(userA))
        .send({
          name: 'Backwards',
          days: [
            {
              name: 'Push',
              exercises: [
                {
                  exerciseId: bench,
                  targetSets: 3,
                  targetRepsMin: 12,
                  targetRepsMax: 8,
                },
              ],
            },
          ],
        })
        .expect(400);

      expect(JSON.stringify(response.body.message)).toContain('targetRepsMax');
    }, 30_000);

    it('rejects the same exercise twice in one day with a 409', async () => {
      await request(app.getHttpServer())
        .post('/splits')
        .set(asUser(userA))
        .send({
          name: 'Doubled',
          days: [
            {
              name: 'Push',
              exercises: [
                {
                  exerciseId: bench,
                  targetSets: 3,
                  targetRepsMin: 8,
                  targetRepsMax: 12,
                },
                {
                  exerciseId: bench,
                  targetSets: 3,
                  targetRepsMin: 8,
                  targetRepsMax: 12,
                },
              ],
            },
          ],
        })
        .expect(409);
    }, 30_000);

    it('rejects a client-supplied orderIndex outright', async () => {
      // forbidNonWhitelisted: the server owns ordering, so there is no
      // property to send.
      await request(app.getHttpServer())
        .post('/splits')
        .set(asUser(userA))
        .send({ name: 'Sneaky', days: [{ name: 'Push', orderIndex: 7 }] })
        .expect(400);
    }, 30_000);

    it('lists the split with a day count, newest first', async () => {
      const response = await request(app.getHttpServer())
        .get('/splits')
        .set(asUser(userA))
        .expect(200);

      expect(response.body[0]).toMatchObject({
        id: splitId,
        name: 'PPL',
        dayCount: 3,
      });
      expect(response.body[0]).not.toHaveProperty('days');
    }, 30_000);
  });

  describe('editing the plan', () => {
    it('reorders the days to Legs / Push / Pull and renumbers 0..n-1', async () => {
      const response = await request(app.getHttpServer())
        .put(`/splits/${splitId}/days/order`)
        .set(asUser(userA))
        .send({ dayIds: [dayIds.Legs, dayIds.Push, dayIds.Pull] })
        .expect(200);

      expect(response.body.map((day: { name: string }) => day.name)).toEqual([
        'Legs',
        'Push',
        'Pull',
      ]);
      expect(
        response.body.map((day: { orderIndex: number }) => day.orderIndex),
      ).toEqual([0, 1, 2]);

      // And the read path agrees - the ids did not change, only the order.
      const tree = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      expect(tree.body.days.map((day: { id: string }) => day.id)).toEqual([
        dayIds.Legs,
        dayIds.Push,
        dayIds.Pull,
      ]);
    }, 30_000);

    it.each([
      ['a missing id', () => [dayIds.Legs, dayIds.Push]],
      ['a duplicate id', () => [dayIds.Legs, dayIds.Legs, dayIds.Push]],
      [
        'an extra id',
        () => [dayIds.Legs, dayIds.Push, dayIds.Pull, dayIds.Pull],
      ],
    ])(
      'rejects a day order with %s',
      async (_label, build) => {
        await request(app.getHttpServer())
          .put(`/splits/${splitId}/days/order`)
          .set(asUser(userA))
          .send({ dayIds: build() })
          .expect(400);
      },
      30_000,
    );

    it('leaves the order untouched after a rejected reorder', async () => {
      const tree = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      expect(tree.body.days.map((day: { name: string }) => day.name)).toEqual([
        'Legs',
        'Push',
        'Pull',
      ]);
    }, 30_000);

    it('appends Lateral Raise to Push', async () => {
      const response = await request(app.getHttpServer())
        .post(`/splits/${splitId}/days/${dayIds.Push}/exercises`)
        .set(asUser(userA))
        .send({
          exerciseId: lateralRaise,
          targetSets: 3,
          targetRepsMin: 12,
          targetRepsMax: 15,
        })
        .expect(201);

      expect(response.body.orderIndex).toBe(2);
      expect(response.body.exercise.name).toBe('Lateral Raise');
    }, 30_000);

    it('rejects adding it a second time with a 409', async () => {
      await request(app.getHttpServer())
        .post(`/splits/${splitId}/days/${dayIds.Push}/exercises`)
        .set(asUser(userA))
        .send({
          exerciseId: lateralRaise,
          targetSets: 3,
          targetRepsMin: 12,
          targetRepsMax: 15,
        })
        .expect(409);
    }, 30_000);

    it('edits the targets on one entry, and 400s on a merge that inverts the range', async () => {
      const tree = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      const push = tree.body.days.find(
        (day: { id: string }) => day.id === dayIds.Push,
      );
      const entryId = push.exercises[0].id as string;

      const patched = await request(app.getHttpServer())
        .patch(`/splits/${splitId}/days/${dayIds.Push}/exercises/${entryId}`)
        .set(asUser(userA))
        .send({ targetSets: 5 })
        .expect(200);

      expect(patched.body).toMatchObject({
        id: entryId,
        targetSets: 5,
        targetRepsMin: 6,
        targetRepsMax: 8,
      });

      // Stored range is 6-8. 20 is a legal value on its own; only the merge
      // with the stored maximum makes it wrong.
      await request(app.getHttpServer())
        .patch(`/splits/${splitId}/days/${dayIds.Push}/exercises/${entryId}`)
        .set(asUser(userA))
        .send({ targetRepsMin: 20 })
        .expect(400);

      // Swapping the exercise is not on offer.
      await request(app.getHttpServer())
        .patch(`/splits/${splitId}/days/${dayIds.Push}/exercises/${entryId}`)
        .set(asUser(userA))
        .send({ exerciseId: squat })
        .expect(400);
    }, 30_000);

    it("reverses Push's exercises and GET reflects it", async () => {
      const tree = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      const push = tree.body.days.find(
        (day: { id: string }) => day.id === dayIds.Push,
      );
      const ids = (push.exercises as { id: string }[]).map((e) => e.id);
      const reversed = [...ids].reverse();

      const response = await request(app.getHttpServer())
        .put(`/splits/${splitId}/days/${dayIds.Push}/exercises/order`)
        .set(asUser(userA))
        .send({ entryIds: reversed })
        .expect(200);

      expect(response.body.map((e: { id: string }) => e.id)).toEqual(reversed);
      expect(
        response.body.map((e: { orderIndex: number }) => e.orderIndex),
      ).toEqual([0, 1, 2]);

      const after = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      const pushAfter = after.body.days.find(
        (day: { id: string }) => day.id === dayIds.Push,
      );
      expect(pushAfter.exercises.map((e: { id: string }) => e.id)).toEqual(
        reversed,
      );
    }, 30_000);

    it('removes an exercise from a day', async () => {
      const tree = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      const push = tree.body.days.find(
        (day: { id: string }) => day.id === dayIds.Push,
      );
      const entryId = push.exercises[0].id as string;

      await request(app.getHttpServer())
        .delete(`/splits/${splitId}/days/${dayIds.Push}/exercises/${entryId}`)
        .set(asUser(userA))
        .expect(204);

      const after = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      const pushAfter = after.body.days.find(
        (day: { id: string }) => day.id === dayIds.Push,
      );
      expect(pushAfter.exercises).toHaveLength(2);
      expect(
        pushAfter.exercises.map((e: { id: string }) => e.id),
      ).not.toContain(entryId);
    }, 30_000);

    it('adds and renames a day, appending it at the end', async () => {
      const added = await request(app.getHttpServer())
        .post(`/splits/${splitId}/days`)
        .set(asUser(userA))
        .send({ name: 'Arms' })
        .expect(201);

      expect(added.body.orderIndex).toBe(3);
      expect(added.body.exercises).toEqual([]);

      const renamed = await request(app.getHttpServer())
        .patch(`/splits/${splitId}/days/${added.body.id}`)
        .set(asUser(userA))
        .send({ name: 'Arms & Abs' })
        .expect(200);

      expect(renamed.body.name).toBe('Arms & Abs');

      await request(app.getHttpServer())
        .delete(`/splits/${splitId}/days/${added.body.id}`)
        .set(asUser(userA))
        .expect(204);
    }, 30_000);

    it('deletes the Pull day and leaves the rest in order', async () => {
      await request(app.getHttpServer())
        .delete(`/splits/${splitId}/days/${dayIds.Pull}`)
        .set(asUser(userA))
        .expect(204);

      const after = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      expect(after.body.days.map((day: { name: string }) => day.name)).toEqual([
        'Legs',
        'Push',
      ]);
    }, 30_000);

    it('renames the split', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/splits/${splitId}`)
        .set(asUser(userA))
        .send({ name: 'PPL (upper focus)' })
        .expect(200);

      expect(response.body).toMatchObject({
        name: 'PPL (upper focus)',
        dayCount: 2,
      });
    }, 30_000);

    it('400s on a non-UUID id before any query runs', async () => {
      await request(app.getHttpServer())
        .get('/splits/not-a-uuid')
        .set(asUser(userA))
        .expect(400);
    }, 30_000);
  });

  describe('a day id under the wrong split', () => {
    it('404s, even though both the split and the day belong to this user', async () => {
      const other = await request(app.getHttpServer())
        .post('/splits')
        .set(asUser(userA))
        .send({ name: 'Upper/Lower' })
        .expect(201);

      otherSplitId = other.body.id as string;

      // Real day of the PPL split, real split of the same user - but the day
      // is not in that split, so the chain does not match.
      await request(app.getHttpServer())
        .patch(`/splits/${otherSplitId}/days/${dayIds.Push}`)
        .set(asUser(userA))
        .send({ name: 'Nope' })
        .expect(404);

      await request(app.getHttpServer())
        .delete(`/splits/${otherSplitId}/days/${dayIds.Push}`)
        .set(asUser(userA))
        .expect(404);

      await request(app.getHttpServer())
        .post(`/splits/${otherSplitId}/days/${dayIds.Push}/exercises`)
        .set(asUser(userA))
        .send({
          exerciseId: squat,
          targetSets: 3,
          targetRepsMin: 8,
          targetRepsMax: 12,
        })
        .expect(404);

      // ...and the day is still intact in the split it does belong to.
      const tree = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      expect(tree.body.days.map((day: { id: string }) => day.id)).toContain(
        dayIds.Push,
      );
    }, 30_000);
  });

  describe("user B against user A's split", () => {
    let entryId = '';

    beforeAll(async () => {
      const tree = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      const push = tree.body.days.find(
        (day: { id: string }) => day.id === dayIds.Push,
      );
      entryId = push.exercises[0].id as string;
    }, 30_000);

    it("does not see A's splits in its own list", async () => {
      const response = await request(app.getHttpServer())
        .get('/splits')
        .set(asUser(userB))
        .expect(200);

      expect(response.body).toEqual([]);
    }, 30_000);

    it('gets a 404 - never a 403 - on every route, using A’s real ids', async () => {
      const server = app.getHttpServer();
      const headers = asUser(userB);

      const calls = [
        request(server).get(`/splits/${splitId}`).set(headers),
        request(server)
          .patch(`/splits/${splitId}`)
          .set(headers)
          .send({ name: 'Mine now' }),
        request(server).delete(`/splits/${splitId}`).set(headers),
        request(server)
          .post(`/splits/${splitId}/days`)
          .set(headers)
          .send({ name: 'Intruder' }),
        request(server)
          .patch(`/splits/${splitId}/days/${dayIds.Push}`)
          .set(headers)
          .send({ name: 'Intruder' }),
        request(server)
          .delete(`/splits/${splitId}/days/${dayIds.Push}`)
          .set(headers),
        request(server)
          .put(`/splits/${splitId}/days/order`)
          .set(headers)
          .send({ dayIds: [dayIds.Push, dayIds.Legs] }),
        request(server)
          .post(`/splits/${splitId}/days/${dayIds.Push}/exercises`)
          .set(headers)
          .send({
            exerciseId: squat,
            targetSets: 3,
            targetRepsMin: 8,
            targetRepsMax: 12,
          }),
        request(server)
          .patch(`/splits/${splitId}/days/${dayIds.Push}/exercises/${entryId}`)
          .set(headers)
          .send({ targetSets: 1 }),
        request(server)
          .delete(`/splits/${splitId}/days/${dayIds.Push}/exercises/${entryId}`)
          .set(headers),
        request(server)
          .put(`/splits/${splitId}/days/${dayIds.Push}/exercises/order`)
          .set(headers)
          .send({ entryIds: [entryId] }),
      ];

      for (const call of calls) {
        const response = await call;
        expect(response.status).toBe(404);
        // A 403 would confirm the row exists; the body must not leak either.
        expect(JSON.stringify(response.body)).not.toContain(userA.id);
      }
    }, 60_000);

    it("leaves A's split exactly as it was", async () => {
      const tree = await request(app.getHttpServer())
        .get(`/splits/${splitId}`)
        .set(asUser(userA))
        .expect(200);

      expect(tree.body.name).toBe('PPL (upper focus)');
      expect(tree.body.days.map((day: { name: string }) => day.name)).toEqual([
        'Legs',
        'Push',
      ]);
    }, 30_000);
  });

  describe('deleting a split', () => {
    it('removes it and its days, and is a 404 afterwards', async () => {
      await request(app.getHttpServer())
        .delete(`/splits/${otherSplitId}`)
        .set(asUser(userA))
        .expect(204);

      await request(app.getHttpServer())
        .get(`/splits/${otherSplitId}`)
        .set(asUser(userA))
        .expect(404);

      await request(app.getHttpServer())
        .delete(`/splits/${otherSplitId}`)
        .set(asUser(userA))
        .expect(404);
    }, 30_000);
  });
});
