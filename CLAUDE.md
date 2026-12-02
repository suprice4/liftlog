# LiftLog: Project Bible

> Claude Code reads this file automatically at the start of every session. Keep it up to date: when a task finishes, update **Current status**.

## Who I am
- Student developer, intermediate level. I know Next.js, React, React Native (basics), Vite, Spring Boot, MySQL, Postgres/Supabase, and I've deployed on Render.
- This is a **portfolio project**. I have to be able to explain every file in an interview. **Teach while you build.** When you introduce a NestJS or Prisma concept, explain it in 1–3 sentences, comparing it to Spring Boot where that helps.
- I lift, so I'm the target user. I have opinions about the UX; ask me when a product decision comes up.

## The product
A mobile gym tracker. You define a workout split (e.g. PPL), start a session from a split day, log sets (weight × reps), and see **what you did last time** for each exercise inline.

## Phases
1. **MVP (current):** auth, exercises, splits, sessions, a "last time" endpoint, the mobile app
2. Progress charts: volume, estimated 1RM, PRs per lift
3. Nutrition logging: manual entry plus an Open Food Facts barcode lookup (don't clone MyFitnessPal)
4. AI meal-photo estimator: Gemini, called **from the backend only**. Results are editable and show a confidence range
- Stretch: offline-first with SQLite sync, refresh tokens, AWS deploy

## Tech stack (decided, don't change without asking)
| Layer | Choice |
|---|---|
| Mobile | React Native + Expo (TypeScript) |
| Backend | NestJS 12 (TypeScript) |
| ORM | Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`, config in `prisma.config.ts`) |
| DB | Supabase Postgres. `DATABASE_URL` = transaction pooler :6543 (runtime), `DIRECT_URL` = session pooler :5432 (Prisma CLI / migrations) |
| Auth | JWT access token (refresh token is a stretch goal) |
| Docs | Swagger via `@nestjs/swagger` at `/api/docs` |
| Tests | Jest |
| Lint/format | oxlint + prettier |
| Deploy | Render (AWS later) |

No Docker. We use Supabase.

## Mobile target and dev setup
- **Primary platform: iOS.** My only phone is an **iPhone X on iOS 16.7.16**, its final iOS version. That clears the iOS 16.4 minimum of newer Expo SDKs, but nothing above iOS 16 will ever run on it. Android is secondary: I'll borrow an Android phone for a test pass before calling the MVP done.
- **I develop on Windows, with no Mac.** No local iOS Simulator, no Xcode, no `npx expo run:ios`.
- **Day-to-day dev:** Expo Go from the App Store on the iPhone X. The App Store's Expo Go stops at SDK 54, so **pin the mobile app to Expo SDK 54** unless I say otherwise. Don't upgrade the SDK without asking.
- **Stick to Expo Go-compatible libraries** (expo-router, expo-secure-store, expo-camera, expo-sqlite, etc.). If something needs custom native code, flag it. That means a development build, which I'd sideload as an IPA (the phone is jailbroken).
- Keep the UI iPhone X–friendly: notch/safe areas, 375×812 pt screen.

## Repo layout (target)
```
FitnessTracker/          ← git root (monorepo)
├── CLAUDE.md
├── README.md
├── backend/             ← NestJS API
└── mobile/              ← Expo app (later)
```

## Data model (Phase 1)
**Plan:** User, Split, SplitDay(orderIndex), Exercise(userId nullable: null = default library), SplitDayExercise(orderIndex, targetSets, targetReps)
**History:** WorkoutSession(splitDayId nullable, startedAt, endedAt, notes), SetLog(setNumber, weight, reps, rpe?)

**Key principle:** plan and history are separate. Editing or deleting a split must never change past sessions. That's why `WorkoutSession.splitDayId` is `SetNull` and `SetLog.exercise` is `Restrict`.

## Phase 1 roadmap
1. Backend foundation
2. Auth: register, login, JWT guard, `@CurrentUser()` decorator
3. Exercises: CRUD (user-owned plus default library) and a seed of ~30 common lifts
4. Security & reliability hardening: rate limits, lockout, helmet, error filter, logging, CI, docs
5. Splits: create a split, add/reorder days, add/reorder exercises on a day ← **current**
6. Sessions: start from a split day, log/edit/delete sets, finish
7. "Last time" endpoint plus idempotent set logging
8. Deploy the backend to Render and test everything in Swagger
9. Expo app (iOS-first, Expo Go on iPhone X), in four tasks:
   - **9a. Foundation + auth:** scaffold on SDK 54, generated API types, TanStack Query, cold-start screen, login/register/settings, placeholder home
   - **9b. Splits:** split list, split detail, create/edit a split, reorder days and exercises
   - **9c. Active workout:** start from a split day, log sets, "what you did last time" inline, finish
   - **9d. History + polish:** session history, session detail, empty states, loading and error polish
10. Android test pass on a borrowed phone, then fix what breaks

## Rules for Claude Code
- **One task at a time.** Finish it, verify it, then stop and give me the wrap-up below. Don't start the next task until I say so.
- Every endpoint gets DTOs with `class-validator` and Swagger decorators. No `any` in new code.
- Every query is **scoped to the authenticated user**. Never trust a userId from the request body.
- Services hold the logic and controllers stay thin. Add Jest unit tests for service logic (mock Prisma).
- Secrets live only in `.env` (gitignored). Every new env var goes into `.env.example` **and** `env.validation.ts`.
- Make small, meaningful commits (conventional style: `feat:`, `fix:`, `chore:`, `docs:`, `test:`). Never commit `.env`, `node_modules`, `dist`, or generated Prisma client code.
- Run `npm run build`, `npm test` and `npm run lint` in `backend/` before saying a task is done.
- If something in the plan looks wrong, tell me instead of silently working around it.
- If you need my input (credentials, a product decision), ask, and keep working on everything else in the meantime.
- **Bounds on every input.** Every numeric field has explicit min/max (weight 0-1000, reps 1-100, RPE 1-10 in 0.5 steps, orderIndex 0-999), and every string has a `@MaxLength`. No unbounded input reaches the database.
- **Paginate every list endpoint** (`limit` default 20, max 100; `cursor` or `offset`), unless it is a small bounded list like exercises or a split's days. Say which it is, and why, in the commit message.
- **Every new resource gets an e2e test proving another user gets a 404** (not a 403: a 403 confirms the row exists).
- **Every task updates `docs/SECURITY.md`** (if it adds or changes a protection) **and `docs/LEARNING.md`** (always: one section per task).
- Let Prisma constraint errors bubble. `AllExceptionsFilter` maps P2002 → 409, P2025 → 404 and P2003 → 409 centrally; do not add per-service try/catch for them.

## Wrap-up format (end of every task)
```
## Task N wrap-up
- What was built (files + one line each)
- Commands I should run / how to verify it myself
- Decisions you made and why
- Anything skipped, hacky, or worth revisiting
- Concepts I should make sure I understand (3–5 bullets)
- Suggested next task
```

## Current status
- [x] **Task 1: Backend foundation.** Monorepo git root with `backend/`; deps installed in the backend; Prisma schema and migrations in `backend/prisma/` with the generated client gitignored and regenerated on install/build; boilerplate removed; global `ValidationPipe`, CORS, shutdown hooks, port via `ConfigService`; Swagger at `/api/docs` with bearer auth registered; `GET /health` (`SELECT 1`, 503 when the DB is down) with unit tests; `DIRECT_URL` optional in env validation; both READMEs written. `build`, `test` and `lint` pass; `/health` verified green against Supabase.
- [x] **Task 2: Auth.** `POST /auth/register`, `POST /auth/login`, `GET /auth/me`. argon2id behind a swappable `PasswordHasher`; `@nestjs/jwt` with a hand-rolled `JwtAuthGuard` registered as `APP_GUARD`, so every route is protected unless marked `@Public()`; `@CurrentUser()` returns `{ id, email }` from the verified token; 7-day tokens, no refresh yet; same 401 for unknown email and wrong password; 409 on duplicate email; 5 req/min per IP on the two auth routes only; `passwordHash` never selected. Node pinned to 24. 31 unit tests + 8 e2e pass.
- [x] **Task 3: Exercises.** `GET /exercises` (defaults + own, archived excluded, filters `muscleGroup`/`equipment`/`search`, `isCustom` flag, deliberately unpaginated), `GET/POST/PATCH/DELETE /exercises/:id`. Prisma enums `MuscleGroup` and `Equipment` (both required) plus `archivedAt`, in migration `20261130123537_exercise_enums_and_archive`. Default library (`userId = null`) is read-only: 403 on edit, while another user's exercise is 404 not 403. Names unique per user case-insensitively across own + defaults (409); max 200 non-archived custom exercises per user (409 on the 201st). DELETE archives + strips split-day rows in a transaction when a `SetLog` references the exercise, otherwise hard deletes; 204 either way. Idempotent seed of 35 lifts via hardcoded UUIDs (`npm run db:seed`, wired into `prisma.config.ts`, run via tsx). 24 unit + 22 e2e tests for exercises; 100 unit + 48 e2e overall.
- [x] **Task 4: Security & reliability hardening.** Global 100/min per-IP throttle (5/min on the auth routes, `@SkipThrottle()` on `/health`); per-account login lockout (5 failures / 15 min -> 429 + `Retry-After`, keyed on the attempted email whether or not it exists) behind a `LoginAttemptStore` seam; helmet with the relaxed CSP scoped to `/api/docs`; 100kb JSON body limit; `CORS_ORIGINS` allowlist that fails closed in production; `SWAGGER_ENABLED` flag; one global exception filter with the `{ statusCode, error, message, path, timestamp, requestId }` shape and central Prisma mapping (P2002/P2025/P2003); `nestjs-pino` with request ids, redaction and one line per request; 10s timeout interceptor; `DB_POOL_MAX`; crash handlers; JWT pinned to HS256 + `iss`/`aud`; GitHub Actions CI + Dependabot; `docs/SECURITY.md` and `docs/LEARNING.md`. 76 unit tests + 26 e2e pass.
- [x] **Task 5: Splits.** `POST /splits` builds a whole tree (days + exercises) in one nested create; `GET /splits` (summaries with `dayCount`, newest first), `GET /splits/:splitId` (ordered tree), `PATCH`/`DELETE /splits/:splitId`; `POST/PATCH/DELETE /splits/:splitId/days/:dayId` and `PUT .../days/order`; `POST/PATCH/DELETE .../days/:dayId/exercises/:entryId` and `PUT .../exercises/order`. `targetReps` replaced by `targetRepsMin`/`targetRepsMax` (1-100, min <= max via a custom `@AtLeast` DTO constraint plus a merge check in `updateEntry` for partial PATCHes) in migration `20261130150000_split_rep_range_and_unique_exercise_per_day`, which also adds `@@unique([splitDayId, exerciseId])`. No whole-split replace: day and entry ids stay stable so `WorkoutSession.splitDayId` keeps its link. The server owns `orderIndex` (append at max + 1; reorder takes the full ordered list and requires an exact permutation -> 400). Limits: 20 splits/user, 14 days/split, 20 exercises/day (409), split name 1-40, day name 1-30, `targetSets` 1-10; deliberately unpaginated. Nested routes verify the whole chain inside the query and 404 (never 403) on any mismatch. Migration applied and verified driftless (`migrate diff` live DB -> schema is empty). 144 unit + 74 e2e tests pass; `build` and `lint` pass.
- [x] **Task 6: Sessions.** `POST /sessions` (optionally from a split day, otherwise freestyle), `GET /sessions/active` (`{ session: null }` when idle), `GET /sessions` (cursor-paginated history with `durationSeconds`, `exerciseCount`, `workingSetCount`, `totalVolumeKg`), `GET /sessions/:id` (exercises grouped in first-logged order, plus `plan[]` while active and the day still exists), `PATCH /sessions/:id` (notes, max 500), `POST /sessions/:id/finish`, `DELETE /sessions/:id`, and `POST/PATCH/DELETE /sessions/:id/sets[/:setId]`. Migration `20261130170000_session_snapshots_and_set_metadata` adds `WorkoutSession.splitName`/`splitDayName` (snapshots taken at start, so history survives the plan), an index on `(userId, endedAt)` for the active-session lookup, and `SetLog.isWarmup`/`createdAt`. One active session per user (409 carrying `details.activeSessionId` + `startedAt`), enforced in the service. Weight is kg everywhere. Server owns `setNumber`: append at max + 1, and deleting renumbers the later sets down in **ascending** order inside one transaction so the unique constraint is never violated mid-way. Finish is idempotent and 409s on an empty session; finished sessions stay editable (no re-open endpoint). Limits: 20 sets/exercise, 200 sets/session, history `limit` 20 default / 50 max. 186 unit + 106 e2e tests pass; `build`, `lint` pass; drift check empty.
- [x] **Task 7: "Last time" and idempotent set logging.** `POST /sessions/:id/sets` takes an optional client-generated `id` (the set's own primary key): unused -> 201, same id with the same `exerciseId`/`weight`/`reps`/`rpe`/`isWarmup` in the same session -> **200** and nothing created, anything else -> 409 `Set id already used`. The replay lookup is scoped to `session: { userId }`, so another user's id can only ever produce that same generic 409. The two-identical-retries race is handled by the one justified service-level Prisma catch in the codebase (P2002 on the pkey -> re-compare -> 200), keyed off `meta.driverAdapterError.cause.constraint.index` because Prisma 7 + adapter-pg does not fill `meta.target`. Status is dynamic via `@Res({ passthrough: true })`. `GET /exercises/last-performance?exerciseIds=a,b,c` (1-20 unique UUIDs, duplicates and 21+ -> 400) and `GET /exercises/:id/last-performance`: the most recent **finished** session with a non-warm-up set of that exercise, ordered `startedAt desc, id desc`, returning every set of it in that session (warm-ups included and flagged) plus `topSet` (heaviest working set, tiebreak reps). One `$queryRaw` with `DISTINCT ON` + `Prisma.join` (tagged template, so every value is a bound parameter) plus one `findMany` - a fixed two queries for any batch size, with the raw rows typed and shape-checked at runtime. New `ExercisesService.assertVisible` allows archived exercises, unlike `assertUsableInPlan`. No migration: `EXPLAIN ANALYZE` on 60 sessions x 6 exercises x 4 sets used `SetLog_exerciseId_idx` with no seq scan on `SetLog` (2.8 ms), so no index was added. 223 unit + 131 e2e tests pass; `build`, `lint` pass; drift check empty.
- [x] **Task 8: Deploy the backend to Render.** Live at **https://liftlog-api-ddli.onrender.com** (Swagger: `/api/docs`, health: `/health`). `DELETE /users/me` with password re-confirmation (Apple requires in-app deletion), deleting sessions-then-user in one `$transaction` so `SetLog.exercise`'s `Restrict` cannot block the cascade; `PasswordHasher` moved into its own `HashingModule` to avoid a UsersModule/AuthModule cycle. `render.yaml` blueprint (free, `region: singapore`, `rootDir: backend`, `autoDeployTrigger: checksPass`, `healthCheckPath: /health`, `NODE_VERSION=24`, `JWT_SECRET` via `generateValue: true`, `DATABASE_URL` as `sync: false`). `npm run db:prod:deploy` (interactive, prints the target without the password, refuses if the Supabase **project ref** matches dev, requires a TTY) and `npm run smoke -- <url>` (12 steps, non-zero exit, deletes its own account). Keep-alive workflow pings `/health` every 3 days so the free Supabase project is not paused. Prod DB is a **separate Supabase account** (`liftlog-prod`, ref `ihdkctnwpsgnxlcoszhc`, ap-southeast-1); Data API disabled on both projects *and* locked down in three migrations (RLS with no policies on all 8 tables, grants revoked from `anon`/`authenticated`, default privileges revoked for tables/sequences/functions, `REVOKE ... FROM PUBLIC` on functions). Two real bugs found and fixed by deploying: `prisma.config.ts` used `env("DIRECT_URL")`, which throws, breaking `prisma generate` on Render; and `trust proxy` was 1, so `req.ip` was Render's internal LB and the per-IP rate limit was shared by the whole internet - now `TRUST_PROXY_HOPS=3`, measured. `docs/DEPLOY.md` runbook added. 228 unit + 147 e2e pass; drift empty on **both** databases; smoke 12/12 live.
- [x] **Task 9a: Expo foundation + auth.** `mobile/` scaffolded with create-expo-app on **SDK 54** (`expo` 54.0.38, verified; `expo-doctor` 18/18, which is the real guard on the pin), expo-router, TypeScript strict plus `noUncheckedIndexedAccess`, template demo screens and unused modules removed. API types generated from `/api/docs-json` with `openapi-typescript` and **committed** (`src/api/schema.ts`, `npm run gen:api [url]`); `openapi-fetch` client with the bearer token in a module variable, a 15s timeout via AbortController, and one `ApiError` normalising http / network / timeout failures (`Retry-After` parsed as seconds *or* HTTP date, minutes rounded up). Global 401 -> clear Keychain + query cache -> login, with `/auth/login`, `/auth/register` and **`DELETE /users/me`** exempt (that one 401s on a wrong re-typed password). TanStack Query with retry-only-idempotent-GETs, no mutation retries, and AppState wired to `focusManager`. Cold-start gate pings `/health` with a 90s timeout and a 1.5s grace period before showing "Waking up the server...". Token in `expo-secure-store` (iOS Keychain), auth context with `signIn`/`signUp`/`signOut`/`deleteAccount`, `(auth)`/`(app)` route groups guarded by the pure `resolveRedirect`, native splash held until auth resolves so there is no flash of the wrong screen. Login, Register, Settings (email, sign out, two-step delete account) and a placeholder Home listing `GET /exercises` grouped by muscle group. Dark theme with `src/theme.ts` tokens, safe areas, 44pt minimum tap targets, plain StyleSheet. `.github/workflows/mobile-ci.yml` (typecheck, lint, test, `expo export`, `expo-doctor`) and a Dependabot entry that ignores the whole Expo SDK matrix above patch. 42 unit tests; typecheck, lint, test, iOS bundle and expo-doctor all pass.
- [ ] **Task 9b: Splits** - split list, split detail, create/edit, reorder days and exercises <- **next**

### Notes carried forward
- Live API: **https://liftlog-api-ddli.onrender.com** - service `liftlog-api` on Render, blueprint-managed from `render.yaml`. Free instance: spins down after **15 min** idle and takes **~1 min** to wake, so the first request after a quiet spell is slow and that is normal.
- `autoDeployTrigger: checksPass` means a push does **not** deploy until the GitHub checks are green. Expect ~1-2 min of CI before Render even starts building.
- **Two Supabase accounts.** The free plan allows 2 active projects counted *across every organization where you are an Owner or Administrator*, so a second org does not help - only a second account. Dev (`hjwrwysazfmljqafqzev`, ap-northeast-1) is on the main account; **prod (`ihdkctnwpsgnxlcoszhc`, ap-southeast-1) is on a separate Supabase login** - restoring a paused prod project means signing into *that* account.
- Supabase's pooler host index (`aws-0-` vs `aws-1-`) is a cluster number, **not** derivable from the region. Always copy the host from the Connect dialog; prod is `aws-1-ap-southeast-1` while dev is `aws-0-ap-northeast-1`.
- `backend/.env.production` holds the prod connection strings, is gitignored (`.env.*` with `!.env.example`), and is read **only** by `npm run db:prod:deploy` - never by the running app, which gets its variables from Render.
- Migrations against prod are always `npm run db:prod:deploy`, never part of the build: a build command re-runs on every retry, redeploy and rollback. The script compares **project refs** (not hosts - every project in a region shares one pooler hostname) and needs a TTY.
- **`prisma.config.ts` must not use `env()` from `prisma/config` for an optional variable**: it throws when unset, and *every* Prisma command loads the config file - including `prisma generate`, which never connects. That broke the first Render build. Read `process.env` and attach `datasource` only when present. No fallback to `DATABASE_URL`: that would silently route migrations through the 6543 transaction pooler, which cannot hold the session state DDL needs.
- **`backend-ci.yml` deliberately does not set `DIRECT_URL`**, so CI's environment matches Render's. Setting a dummy value is exactly what hid the bug above. Do not add it back.
- **`TRUST_PROXY_HOPS=3`**, applied only in production. Measured, not guessed: the chain is `socket ::1` -> Render LB (`10.x`) -> Cloudflare (`172.x`) -> client, and `proxy-addr` counts the socket as a hop, so "two proxies, therefore 2" is off by one and lands on Cloudflare. At the old value of 1, `req.ip` was Render's internal LB, so the per-IP throttler had one bucket for the entire internet. Re-measure after any Render architecture change - a wrong value fails no test. Procedure in `docs/DEPLOY.md`.
- Render fronts the app with **Cloudflare** (`Server: cloudflare`, `CF-RAY`, `cf-connecting-ip`), which its docs never mention. Cloudflare *appends* to a client-supplied `X-Forwarded-For` rather than replacing it, which is why hop 3 is not spoofable.
- The Data API lockdown is in migrations, not just the dashboard toggle: `20261201090000` (RLS + table grants + default privileges), `20261201100000` (sequences and functions), `20261201110000` (`REVOKE ... FROM PUBLIC` on functions). Safe because `postgres` has `BYPASSRLS` - a stronger guarantee than table ownership, which would lapse if a table were reassigned. Prisma models neither RLS nor grants, so none of it shows as drift.
- **Standing rule: any migration that creates a function in `public` must include `REVOKE ALL ON FUNCTION public.my_fn(args) FROM PUBLIC;`.** Postgres grants EXECUTE on new functions to PUBLIC as a built-in default and `ALTER DEFAULT PRIVILEGES` cannot remove it (both `REVOKE EXECUTE` and `REVOKE ALL` were tried live and did nothing). PostgREST publishes functions as RPC endpoints, so this matters. Tables and sequences have no such built-in grant.
- Supabase's Security Advisor lint `0013_rls_disabled_in_public` keys on RLS state alone - it knows nothing about grants and does not clear when the Data API is disabled. A clean advisor is not proof the door is shut; the grants query is.
- `test/jest-e2e.json` sets `testTimeout: 30000` for tests *and* hooks. The 5s default was too tight once a ninth suite was competing for Supabase round trips. The longest hook is `users.e2e-spec`'s `beforeAll` at ~17s; if it ever starts timing out, build its three independent datasets with `Promise.all` rather than raising the timeout again.
- `npm run smoke -- <url>` is the deployment check, not a logic check: its most valuable assertion is "exactly 35 default exercises", which is the only thing that catches "migrations ran but the seed did not". It deletes its own account in a `finally`, so it is safe to run against production.
- `npm run lint` covers `src/ test/ scripts/ prisma/`.
- NestJS 12 is ESM-only, so Jest runs via `node --experimental-vm-modules` and `jest.config.ts` maps `.js` specifiers back to `.ts` for the generated Prisma client.
- TypeScript 6 requires an explicit `rootDir`: it is `.` in `tsconfig.json` (for ts-jest) and `./src` in `tsconfig.build.json` (so `dist/` stays flat for `node dist/main`).
- Remote is `origin` -> https://github.com/suprice4/liftlog.git (note: the GitHub repo is named **liftlog**, while the local folder and the monorepo root are `FitnessTracker`). `main` tracks `origin/main`; CI runs on GitHub Actions.
- Auth conventions for every later task: take the user from `@CurrentUser()`, add `@ApiBearerAuth('bearer')` to protected routes, and do not add `@Public()` to anything that touches user data.
- Throttler storage is in-memory, so the rate limit is per instance. Needs Redis if we ever run more than one Render instance. The same is true of `MemoryLoginAttemptStore`.
- Express-level setup (helmet, body limit, CORS, Swagger) lives in `src/bootstrap.ts` as `configureApp()`, and the `ValidationPipe`, exception filter and timeout interceptor are `APP_PIPE`/`APP_FILTER`/`APP_INTERCEPTOR` providers in `app.module.ts`. e2e specs call `configureApp()` so they exercise the real configuration; never re-declare the pipe in a test.
- `ThrottlerGuard` is registered as `{ provide: APP_GUARD, useExisting: ThrottlerGuard }` so an e2e test can override it by its own token. `security.e2e-spec.ts` depends on that to test the per-account lockout without the per-IP limit answering first.
- The root README CI badge points at `suprice4/liftlog` (not `suprice4/FitnessTracker` - that repo does not exist). Any future badge or repo URL must use the `liftlog` repo name.
- Exercise visibility is one helper, `ExercisesService.findVisibleOrFail`, built on `OR: [{ userId: null }, { userId }]`. Reuse that shape for every later resource, and keep 404-not-403 for rows the caller should not know exist.
- `ExercisesService` is exported from `ExercisesModule` so Splits can check that an exercise is visible to the user before attaching it to a split day.
- The seed runs through `tsx` (a devDependency), not `ts-node`: the generated Prisma client imports its own files with `.js` specifiers while the files on disk are `.ts`, and ts-node cannot resolve that.
- Migrations from now on: generated with `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` and written by hand into `prisma/migrations/<timestamp>_<name>/migration.sql`, because `prisma migrate dev --create-only` refuses to run in a non-interactive shell. Nothing is applied without explicit approval, and the DB is never reset.
- Drift check without a shadow database: `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script --exit-code` (live DB vs schema; empty = no drift). The stricter `--from-migrations` form needs a shadow database, and there is no local Postgres - never point `--shadow-database-url` at `DATABASE_URL`/`DIRECT_URL`, Prisma resets it.
- `ExercisesService.assertUsableInPlan(userId, ids)` is the shared "may this user schedule these exercises" check (visible + not archived, one `findMany`, 404 on any miss). Reuse it for sessions.
- Reusable Prisma selects live in `*-select.ts` and use `satisfies Prisma.XSelect`, not `as const`: `as const` breaks a nested `orderBy` literal.
- Reorder endpoints require an exact permutation of the current children. That check is also the authorization step, since the updates then run on `where: { id }` alone. Keep that pattern for any future orderable list.
- `splits.e2e-spec.ts` stubs out `ThrottlerGuard` (it makes more than 100 requests from one IP); the per-IP limit itself is covered by `throttle.e2e-spec.ts`.
- Writing files with a bash heredoc whose content contains backticks fails in this shell; use the editor tools instead.
- `AllExceptionsFilter` now passes through an opt-in `details` object from a client-error exception's response (never from a 5xx, never anything but a plain object). Use it only when the client has to *act* on the conflict; the message stays the human-readable part.
- "One active session per user" is a service rule, not a constraint: a partial unique index (`WHERE "endedAt" IS NULL`) is not expressible in Prisma's schema and would show as drift. The race is documented in `docs/SECURITY.md`.
- Cursor pagination lives in `session-select.ts` (`encodeSessionCursor`/`decodeSessionCursor`/`cursorWhere`), base64url of `startedAt|id`, with `take: limit + 1` to detect a next page. Reuse that shape for any future growing list; the `id` tiebreak is not optional.
- `sessions.e2e-spec.ts` deletes each test user's `workoutSession` rows through Prisma before `users.deleteById`: `SetLog.exercise` is `Restrict`, so letting the user cascade delete a custom exercise that has logged sets is order-dependent in Postgres. Do the same in any later suite that logs sets on a custom exercise.
- `sessions.e2e-spec.ts` also stubs `ThrottlerGuard`, for the same reason `splits.e2e-spec.ts` does.
- Both session write endpoints for sets return the **whole session**, not the one set: the active-workout screen re-renders its totals after every tap.
- The last-performance endpoints live in `ExercisesModule` (`LastPerformanceService`), not in sessions: the route is `/exercises/...` and the authorization rule is the exercise visibility rule. `assertVisible` (archived allowed) and `assertUsableInPlan` (archived refused) are the history/plan split in two helpers.
- `GET /exercises/last-performance` is declared **before** `@Get(':id')`. Nest matches routes in declaration order, so the other way round `ParseUUIDPipe` 400s the literal `last-performance`. Any future static segment under a `:param` route needs the same care, and a test for it.
- The only raw SQL in the project is `LastPerformanceService.findLatestSessions`. Rule for any future one: Prisma tagged template with `Prisma.join` for lists (never `$queryRawUnsafe`, never concatenation), an explicit row type, and runtime shape validation - the type parameter is checked by nothing.
- Prisma 7 behind `@prisma/adapter-pg` does **not** populate `meta.target` on P2002; the violated index is at `meta.driverAdapterError.cause.constraint.index`. Any code that has to tell two unique constraints apart must read that.
- Writing files through a bash heredoc also mangles `\n` inside string literals (it becomes a real newline, breaking the file). Prefer the editor tools, or build the escape with `chr(92)`.

- Default exercises are keyed by hardcoded UUIDs in `prisma/seed.ts`. Never change or recycle one that has shipped; adding a lift means generating a fresh UUID.

#### Mobile notes (from Task 9a)
- **Expo SDK 54 is pinned because Expo Go on the App Store serves SDK 54** - 55+ are not published there at all. The iOS floor is not the binding constraint (SDK 54 targets iOS 15.1+, the phone is on 16.7). Going above 54 means sideloading Expo Go from `sign.expo.dev` or making a development build: a different workflow, not a version bump. `npx expo-doctor` is the real guard - it is the only check that catches a sibling package drifting off the SDK 54 matrix - and it runs in `mobile-ci.yml`.
- **The OpenAPI document is at `/api/docs-json`.** `SwaggerModule.setup('api/docs')` mounts it alongside Swagger UI and the path is not separately configurable, so `mobile/scripts/gen-api.mjs` hard-codes it. `src/api/schema.ts` is generated and **committed**: the app must build with no network, and a contract change has to appear as a reviewable diff. `npm run gen:api` never runs in CI.
- **`@ApiProperty({ nullable: true })` must always carry an explicit `type:`.** Without one, @nestjs/swagger emits `type: object`, Swagger UI shows it without complaint, and `openapi-typescript` turns it into `Record<string, never> | null`. That hit eleven fields and was fixed in `6e1a1a9`. Applies to every response DTO written from now on.
- **`DELETE /users/me` returns 401 for a wrong password**, which is why `PATHS_EXEMPT_FROM_GLOBAL_401` in `mobile/src/api/client.ts` lists it next to login and register. Any future endpoint that 401s for a reason other than a dead token has to be added there.
- **`mobile/babel.config.js` exists for Jest, not Metro.** Metro applies `babel-preset-expo` itself, so `expo start` works without it and the SDK 54 template ships none; Jest has no such default and dies on the Flow annotations in `react-native/jest/setup.js`. `babel-preset-expo` is an explicit devDependency for the same reason.
- **The Jest preset is `jest-expo/ios`, not `jest-expo`.** The plain preset runs every suite once per platform including web, and there is no web target (react-native-web and the `web` script were removed).
- **npm installs optional peer dependencies.** `expo-router` lists `react-dom` as optional; with it removed, npm floated to `react-dom@19.3`, which demands a newer react than SDK 54 pins, and the install failed with ERESOLVE. It is pinned to `19.1.0` in devDependencies for that reason alone.
- **Use `npx expo install <pkg>`, never bare `npm install`, for anything in the SDK matrix.** Bare npm is what put two copies of `expo-font` in the tree (14 for SDK 54 and 58 from `@expo/vector-icons`' peer).
- `npm audit` reports high-severity findings in Metro's transitive dependencies (`image-size`, `decode-uri-component`). They are build-time only, not shipped in the bundle, and `npm audit fix --force` breaks the SDK pin. Left alone on purpose.
- Reusable patterns to keep: `ApiError` is the only failure type the UI ever sees (`mobile/src/api/errors.ts`); `call()` wraps every openapi-fetch call so HTTP errors and network rejections arrive the same way; query keys live in `queryKeys` in `query-client.ts`; route guards are pure functions in `src/auth/redirect.ts`, tested without a renderer; every colour, gap and font size comes from `src/theme.ts`.
- Mutations never retry automatically. Task 7's client-generated set ids are what make a retry safe **explicitly, per endpoint**; 9c has to opt in deliberately rather than relax the global default.
- Not yet wired: `onlineManager` has no connectivity source, so TanStack Query always believes the device is online. `@react-native-community/netinfo` is Expo Go compatible and is the fix when offline behaviour starts to matter.

