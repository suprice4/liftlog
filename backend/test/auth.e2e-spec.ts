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
 * The real thing: real HTTP, real argon2, real Supabase. Run it with
 * `npm run test:e2e`, which needs a working .env (including JWT_SECRET).
 *
 * The account is created under a unique address and deleted in afterAll,
 * so repeated runs do not pile up rows in the database.
 */
describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let users: UsersService;

  const email = `e2e+${Date.now()}@liftlog.test`;
  const password = 'correct horse battery staple';
  let createdUserId: string | undefined;
  let accessToken: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    // The ValidationPipe, exception filter and timeout interceptor are
    // registered in AppModule, so a TestingModule-built app already has
    // them. configureApp adds the Express-level setup (helmet, the body
    // limit, CORS, Swagger) that main.ts would otherwise apply alone.
    const expressApp =
      moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(expressApp, expressApp.get(ConfigService));
    app = expressApp;
    await app.init();

    users = app.get(UsersService);
  }, 30_000);

  afterAll(async () => {
    if (createdUserId) {
      await users.deleteById(createdUserId);
    }
    await app.close();
  });

  it('registers a new account and returns a token', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/register')
      // Deliberately messy: uppercase, padded, and a padded name.
      .send({
        email: `  ${email.toUpperCase()}  `,
        password,
        name: '  Prince  ',
      })
      .expect(201);

    createdUserId = response.body.user.id as string;

    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.user).toEqual({
      id: expect.any(String),
      email, // normalized back to lowercase and trimmed
      name: 'Prince', // trimmed
      createdAt: expect.any(String),
    });
    // The hash must not appear anywhere in the response.
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
  }, 30_000);

  it('rejects a second registration with the same email (409)', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password: 'some other password' })
      .expect(409);
  }, 30_000);

  it('logs in with the normalized email and returns a token', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);

    accessToken = response.body.accessToken as string;

    expect(accessToken).toEqual(expect.any(String));
    expect(response.body.user.email).toBe(email);
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
  }, 30_000);

  it('returns the current user for a valid token', async () => {
    const response = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(response.body).toEqual({
      id: createdUserId,
      email,
      name: 'Prince',
      createdAt: expect.any(String),
    });
  }, 30_000);

  it('rejects /auth/me without a token (401)', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
  }, 30_000);

  it('rejects /auth/me with a malformed token (401)', async () => {
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer not.a.jwt')
      .expect(401);
  }, 30_000);

  it('leaves /health public despite the global guard', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
  }, 30_000);
});
