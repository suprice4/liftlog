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
| `npm run lint` | oxlint over `src/` and `test/` |
| `npm run format` | prettier over `src/` and `test/` |
| `npm run prisma:status` | Show whether the database matches `prisma/migrations` |
| `npm run prisma:migrate` | Create and apply a new migration (dev) |
| `npm run prisma:generate` | Regenerate the Prisma client |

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

## Layout

```
backend/
├── prisma/
│   ├── schema.prisma           models; generates into src/generated/prisma
│   └── migrations/             applied SQL migrations, committed
├── prisma.config.ts            Prisma 7 config (schema path, DIRECT_URL)
├── src/
│   ├── main.ts                 bootstrap: validation, CORS, Swagger, port
│   ├── app.module.ts           root module
│   ├── config/env.validation.ts
│   ├── prisma/                 PrismaModule + PrismaService (Nest wiring)
│   └── health/                 GET /health
└── test/                       e2e specs
```

## Conventions

- Every endpoint has DTOs with `class-validator` and Swagger decorators. No `any`.
- Every query is scoped to the authenticated user; a `userId` from a request
  body is never trusted.
- Controllers stay thin; services hold the logic and get unit tests with
  Prisma mocked.
- New env vars go into `.env.example` **and** `env.validation.ts`.
