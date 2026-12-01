# LiftLog API

NestJS backend for LiftLog. Prisma 7 talks to Supabase Postgres, and Swagger
documents every endpoint at `/api/docs`.

## Setup

```bash
npm install          # also runs `prisma generate` via postinstall
cp .env.example .env # fill in your Supabase connection strings
npm run start:dev
```

- API: http://localhost:3000
- Swagger UI: http://localhost:3000/api/docs
- Health check: http://localhost:3000/health → `{"status":"ok","db":"up"}`

## Trying the auth flow in Swagger

1. Open http://localhost:3000/api/docs.
2. `POST /auth/register` → **Try it out** → set an email and a password of
   8-72 characters → **Execute**. Copy `accessToken` from the response.
3. Click **Authorize** (top right), paste the token, **Authorize**, **Close**.
4. `GET /auth/me` → **Try it out** → **Execute**. It returns your user.

`POST /auth/login` returns a fresh token the same way. Tokens last 7 days.

## Trying exercises in Swagger

With a token authorized (above):

1. `GET /exercises` → 35 default-library exercises, `isCustom: false`.
2. `GET /exercises?muscleGroup=CHEST` → the chest lifts only.
3. `POST /exercises` with `{"name": "Pec Deck", "muscleGroup": "CHEST", "equipment": "MACHINE"}` → 201, `isCustom: true`.
4. `POST /exercises` with `{"name": "barbell bench press", ...}` → 409: names are unique per user, case-insensitively, across the library and your own.
5. `DELETE /exercises/{id}` on your Pec Deck → 204.

Default-library exercises (`userId = null`) are read-only: `PATCH` and
`DELETE` return 403. Another user'"'"'s exercise returns 404, not 403, so the
response cannot be used to discover that an id exists.

The generated Prisma client is written to `src/generated/prisma` and is
gitignored: `postinstall` and `build` regenerate it, so Render gets a client
without it being committed.

## Scripts

| Script | What it does |
|---|---|
| `npm run start:dev` | Watch mode on port 3000 |
| `npm start` | Run once, no watcher |
| `npm run build` | `prisma generate` then `nest build` into `dist/` |
| `npm run start:prod` | Run the built output (`node dist/main`) |
| `npm test` | Jest unit tests (`*.spec.ts`); no database needed |
| `npm run test:cov` | Unit tests with a coverage report |
| `npm run test:e2e` | End-to-end tests; **needs a working `.env`** |
| `npm run lint` | oxlint over `src/`, `test/`, `scripts/` and `prisma/` |
| `npm run format` | prettier over `src/` and `test/` |
| `npm run prisma:status` | Show whether the database matches `prisma/migrations` |
| `npm run prisma:migrate` | Create and apply a new migration (dev) |
| `npm run prisma:generate` | Regenerate the Prisma client |
| `npm run db:seed` | Seed the default exercise library; idempotent, safe to re-run |
| `npm run db:prod:deploy` | **Production.** Applies migrations and seeds against `.env.production`. Interactive: prints the target (never the password), refuses if it points at the same Supabase project as `.env`, and makes you type the project ref |
| `npm run smoke -- <baseUrl>` | Drive a whole user journey against a deployed URL (12 steps, PASS/FAIL each, non-zero exit on failure). Creates a disposable account and deletes it again, so it is safe against production |

Jest runs through `node --experimental-vm-modules` because NestJS 12 ships
ESM only.

## Environment variables

Copy `.env.example` to `.env`. `.env` is gitignored; never commit it.
Every variable is checked at boot by `src/config/env.validation.ts`, so a
missing or malformed one fails the process instead of surfacing later.

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | no (`development`) | `development` \| `production` \| `test` |
| `PORT` | no (`3000`) | HTTP port |
| `DATABASE_URL` | **yes** | Runtime connection: Supabase transaction pooler, port 6543 |
| `DIRECT_URL` | no | Migrations only: Supabase session pooler, port 5432. The Prisma CLI needs it; the running app does not, so Render can omit it |
| `JWT_SECRET` | **yes** | Access-token signing key, 32 chars minimum. Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `JWT_EXPIRES_IN` | no (`7d`) | Access-token lifetime |
| `CORS_ORIGINS` | no | Comma-separated browser origins allowed to call the API. Unset = allow any origin in development, none in production. No effect on the Expo app: React Native sends no CORS preflight |
| `SWAGGER_ENABLED` | no (`true`) | Serve Swagger UI at `/api/docs`. On in production too, deliberately; `false` turns it off |
| `DB_POOL_MAX` | no (`5`) | Max Postgres connections this instance holds. Supabase's pooler caps connections per project, so keep it small |

`.env` holds the **development** Supabase project. `.env.production` holds the
production one and is read only by `npm run db:prod:deploy` - never by the
running app, which gets its variables from Render. Both are gitignored
(`.gitignore` ignores `.env.*` and un-ignores `.env.example`).

On Render, `DATABASE_URL` is pasted into the dashboard (`sync: false` in
`render.yaml`) and `JWT_SECRET` is generated by Render and never displayed.
See [../docs/DEPLOY.md](../docs/DEPLOY.md).

## Layout

```
backend/
├── prisma/
│   ├── schema.prisma           models and enums; generates into src/generated/prisma
│   ├── seed.ts                 default exercise library (35 rows), idempotent
│   └── migrations/             applied SQL migrations, committed
├── prisma.config.ts            Prisma 7 config (schema path, DIRECT_URL)
├── src/
│   ├── main.ts                 bootstrap: logger, shutdown, crash handlers
│   ├── bootstrap.ts            configureApp(): helmet, body limit, CORS, Swagger
│   ├── app.module.ts           root module; global pipe, filter, interceptor, guards
│   ├── config/env.validation.ts
│   ├── common/
│   │   ├── decorators/         @Public()
│   │   ├── dto/                ErrorResponseDto (the one error shape)
│   │   ├── filters/            AllExceptionsFilter (+ Prisma error mapping)
│   │   ├── interceptors/       TimeoutInterceptor (10s -> 503)
│   │   ├── logging/            pino config, redaction, request ids
│   │   └── throttle.config.ts  rate-limit buckets
│   ├── prisma/                 PrismaModule + PrismaService (Nest wiring)
│   ├── users/                  UsersService, the only place user rows are read
│   ├── auth/                   register / login / me, JWT guard, @CurrentUser(),
│   │                           per-account login lockout
│   ├── exercises/              default library + custom exercises, archive-on-delete
│   └── health/                 GET /health
└── test/                       e2e specs
```

## Conventions

- Every endpoint has DTOs with `class-validator` and Swagger decorators. No `any`.
- Every route is protected by a global `JwtAuthGuard`. Open routes opt out
  with `@Public()`; today that is `/health`, `/auth/register` and
  `/auth/login`.
- Every query is scoped to the authenticated user, taken from
  `@CurrentUser()`; a `userId` from a request body is never trusted.
- `passwordHash` never leaves the API: reads go through `userSafeSelect`.
- Controllers stay thin; services hold the logic and get unit tests with
  Prisma mocked.
- New env vars go into `.env.example` **and** `env.validation.ts`.
- Errors are never caught per-service for Prisma constraint violations:
  `AllExceptionsFilter` maps P2002 → 409, P2025 → 404, P2003 → 409 centrally.
- Every error response has the same shape, including a `requestId` that also
  comes back as the `X-Request-Id` header and appears in the matching log line.

See [../docs/SECURITY.md](../docs/SECURITY.md) for every protection and its
test, and [../docs/LEARNING.md](../docs/LEARNING.md) for the concepts behind
each task.

## Logs

Pretty single lines in development, JSON in production, silent under test.
A request produces one line with method, route, status and duration; bodies
are never logged, and `authorization`, cookies and any
`password`/`passwordHash`/`token`/`accessToken` field are redacted.

```
[12:08:33.492] DEBUG: GET /health 200 89ms {"req":{"id":"58097ee7-...","method":"GET","url":"/health"},"requestId":"58097ee7-...","res":{"statusCode":200}}
```
