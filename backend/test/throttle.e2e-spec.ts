import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';

/**
 * The per-IP throttler, with the real guard in place.
 *
 * It is a separate file from security.e2e-spec.ts because the two cannot
 * share an app: that file disables this guard so its lockout test is not
 * answered by a per-IP 429, and here the per-IP 429 is the whole point.
 * Jest runs each e2e file in its own process, so the in-memory throttler
 * counters do not leak between them either.
 *
 * /auth/register is used rather than /auth/login because register has no
 * per-account lockout, so a 429 here can only have come from the per-IP
 * limit. The bodies are deliberately invalid: the throttler counts requests
 * in the guard, before the handler runs, so these cost nothing but still
 * fill the bucket.
 */
describe('Rate limiting (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const expressApp =
      moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(expressApp, expressApp.get(ConfigService));
    app = expressApp;
    await app.init();
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  it('allows 5 requests a minute to /auth/register and 429s the 6th', async () => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'not-an-email', password: 'short' })
        .expect(400);
    }

    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: 'not-an-email', password: 'short' })
      .expect(429);

    expect(response.body).toMatchObject({
      statusCode: 429,
      error: 'Too Many Requests',
      path: '/auth/register',
    });
    expect(response.body.requestId).toEqual(expect.any(String));
  }, 60_000);

  it('does not throttle /health, which the platform polls constantly', async () => {
    // Comfortably past both the 5/min auth limit and the 100/min default.
    for (let attempt = 1; attempt <= 120; attempt += 1) {
      await request(app.getHttpServer()).get('/health').expect(200);
    }
  }, 120_000);
});
