import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { UsersService } from './../src/users/users.service';

/**
 * Two real users against the real database, to prove the isolation that the
 * unit tests can only assert on query arguments: user B must not be able to
 * see, read, edit or delete user A's exercise, and must get a 404 rather than
 * a 403 for each - a 403 would confirm the id exists.
 *
 * Both accounts are deleted in afterAll. User -> Exercise is onDelete:
 * Cascade, so their custom exercises go with them; the seeded defaults have
 * userId = null and are left alone.
 */
describe('Exercises (e2e)', () => {
  let app: INestApplication<App>;
  let users: UsersService;

  const password = 'correct horse battery staple';
  const stamp = Date.now();

  const userA = { email: `ex-a+${stamp}@liftlog.test`, id: '', token: '' };
  const userB = { email: `ex-b+${stamp}@liftlog.test`, id: '', token: '' };

  let customExerciseId: string;

  async function registerUser(user: typeof userA) {
    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: user.email, password })
      .expect(201);

    user.id = response.body.user.id as string;
    user.token = response.body.accessToken as string;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const expressApp =
      moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(expressApp, expressApp.get(ConfigService));
    app = expressApp;
    await app.init();

    users = app.get(UsersService);

    await registerUser(userA);
    await registerUser(userB);
  }, 60_000);

  afterAll(async () => {
    for (const user of [userA, userB]) {
      if (user.id) {
        await users.deleteById(user.id);
      }
    }
    await app.close();
  });

  function asUser(user: typeof userA) {
    return { Authorization: `Bearer ${user.token}` };
  }

  describe('the default library', () => {
    it('requires a token', async () => {
      await request(app.getHttpServer()).get('/exercises').expect(401);
    });

    it('returns the 35 seeded defaults to both users, none of them custom', async () => {
      for (const user of [userA, userB]) {
        const response = await request(app.getHttpServer())
          .get('/exercises')
          .set(asUser(user))
          .expect(200);

        const defaults = response.body.filter(
          (item: { isCustom: boolean }) => !item.isCustom,
        );
        expect(defaults).toHaveLength(35);
        // No exercise anywhere in the payload exposes an owner id.
        expect(JSON.stringify(response.body)).not.toContain(user.id);
        expect(defaults[0]).not.toHaveProperty('userId');
      }
    }, 30_000);

    it('sorts by name and filters by muscle group', async () => {
      const response = await request(app.getHttpServer())
        .get('/exercises?muscleGroup=CHEST')
        .set(asUser(userA))
        .expect(200);

      const names = response.body.map((item: { name: string }) => item.name);
      expect(names).toEqual([...names].sort());
      expect(names).toContain('Barbell Bench Press');
      expect(names).not.toContain('Deadlift');
    }, 30_000);

    it('filters by a case-insensitive name search', async () => {
      const response = await request(app.getHttpServer())
        .get('/exercises?search=BENCH')
        .set(asUser(userA))
        .expect(200);

      expect(response.body.length).toBeGreaterThan(0);
      for (const item of response.body) {
        expect(item.name.toLowerCase()).toContain('bench');
      }
    }, 30_000);

    it('rejects an unknown enum value with a 400 in the standard shape', async () => {
      const response = await request(app.getHttpServer())
        .get('/exercises?muscleGroup=TRAPS')
        .set(asUser(userA))
        .expect(400);

      expect(response.body).toMatchObject({
        statusCode: 400,
        error: 'Bad Request',
        path: '/exercises?muscleGroup=TRAPS',
      });
      expect(response.body.requestId).toEqual(expect.any(String));
    }, 30_000);

    it('will not let a user edit or delete a default', async () => {
      const bench = (
        await request(app.getHttpServer())
          .get('/exercises?search=Barbell Bench Press')
          .set(asUser(userA))
          .expect(200)
      ).body[0];

      await request(app.getHttpServer())
        .patch(`/exercises/${bench.id}`)
        .set(asUser(userA))
        .send({ name: 'My Bench' })
        .expect(403)
        .expect((response) => {
          expect(response.body.message).toBe('Default exercises are read-only');
        });

      await request(app.getHttpServer())
        .delete(`/exercises/${bench.id}`)
        .set(asUser(userA))
        .expect(403);
    }, 30_000);
  });

  describe('creating a custom exercise', () => {
    it('creates it for the calling user', async () => {
      const response = await request(app.getHttpServer())
        .post('/exercises')
        .set(asUser(userA))
        // Padded on purpose: the name should come back trimmed.
        .send({
          name: '  Pec Deck  ',
          muscleGroup: 'CHEST',
          equipment: 'MACHINE',
        })
        .expect(201);

      customExerciseId = response.body.id as string;

      expect(response.body).toEqual({
        id: expect.any(String),
        name: 'Pec Deck',
        muscleGroup: 'CHEST',
        equipment: 'MACHINE',
        isCustom: true,
        archivedAt: null,
        createdAt: expect.any(String),
      });
    }, 30_000);

    it('409s on a case-insensitive clash with a default', async () => {
      const response = await request(app.getHttpServer())
        .post('/exercises')
        .set(asUser(userA))
        .send({
          name: 'barbell bench press',
          muscleGroup: 'CHEST',
          equipment: 'BARBELL',
        })
        .expect(409);

      expect(response.body.message).toContain('default exercise library');
    }, 30_000);

    it("409s on a case-insensitive clash with the user's own", async () => {
      await request(app.getHttpServer())
        .post('/exercises')
        .set(asUser(userA))
        .send({ name: 'PEC DECK', muscleGroup: 'CHEST', equipment: 'MACHINE' })
        .expect(409);
    }, 30_000);

    it('lets the other user create the same name, because the rule is per user', async () => {
      const response = await request(app.getHttpServer())
        .post('/exercises')
        .set(asUser(userB))
        .send({ name: 'Pec Deck', muscleGroup: 'CHEST', equipment: 'MACHINE' })
        .expect(201);

      expect(response.body.id).not.toBe(customExerciseId);
    }, 30_000);

    it('rejects a name that is too short, and an unknown property', async () => {
      await request(app.getHttpServer())
        .post('/exercises')
        .set(asUser(userA))
        .send({ name: 'x', muscleGroup: 'CHEST', equipment: 'MACHINE' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/exercises')
        .set(asUser(userA))
        .send({
          name: 'Smuggled',
          muscleGroup: 'CHEST',
          equipment: 'MACHINE',
          userId: userB.id,
        })
        .expect(400);
    }, 30_000);
  });

  describe('isolation between users', () => {
    it("does not show user A's exercise in user B's list", async () => {
      const response = await request(app.getHttpServer())
        .get('/exercises')
        .set(asUser(userB))
        .expect(200);

      const ids = response.body.map((item: { id: string }) => item.id);
      expect(ids).not.toContain(customExerciseId);
    }, 30_000);

    it("shows it in user A's own list", async () => {
      const response = await request(app.getHttpServer())
        .get('/exercises')
        .set(asUser(userA))
        .expect(200);

      const ids = response.body.map((item: { id: string }) => item.id);
      expect(ids).toContain(customExerciseId);
    }, 30_000);

    it('404s - not 403 - for user B on GET, PATCH and DELETE', async () => {
      await request(app.getHttpServer())
        .get(`/exercises/${customExerciseId}`)
        .set(asUser(userB))
        .expect(404);

      await request(app.getHttpServer())
        .patch(`/exercises/${customExerciseId}`)
        .set(asUser(userB))
        .send({ name: 'Hijacked' })
        .expect(404);

      await request(app.getHttpServer())
        .delete(`/exercises/${customExerciseId}`)
        .set(asUser(userB))
        .expect(404);
    }, 30_000);

    it('still has the exercise intact for user A afterwards', async () => {
      const response = await request(app.getHttpServer())
        .get(`/exercises/${customExerciseId}`)
        .set(asUser(userA))
        .expect(200);

      expect(response.body.name).toBe('Pec Deck');
    }, 30_000);

    it('400s on a malformed id before any lookup happens', async () => {
      await request(app.getHttpServer())
        .get('/exercises/not-a-uuid')
        .set(asUser(userA))
        .expect(400);
    }, 30_000);

    it('404s on a well-formed id that does not exist', async () => {
      await request(app.getHttpServer())
        .get('/exercises/00000000-0000-4000-8000-000000000000')
        .set(asUser(userA))
        .expect(404);
    }, 30_000);
  });

  describe('updating and deleting own exercises', () => {
    it('updates one field at a time', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/exercises/${customExerciseId}`)
        .set(asUser(userA))
        .send({ equipment: 'CABLE' })
        .expect(200);

      expect(response.body).toMatchObject({
        name: 'Pec Deck',
        equipment: 'CABLE',
        isCustom: true,
      });
    }, 30_000);

    it('renames it', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/exercises/${customExerciseId}`)
        .set(asUser(userA))
        .send({ name: 'Pec Deck Machine' })
        .expect(200);

      expect(response.body.name).toBe('Pec Deck Machine');
    }, 30_000);

    it("409s when renaming onto a default's name", async () => {
      await request(app.getHttpServer())
        .patch(`/exercises/${customExerciseId}`)
        .set(asUser(userA))
        .send({ name: 'Deadlift' })
        .expect(409);
    }, 30_000);

    it('hard deletes it (no history yet) and returns 204', async () => {
      await request(app.getHttpServer())
        .delete(`/exercises/${customExerciseId}`)
        .set(asUser(userA))
        .expect(204);

      await request(app.getHttpServer())
        .get(`/exercises/${customExerciseId}`)
        .set(asUser(userA))
        .expect(404);
    }, 30_000);

    it('frees the name again once deleted', async () => {
      const response = await request(app.getHttpServer())
        .post('/exercises')
        .set(asUser(userA))
        .send({
          name: 'Pec Deck Machine',
          muscleGroup: 'CHEST',
          equipment: 'MACHINE',
        })
        .expect(201);

      await request(app.getHttpServer())
        .delete(`/exercises/${response.body.id}`)
        .set(asUser(userA))
        .expect(204);
    }, 30_000);
  });
});
