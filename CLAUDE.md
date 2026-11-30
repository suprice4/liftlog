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
1. Backend foundation ← **current**
2. Auth: register, login, JWT guard, `@CurrentUser()` decorator
3. Exercises: CRUD (user-owned plus default library) and a seed of ~30 common lifts
4. Splits: create a split, add/reorder days, add/reorder exercises on a day
5. Sessions: start from a split day, log/edit/delete sets, finish
6. "Last time" endpoint: most recent completed sets for an exercise, for this user
7. Deploy the backend to Render and test everything in Swagger
8. Expo app (iOS-first, Expo Go on iPhone X): login, split list, active workout screen with last-time inline, history
9. Android test pass on a borrowed phone, then fix what breaks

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
- [ ] **Task 3: Exercises** - CRUD for user-owned exercises plus the default library, and a seed of ~30 common lifts <- **next**

### Notes carried forward
- NestJS 12 is ESM-only, so Jest runs via `node --experimental-vm-modules` and `jest.config.ts` maps `.js` specifiers back to `.ts` for the generated Prisma client.
- TypeScript 6 requires an explicit `rootDir`: it is `.` in `tsconfig.json` (for ts-jest) and `./src` in `tsconfig.build.json` (so `dist/` stays flat for `node dist/main`).
- Repo is local only; the GitHub remote is not set up yet.
- Auth conventions for every later task: take the user from `@CurrentUser()`, add `@ApiBearerAuth('bearer')` to protected routes, and do not add `@Public()` to anything that touches user data.
- Throttler storage is in-memory, so the rate limit is per instance. Needs Redis if we ever run more than one Render instance.
