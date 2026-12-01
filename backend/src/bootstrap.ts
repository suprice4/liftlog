import type { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';

export const SWAGGER_PATH = 'api/docs';

/** 100kb is ~100x the largest DTO we send; a set log is a few hundred bytes. */
export const JSON_BODY_LIMIT = '100kb';

/**
 * Everything that has to be applied to the Express instance rather than
 * declared in a module: helmet, body limits, CORS and Swagger.
 *
 * It lives here instead of inside bootstrap() so the e2e tests can build an
 * app that is configured exactly like production. The previous setup
 * re-declared the ValidationPipe in every spec and still could not test
 * headers or body limits, because those were only ever wired in main.ts.
 */
export function configureApp(
  app: NestExpressApplication,
  config: ConfigService,
): void {
  const isProduction = config.get<string>('NODE_ENV') === 'production';

  /*
   * How many proxy hops to trust when working out req.ip.
   *
   * This is not a cosmetic setting: the per-IP throttler keys on req.ip, so
   * too low a number makes every client in the world share one bucket, and
   * too high a number lets a client forge X-Forwarded-For to hand itself a
   * fresh one.
   *
   * Render does not document its hop count, so the value was measured
   * against the live deployment. What the app actually receives:
   *
   *   x-forwarded-for: <client>, <cloudflare edge>, <render internal 10.x>
   *   socket.remoteAddress: ::1        (Render proxies over loopback)
   *   cf-connecting-ip: <client>
   *
   * `proxy-addr` builds its candidate list as [socket, ...XFF reversed] and
   * returns the first entry it does not trust, so the list here is
   *
   *   [0] ::1              loopback inside the container
   *   [1] 10.30.x.x        Render's load balancer
   *   [2] 172.71.x.x       Cloudflare
   *   [3] <client>         the real caller
   *
   * which makes 3 the correct value - the loopback socket counts as a hop,
   * so the intuitive "two proxies, therefore 2" is off by one and lands on
   * Cloudflare's address. The original 1 landed on Render's LB, which is
   * why every caller was sharing a rate-limit bucket.
   *
   * 3 is also spoof-resistant: Cloudflare *appends* to any client-supplied
   * X-Forwarded-For rather than replacing it, so a forged entry ends up
   * further left than index 3 and is never selected.
   *
   * It is read from the environment because it describes the platform, not
   * the code: if Render ever adds or removes a hop, this is a dashboard
   * change and a restart rather than a release. Verify after any such change
   * with the procedure in docs/DEPLOY.md.
   *
   * Not enabled outside production: locally there is no proxy, and trusting
   * the header would let any client spoof its own IP and reset its limit.
   */
  if (isProduction) {
    app.set('trust proxy', config.get<number>('TRUST_PROXY_HOPS', 3));
  }

  applySecurityHeaders(app);

  // Replaces Nest's default body parser with a size-limited one. Anything
  // larger is rejected by Express with a 413 before it reaches a handler,
  // so a huge payload costs us parsing time instead of memory.
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.useBodyParser('urlencoded', { limit: JSON_BODY_LIMIT, extended: true });

  applyCors(app, config, isProduction);

  // Swagger stays on in production on purpose: this is a portfolio project
  // and the live docs are the demo. The flag is there so it can be turned
  // off without a code change if that ever stops being true.
  if (config.get<boolean>('SWAGGER_ENABLED', true)) {
    setupSwagger(app);
  }
}

/**
 * CORS is a *browser* mechanism: the browser asks permission before letting
 * page JavaScript read a cross-origin response. The React Native app is not
 * a browser - it has no origin and sends no preflight - so this allowlist
 * does nothing to the mobile client. It exists for Swagger UI and any
 * future web dashboard, and to stop a random website from driving this API
 * with a logged-in user's credentials.
 */
function applyCors(
  app: NestExpressApplication,
  config: ConfigService,
  isProduction: boolean,
): void {
  const configured = (config.get<string>('CORS_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (configured.length > 0) {
    app.enableCors({ origin: configured, credentials: false });
    return;
  }

  // Unset: permissive locally (Swagger on another port, a web prototype),
  // closed in production. Failing closed means forgetting the variable on
  // Render cannot silently open the API to every website.
  app.enableCors({ origin: isProduction ? false : true, credentials: false });
}

/**
 * Helmet sets the defensive response headers: HSTS, nosniff,
 * X-Frame-Options: SAMEORIGIN (helmet's default; the live response was
 * checked rather than assumed), a restrictive Content-Security-Policy, and it
 * removes X-Powered-By.
 *
 * Swagger UI needs a looser CSP than the rest of the API, because it
 * bootstraps itself with an inline <script> and inline styles that the
 * default `script-src 'self'` forbids - with strict headers the docs page
 * loads blank. Rather than weaken the policy everywhere, the relaxed one is
 * scoped to the docs path, which serves no user data. Every other route
 * keeps helmet's defaults. (A JSON API needs no CSP of its own in practice;
 * it is defence in depth for the one HTML page we do serve.)
 */
function applySecurityHeaders(app: NestExpressApplication): void {
  const strict = helmet();
  const docs = helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
      },
    },
  });

  app.use((req: Request, res: Response, next: NextFunction) =>
    (req.path.startsWith(`/${SWAGGER_PATH}`) ? docs : strict)(req, res, next),
  );
}

function setupSwagger(app: NestExpressApplication): void {
  const swaggerConfig = new DocumentBuilder()
    .setTitle('LiftLog API')
    .setDescription(
      'Gym tracker API: splits, workout sessions, set logs and "last time" lookups.',
    )
    .setVersion('0.1.0')
    // Declares the Authorization: Bearer <token> scheme, so Swagger UI gets
    // an Authorize button. Endpoints opt in with @ApiBearerAuth('bearer').
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'bearer',
    )
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    swaggerOptions: { persistAuthorization: true },
  });
}
