import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { MAX_FAILED_ATTEMPTS } from './../src/auth/lockout/login-attempt-store';
import { UsersService } from './../src/users/users.service';

/**
 * Proves the Task 4 protections from the outside, over real HTTP.
 *
 * The per-IP throttler is replaced with a pass-through guard for this file.
 * Without that, the per-account lockout test below could not be trusted:
 * /auth/login allows 5 requests per minute per IP, so the sixth request
 * would get a 429 from the throttler whether or not the lockout worked.
 * The per-IP limit has its own file (throttle.e2e-spec.ts) where it is the
 * thing being measured.
 */
describe('Security hardening (e2e)', () => {
  let app: INestApplication<App>;
  let users: UsersService;

  const email = `sec+${Date.now()}@liftlog.test`;
  const password = 'correct horse battery staple';
  let createdUserId: string | undefined;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    const expressApp =
      moduleFixture.createNestApplication<NestExpressApplication>();
    // The same function main.ts calls, so helmet, the body limit and CORS
    // are configured exactly as they are in production.
    configureApp(expressApp, expressApp.get(ConfigService));
    app = expressApp;
    await app.init();

    users = app.get(UsersService);

    const registered = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password })
      .expect(201);
    createdUserId = registered.body.user.id as string;
  }, 60_000);

  afterAll(async () => {
    if (createdUserId) {
      await users.deleteById(createdUserId);
    }
    await app.close();
  });

  describe('security headers', () => {
    it('sets helmet defaults on an API route', async () => {
      const response = await request(app.getHttpServer())
        .get('/health')
        .expect(200);

      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(response.headers['strict-transport-security']).toContain(
        'max-age=',
      );
      expect(response.headers['content-security-policy']).toContain(
        "default-src 'self'",
      );
      // helmet removes Express's advertisement of what we are running.
      expect(response.headers['x-powered-by']).toBeUndefined();
    });

    it('does not allow inline scripts outside the docs page', async () => {
      const response = await request(app.getHttpServer())
        .get('/health')
        .expect(200);

      // helmet's default style-src does allow 'unsafe-inline'; script-src
      // is the one that matters, and it stays locked to 'self' everywhere
      // except the docs page.
      expect(response.headers['content-security-policy']).toContain(
        "script-src 'self';",
      );
    });

    it('relaxes the CSP only for Swagger UI, which needs inline scripts to boot', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/docs')
        .expect(200);

      const csp = response.headers['content-security-policy'] as string;
      expect(csp).toContain("script-src 'self' 'unsafe-inline'");
      expect(response.text).toContain('swagger');
    });

    it('serves the OpenAPI document', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/docs-json')
        .expect(200);

      expect(response.body.info.title).toBe('LiftLog API');
    });
  });

  describe('body size limit', () => {
    it('rejects a body over 100kb with 413 instead of parsing it', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .set('Content-Type', 'application/json')
        // ~200kb of JSON: double the limit, so there is no ambiguity.
        .send(JSON.stringify({ email, password, name: 'x'.repeat(200_000) }))
        .expect(413);
    }, 30_000);

    it('still accepts a normal body', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
    }, 30_000);
  });

  describe('request id', () => {
    it('echoes a sane incoming X-Request-Id', async () => {
      const incoming = 'trace-abc-123456';

      const response = await request(app.getHttpServer())
        .get('/health')
        .set('X-Request-Id', incoming)
        .expect(200);

      expect(response.headers['x-request-id']).toBe(incoming);
    });

    it('generates one when the header is missing', async () => {
      const response = await request(app.getHttpServer())
        .get('/health')
        .expect(200);

      expect(response.headers['x-request-id']).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
    });

    it('does not echo a junk id back at the caller', async () => {
      const response = await request(app.getHttpServer())
        .get('/health')
        .set('X-Request-Id', 'short')
        .expect(200);

      expect(response.headers['x-request-id']).not.toBe('short');
    });

    it('puts the same id in the header and in an error body', async () => {
      const incoming = 'trace-def-654321';

      const response = await request(app.getHttpServer())
        .get('/auth/me')
        .set('X-Request-Id', incoming)
        .expect(401);

      expect(response.headers['x-request-id']).toBe(incoming);
      expect(response.body.requestId).toBe(incoming);
    });
  });

  describe('error shape', () => {
    it('uses the standard six fields for a 401 from the guard', async () => {
      const response = await request(app.getHttpServer())
        .get('/auth/me')
        .expect(401);

      expect(response.body).toEqual({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Missing bearer token',
        path: '/auth/me',
        timestamp: expect.any(String),
        requestId: expect.any(String),
      });
    });

    it('uses the same shape for a 404 on an unknown route', async () => {
      const response = await request(app.getHttpServer())
        .get('/does-not-exist')
        .expect(404);

      expect(response.body).toMatchObject({
        statusCode: 404,
        error: 'Not Found',
        path: '/does-not-exist',
      });
      expect(response.body.requestId).toEqual(expect.any(String));
    });

    it('returns field messages for a validation failure', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'not-an-email', password: 'short' })
        .expect(400);

      expect(response.body.statusCode).toBe(400);
      expect(response.body.error).toBe('Bad Request');
      expect(Array.isArray(response.body.message)).toBe(true);
    }, 30_000);

    it('rejects an unknown property rather than ignoring it', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password, userId: 'someone-elses-id' })
        .expect(400);

      expect(JSON.stringify(response.body.message)).toContain('userId');
    }, 30_000);
  });

  describe('per-account login lockout', () => {
    // A fresh address, so this test cannot be affected by, or affect, the
    // account the other tests log in with.
    const victim = `lockout+${Date.now()}@liftlog.test`;

    it(`returns 429 with Retry-After after ${MAX_FAILED_ATTEMPTS} failures, and keeps doing so for a correct password`, async () => {
      for (let attempt = 1; attempt <= MAX_FAILED_ATTEMPTS; attempt += 1) {
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: victim, password: 'wrong password' })
          .expect(401);
      }

      const locked = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: victim, password: 'wrong password' })
        .expect(429);

      expect(locked.body).toMatchObject({
        statusCode: 429,
        error: 'Too Many Requests',
      });
      expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
      expect(Number(locked.headers['retry-after'])).toBeLessThanOrEqual(
        15 * 60,
      );

      // The lockout is deliberately applied to an address with no account,
      // so a 429 cannot be used to find out which emails are registered.
      const stillLocked = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: victim, password: 'correct horse battery staple' })
        .expect(429);

      expect(stillLocked.headers['retry-after']).toBeDefined();
    }, 120_000);

    it('leaves a different account alone', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
    }, 30_000);
  });
});
