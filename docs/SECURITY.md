# Security

How LiftLog's API defends itself, what each control actually is, and the test
that proves it works. Paths are relative to `backend/`.

Run the proofs with `npm test` (unit, offline) and `npm run test:e2e` (real
HTTP against a real Supabase instance).

## Threats and mitigations

| Threat | Mitigation | Where in code | Test that proves it |
|---|---|---|---|
| Stolen database dump reveals passwords | argon2id hashing (memory-hard, so GPUs do not help much), behind a `PasswordHasher` seam | `src/auth/hashing/argon2-hasher.ts`, `src/auth/hashing/password-hasher.ts` | `src/auth/auth.service.spec.ts` — asserts the plaintext never reaches Prisma |
| Password hash leaks through an API response | Explicit Prisma `select` listing the four safe fields; the hash is never fetched, not merely stripped | `src/users/user-select.ts` | `src/users/users.service.spec.ts`; `test/auth.e2e-spec.ts` asserts no response body contains `passwordHash` |
| Account enumeration via login errors | One `401 Invalid email or password` for both an unknown email and a wrong password | `src/auth/auth.service.ts` (`INVALID_CREDENTIALS`) | `src/auth/auth.service.spec.ts` |
| Account enumeration via response timing | A failed lookup still verifies against a cached dummy hash, so an unknown email costs the same argon2 work as a known one | `src/auth/auth.service.ts` (`getDummyHash`) | `src/auth/auth.service.spec.ts` — asserts `verify` is called even when no user exists |
| Account enumeration via the lockout itself | Failures are counted on the attempted email whether or not an account exists | `src/auth/auth.service.ts`, `src/auth/guards/login-lockout.guard.ts` | `src/auth/auth.service.spec.ts`; `test/security.e2e-spec.ts` locks out an address that was never registered |
| A new endpoint ships unprotected | `JwtAuthGuard` is registered as `APP_GUARD`, so every route needs a token unless it opts out with `@Public()` | `src/auth/auth.module.ts`, `src/auth/guards/jwt-auth.guard.ts` | `src/auth/guards/jwt-auth.guard.spec.ts`; `test/auth.e2e-spec.ts` (`/auth/me` without a token → 401) |
| Forged or tampered token | HS256 signature verified with the server secret; one generic 401 for every failure mode | `src/auth/guards/jwt-auth.guard.ts` | `src/auth/guards/jwt-auth.guard.spec.ts` — wrong secret, malformed, expired |
| Algorithm-confusion attack (`alg: none`, RS256-as-HMAC) | `algorithms: ['HS256']` allowlist on verify, `algorithm: 'HS256'` on sign | `src/auth/jwt.constants.ts`, `src/auth/auth.module.ts` | `src/auth/guards/jwt-auth.guard.spec.ts` — rejects a hand-built `alg: none` token |
| A token minted by another service that shares the secret | Pinned `issuer: liftlog-api` and `audience: liftlog-app`, checked on every verify | `src/auth/jwt.constants.ts`, `src/auth/auth.module.ts` | `src/auth/guards/jwt-auth.guard.spec.ts` — wrong `iss`, wrong `aud`, and missing both |
| Credential stuffing / brute force from one IP | 100 req/min per IP globally, tightened to 5 req/min on `/auth/register` and `/auth/login` | `src/common/throttle.config.ts`, `src/app.module.ts`, `src/auth/auth.controller.ts` | `test/throttle.e2e-spec.ts` — the 6th register in a minute is a 429 |
| Distributed brute force against one known account | Per-account lockout: 5 failures in 15 minutes → 429 with `Retry-After` for 15 minutes, even for the correct password; a success resets the counter | `src/auth/lockout/`, `src/auth/guards/login-lockout.guard.ts` | `src/auth/lockout/memory-login-attempt-store.spec.ts`; `src/auth/guards/login-lockout.guard.spec.ts`; `test/security.e2e-spec.ts` |
| The per-IP rate limit silently applying to everyone at once | `TRUST_PROXY_HOPS=3` so `req.ip` is the real caller. Measured on the live deployment, not guessed: the chain is loopback -> Render LB -> Cloudflare -> client, and `proxy-addr` counts the socket as a hop, so the value is 3 rather than the intuitive 2. At the previous value of 1, `req.ip` was Render's internal LB address - identical for every request - so the 100/min and 5/min limits were enforced collectively rather than per client | `src/bootstrap.ts`, `src/config/env.validation.ts`, `render.yaml` | Live: `req.ip` equals Cloudflare's `cf-connecting-ip`; a forged `X-Forwarded-For: 1.2.3.4` is appended left of the trusted index and ignored; the 6th login in a minute from one address is a 429 with `Retry-After: 60`; and `@nestjs/throttler`'s `getTracker` is `normalizeIp(req.ip)`, which closes the chain from req.ip to the bucket key |
| Health check throttled out of existence | `@SkipThrottle()` on `/health`, which Render polls every few seconds | `src/health/health.controller.ts` | `test/throttle.e2e-spec.ts` — 120 consecutive 200s |
| Mass assignment (a smuggled `userId`, `role`, `isAdmin`) | Global `ValidationPipe` with `whitelist` and `forbidNonWhitelisted`: an unknown property is a 400, not an ignored field | `src/app.module.ts` (`APP_PIPE`) | `test/security.e2e-spec.ts` — a body with `userId` is rejected and the message names it |
| Clickjacking, MIME sniffing, downgrade to HTTP, missing CSP | helmet: `X-Frame-Options`, `nosniff`, HSTS, a default CSP, and `X-Powered-By` removed | `src/bootstrap.ts` (`applySecurityHeaders`) | `test/security.e2e-spec.ts` — asserts each header |
| Memory exhaustion via a huge request body | 100kb JSON limit; anything larger is rejected by Express with a 413 before parsing | `src/bootstrap.ts` (`JSON_BODY_LIMIT`) | `test/security.e2e-spec.ts` — a 200kb body → 413 |
| A hostile website driving the API with a logged-in user's browser | CORS allowlist from `CORS_ORIGINS`; unset means permissive in development and **closed** in production, so a forgotten variable fails safe | `src/bootstrap.ts` (`applyCors`), `src/config/env.validation.ts` | Manual: Swagger UI loads and can call the API |
| Stack traces, SQL, connection strings and Prisma internals leaking to clients | One global filter: unknown errors become a flat `500 Internal server error`; the real error and stack go to the log only | `src/common/filters/all-exceptions.filter.ts` | `src/common/filters/all-exceptions.filter.spec.ts` — asserts a password inside a connection string never reaches the body |
| Inconsistent error shapes leaking which layer failed | Every error response is `{ statusCode, error, message, path, timestamp, requestId }`, including errors thrown by guards and 404s for unknown routes | `src/common/filters/all-exceptions.filter.ts`, `src/common/dto/error-response.dto.ts` | `src/common/filters/all-exceptions.filter.spec.ts`; `test/security.e2e-spec.ts` |
| Database constraint violations surfacing as 500s | Central Prisma mapping: P2002 → 409, P2025 → 404, P2003 → 409; an unmapped `P####` stays a generic 500 | `src/common/filters/all-exceptions.filter.ts` | `src/common/filters/all-exceptions.filter.spec.ts` — one case per code |
| Secrets and tokens written to logs | pino `redact` on `authorization`, cookies, `set-cookie`, and `password`/`passwordHash`/`token`/`accessToken` at any depth; log serializers pick only id, method, url and status, so bodies are never serialized | `src/common/logging/logger.config.ts` | `src/common/logging/logger.config.spec.ts` — runs a real pino instance and asserts on the emitted bytes |
| Log forging / header injection via a client-supplied correlation id | `X-Request-Id` is accepted only if it matches `[A-Za-z0-9._:-]{8,128}`; anything else is replaced with a fresh UUID | `src/common/logging/request-id.ts` | `src/common/logging/logger.config.spec.ts` (newline, HTML, wrong length); `test/security.e2e-spec.ts` |
| An error report with nothing to correlate it to | The same request id appears in the log line, the `X-Request-Id` response header and the error body | `src/common/logging/logger.config.ts`, `src/common/filters/all-exceptions.filter.ts` | `test/security.e2e-spec.ts` — header and body carry the id that was sent |
| A hung dependency holding a client connection open | 10s timeout interceptor → 503 `Request timed out` | `src/common/interceptors/timeout.interceptor.ts` | Covered by the comment's stated limitation; see Known limitations |
| Exhausting Supabase's pooled connections | `DB_POOL_MAX` (default 5) passed to `PrismaPg`; validated to 1–50 | `src/prisma/prisma.service.ts`, `src/config/env.validation.ts` | Manual: `/health` stays green under the e2e suite's load |
| A crash leaving no trace | `unhandledRejection` and `uncaughtException` are logged through pino, then the process exits so the platform replaces it | `src/main.ts` (`installProcessHandlers`) | Manual |
| Booting with a missing or malformed secret | `class-validator` schema over the whole environment, including `JWT_SECRET` ≥ 32 chars; the app refuses to start otherwise | `src/config/env.validation.ts` | Manual: delete `JWT_SECRET` and `npm run start:dev` fails to boot |
| Secrets committed to git | `.env` is gitignored; `.env.example` carries placeholders only; CI uses dummy values | `.gitignore`, `.env.example`, `.github/workflows/backend-ci.yml` | Manual: `git check-ignore backend/.env` |
| A dependency vulnerability sitting unnoticed | Dependabot: weekly npm and GitHub Actions updates, minor/patch grouped | `.github/dependabot.yml` | Dependabot PRs appear on the repo |
| Reading, editing or deleting another user's exercise | Every query carries the visibility rule `OR: [{ userId: null }, { userId }]`, and `userId` comes from the verified token, never the body. A row that is not visible simply is not in the result set | `src/exercises/exercises.service.ts` (`findVisibleOrFail`, `list`) | `src/exercises/exercises.service.spec.ts`; `test/exercises.e2e-spec.ts` — two real users |
| Probing for valid ids via the status code | Another user's exercise returns **404, not 403**, so the response never confirms that an id exists. 403 is used only for the default library, which every user can already see | `src/exercises/exercises.service.ts` | `test/exercises.e2e-spec.ts` — user B gets 404 on `GET`, `PATCH` and `DELETE` of user A's exercise |
| One user vandalising the shared exercise library | Default-library rows (`userId = null`) are read-only for everyone: `PATCH`/`DELETE` return 403, and `create` always writes the caller's `userId`, so no request can add to or alter the library | `src/exercises/exercises.service.ts` | `src/exercises/exercises.service.spec.ts`; `test/exercises.e2e-spec.ts` |
| Losing workout history by deleting an exercise | `SetLog.exercise` is `onDelete: Restrict`, and the service archives instead of deleting when any set references the exercise, removing it from split days in the same transaction | `prisma/schema.prisma`, `src/exercises/exercises.service.ts` (`remove`) | `src/exercises/exercises.service.spec.ts` — archive-with-history and hard-delete-without |
| Unbounded list response | The exercises list is exempt from pagination as a bounded list, and the bound is enforced: max 200 non-archived custom exercises per user, so the worst case is 235 rows. The 201st returns 409 | `src/exercises/exercises.service.ts` (`MAX_CUSTOM_EXERCISES`) | `src/exercises/exercises.service.spec.ts` — 409 at the limit, allowed at limit−1 |
| Unbounded or malformed input reaching the database | Name trimmed and bounded to 2–60 chars, `search` bounded to 50, muscle group and equipment are Postgres enums validated by `@IsEnum`, and `ParseUUIDPipe` rejects a malformed id before any query | `src/exercises/dto/`, `src/exercises/exercises.controller.ts`, `prisma/schema.prisma` | `test/exercises.e2e-spec.ts` — 400 on a short name, an unknown enum value and a non-UUID id |
| Duplicate or near-duplicate exercise names in one picker | Names are unique per user case- and whitespace-insensitively, across the user's own non-archived exercises and the default library | `src/exercises/exercises.service.ts` (`assertNameAvailable`) | `src/exercises/exercises.service.spec.ts`; `test/exercises.e2e-spec.ts` — `"barbell bench press"` → 409 |
| A re-run of the seed duplicating or clobbering the library | Idempotent seed: a hardcoded UUID per default exercise, upserted by `id`. `@@unique([userId, name])` cannot do this job because Postgres treats `NULL` userIds as distinct | `prisma/seed.ts` | Manual: `npm run db:seed` three times, still 35 rows |
| Editing another user's split, day or exercise entry | Every nested route verifies the whole chain inside the query - `{ id, splitDayId, splitDay: { splitId, split: { userId } } }` - so the database returns the row only if the caller owns split, day and entry. Nothing is fetched and then checked in JavaScript | `src/splits/splits.service.ts` (`assertSplitOrFail`, `assertDayOrFail`, `assertEntryOrFail`) | `src/splits/splits.service.spec.ts` - asserts each `where` shape; `test/splits.e2e-spec.ts` - user B gets 404 on all 11 split routes using A's real day and entry ids |
| Probing for valid split, day or entry ids via the status code | 404 for everything, never 403, including a real day id under the wrong `splitId` - which is a 404 even when both rows belong to the caller | `src/splits/splits.service.ts` | `test/splits.e2e-spec.ts` - "a day id under the wrong split" |
| Writing a row the caller does not own through a reorder | A reorder must list the **exact permutation** of the children currently there; missing, extra or duplicate ids are a 400 before any write. So every id updated by `where: { id }` alone has already been proved to be part of the verified chain | `src/splits/splits.service.ts` (`assertExactPermutation`) | `src/splits/splits.service.spec.ts` - missing, duplicate, extra, and a real id swapped in from elsewhere; `test/splits.e2e-spec.ts` |
| A half-applied reorder leaving an order nobody asked for | All `orderIndex` rewrites go in one `$transaction` | `src/splits/splits.service.ts` (`reorderDays`, `reorderEntries`) | `src/splits/splits.service.spec.ts` - one transaction, indices 0..n-1 |
| A half-built split after a rejected nested create | `POST /splits` writes the whole tree as one Prisma nested `create`, which runs in a single transaction; all validation happens before it | `src/splits/splits.service.ts` (`create`) | `test/splits.e2e-spec.ts` - a bad exercise on day 2 leaves no split behind |
| A client dictating positions, or colliding ones | Clients never send `orderIndex`: it is not a property on any DTO, and `forbidNonWhitelisted` turns an attempt into a 400. New days and entries append at max + 1, and reorder rewrites 0..n-1 | `src/splits/dto/`, `src/splits/splits.service.ts` | `test/splits.e2e-spec.ts` - a body with `orderIndex` is a 400 |
| Scheduling an exercise the user cannot see, or one that is archived | `ExercisesService.assertUsableInPlan` - one `findMany` with the visibility rule plus `archivedAt: null` - gates both the nested create and `POST .../exercises`; a failure is the same 404 as a nonexistent id | `src/exercises/exercises.service.ts`, `src/splits/splits.service.ts` | `src/exercises/exercises.service.spec.ts`; `src/splits/splits.service.spec.ts`; `test/splits.e2e-spec.ts` |
| Unbounded list responses and unbounded growth | 20 splits per user, 14 days per split, 20 exercises per day (409 past each), so the split endpoints are exempt from pagination as genuinely bounded lists: worst case 20 summary rows, or 280 entries in one tree. `@ArrayMaxSize` rejects an oversized nested create with a 400 first | `src/splits/splits.service.ts` (`MAX_SPLITS_PER_USER`, `MAX_DAYS_PER_SPLIT`, `MAX_EXERCISES_PER_DAY`), `src/splits/dto/create-split.dto.ts` | `src/splits/splits.service.spec.ts` - the 21st split, 15th day and 21st exercise |
| Unbounded or nonsensical plan input | Split name 1-40 trimmed, day name 1-30 trimmed, `targetSets` 1-10, reps 1-100, rep range ordered (`@AtLeast`, plus a merge check on PATCH), reorder arrays capped at 14/20 ids, `ParseUUIDPipe` on every id | `src/splits/dto/`, `src/splits/validation/at-least.decorator.ts` | `src/splits/validation/at-least.decorator.spec.ts`; `test/splits.e2e-spec.ts` |
| The same exercise twice on one day | Checked in the service for a readable 409, with `@@unique([splitDayId, exerciseId])` as the backstop that also closes the concurrent-insert race (P2002 -> 409 centrally) | `prisma/schema.prisma`, `src/splits/splits.service.ts` (`addEntry`) | `src/splits/splits.service.spec.ts`; `test/splits.e2e-spec.ts` |
| Losing workout history by editing the plan | There is no whole-split replace: days and entries are edited through granular endpoints, so their ids stay stable. Deleting a day or split cascades the plan only - `WorkoutSession.splitDayId` is `SetNull` | `prisma/schema.prisma`, `src/splits/` (no replace endpoint exists) | `docs/LEARNING.md` (Task 5); `test/splits.e2e-spec.ts` - ids survive a reorder |
| Editing another user's session or set | Every session route scopes the query to the token's user, and every set route verifies the whole chain inside the query - `{ id, sessionId, session: { userId } }` - so the database returns the row only if the caller owns both. Nothing is fetched and then checked in JavaScript | `src/sessions/sessions.service.ts` (`assertSessionOrFail`, `assertSetOrFail`) | `src/sessions/sessions.service.spec.ts` - asserts each `where` shape; `test/sessions.e2e-spec.ts` - user B gets 404 on all 7 session and set routes using A's real ids |
| Probing for valid session or set ids via the status code | 404 for everything, never 403 - including a real set id under the wrong `sessionId`, which is a 404 even when both rows belong to the caller | `src/sessions/sessions.service.ts` | `test/sessions.e2e-spec.ts` - "A's set id under A's other session is a 404 too" |
| Starting a session on someone else's programme | `splitDayId` is resolved through `day -> split -> user` in one query before anything is written, so a foreign day is a 404 rather than a session carrying a stolen split name | `src/sessions/sessions.service.ts` (`findSplitDayOrFail`) | `src/sessions/sessions.service.spec.ts`; `test/sessions.e2e-spec.ts` |
| Logging sets against an invisible or archived exercise | The same `ExercisesService.assertUsableInPlan` the split endpoints use - visibility rule plus `archivedAt: null`, one `findMany`, 404 on any miss | `src/exercises/exercises.service.ts`, `src/sessions/sessions.service.ts` (`addSet`) | `src/sessions/sessions.service.spec.ts`; `test/sessions.e2e-spec.ts` - a foreign exercise and an archived one both 404 |
| Unbounded growth inside one session | 20 sets per exercise and 200 sets per session (409 past either), which is what makes "no pagination inside a session" a fact rather than a hope: the worst-case detail response is 200 short rows | `src/sessions/sessions.service.ts` (`MAX_SETS_PER_EXERCISE`, `MAX_SETS_PER_SESSION`) | `src/sessions/sessions.service.spec.ts` - 409 at each limit, allowed at limit-1 |
| Unbounded history responses | `GET /sessions` is cursor-paginated: `limit` defaults to 20 and is capped at 50, and a page is one keyset query with no offset scan | `src/sessions/dto/list-sessions-query.dto.ts`, `src/sessions/sessions.service.ts` (`list`) | `test/sessions.e2e-spec.ts` - 25 sessions paged 20 + 5 |
| A hand-crafted cursor reaching a Prisma `where` | A cursor is attacker-controlled input: it is base64-decoded, split once, and both halves are validated (parseable date, UUID-shaped id) before they are used. Anything else is a 400, and the string itself is capped at 200 characters | `src/sessions/session-select.ts` (`decodeSessionCursor`) | `src/sessions/sessions.service.spec.ts` - four malformed cursors; `test/sessions.e2e-spec.ts` |
| Two sessions in progress at once, so sets land on the wrong workout | `POST /sessions` returns 409 while one is unfinished, carrying the active session's id and `startedAt` in `details` so the client can resume or discard rather than guess. Service-enforced - see Known limitations for the race | `src/sessions/sessions.service.ts` (`create`) | `src/sessions/sessions.service.spec.ts`; `test/sessions.e2e-spec.ts` |
| A retried finish rewriting a workout's duration | `POST /sessions/:id/finish` is idempotent: an already-finished session returns 200 with `endedAt` untouched | `src/sessions/sessions.service.ts` (`finish`) | `src/sessions/sessions.service.spec.ts`; `test/sessions.e2e-spec.ts` - finish twice, same `endedAt` |
| A client inventing a workout at a time it did not happen | `startedAt`, `endedAt` and `setNumber` are server-assigned and appear on no DTO, so `forbidNonWhitelisted` turns an attempt into a 400 | `src/sessions/dto/` | `test/sessions.e2e-spec.ts` - a body with `setNumber` is a 400 |
| Unbounded or nonsensical set input | Weight 0-1000 kg with at most 2 decimal places, reps 1-100 integer, RPE an explicit list of 1-10 in 0.5 steps, notes <= 500 characters, `ParseUUIDPipe` on every id | `src/sessions/dto/create-set.dto.ts`, `src/sessions/dto/update-set.dto.ts`, `src/sessions/dto/update-session.dto.ts` | `test/sessions.e2e-spec.ts` - nine rejected set bodies and an over-long note |
| Losing history when the plan changes | `splitName` and `splitDayName` are snapshotted onto the session at start and never refreshed, so a renamed or deleted day leaves history readable; the foreign key is `SetNull` rather than `Cascade` | `prisma/schema.prisma`, `src/sessions/sessions.service.ts` (`create`) | `test/sessions.e2e-spec.ts` - delete the day, the session still reports `splitDayName: "Push"` with a null `splitDayId` |
| A half-applied set deletion leaving a duplicate or missing `setNumber` | The delete and the renumbering of the later sets run in one `$transaction`, in **ascending** order so no intermediate state violates `@@unique([sessionId, exerciseId, setNumber])` | `src/sessions/sessions.service.ts` (`removeSet`) | `src/sessions/sessions.service.spec.ts` - asserts the statement order; `test/sessions.e2e-spec.ts` - delete set 2 of 3, the rest become 1, 2 |
| An internal error detail riding along in the new `details` field | `details` is passed through only when a service puts it on a client-error exception explicitly, and never for a 5xx | `src/common/filters/all-exceptions.filter.ts` (`extractDetails`) | `src/common/filters/all-exceptions.filter.spec.ts` |
| SQL injection through the one raw query | `$queryRaw` as a Prisma **tagged template**: every `${}` is a bound parameter and `Prisma.join(ids)` expands to one placeholder per id, so ids are data to Postgres and can never be parsed as SQL. No concatenation, and `$queryRawUnsafe` is never used | `src/exercises/last-performance.service.ts` (`findLatestSessions`) | `src/exercises/last-performance.service.spec.ts` — asserts the user id and the exercise ids appear in the bound values and **nowhere in the statement text** |
| A raw result quietly not matching its TypeScript type | The raw rows are typed explicitly and validated at runtime; a mismatch is a 500, not a malformed response | `src/exercises/last-performance.service.ts` (`parseLatestRows`) | `src/exercises/last-performance.service.spec.ts` — a bad row shape throws |
| Replaying a reused idempotency key to read or overwrite another set | The key lookup is scoped to `session: { userId }`, so no comparison can touch another user’s row; a key that is in use but not the caller’s is one generic `409 Set id already used`, the same message a payload mismatch gets | `src/sessions/sessions.service.ts` (`isReplay`, `addSet`) | `src/sessions/sessions.service.spec.ts`; `test/sessions.e2e-spec.ts` — user A reusing user D’s key gets that exact message |
| A duplicated set from a retry over a dropped connection | Optional client-generated `id` on `POST /sessions/:id/sets`: an identical repeat is a 200 that creates nothing, and the primary key closes the two-retries-at-once race | `src/sessions/sessions.service.ts` (`addSet`), `src/sessions/dto/create-set.dto.ts` | `test/sessions.e2e-spec.ts` — the same set posted twice leaves one row, the second response is 200 |
| Unbounded batch in the last-performance query | `exerciseIds` is 1-20 unique UUIDs, validated before any query; 20 is also the cap on exercises per split day, so it is the real worst case rather than a guess | `src/exercises/dto/last-performance-query.dto.ts` | `src/exercises/dto/last-performance-query.dto.spec.ts`; `test/last-performance.e2e-spec.ts` — 21 ids and a duplicate are both 400 |
| Probing exercise ids through a partial last-performance answer | One invisible id fails the whole request with a 404, so a caller cannot tell "not yours" from "no history" | `src/exercises/exercises.service.ts` (`assertVisible`) | `test/last-performance.e2e-spec.ts` — B asking about A’s custom exercise, alone or inside a valid batch |
| Reading another user's history for one lift | `GET /exercises/:id/history` runs `assertVisible` before the query and then scopes the query itself to `userId`, so an exercise the caller cannot see is a **404** (never 403) and a shared default exercise returns only the caller's own sessions | `src/exercises/exercise-history.service.ts` | `src/exercises/exercise-history.service.spec.ts` - asserts the `where` and that no query runs if the check throws; `test/exercise-history.e2e-spec.ts` - B gets 404 on A's custom exercise, and two users' bench histories never mix |
| An unbounded history page, or a crafted cursor reaching `where` | `limit` is 1-50 (default 20) and `cursor` is the same validated, base64url, `startedAt\|id` token as `GET /sessions` - an unparseable date or a non-UUID id is a 400 before Prisma sees it | `src/exercises/dto/list-exercise-history-query.dto.ts`, `src/sessions/session-select.ts` (`decodeSessionCursor`) | `test/exercise-history.e2e-spec.ts` - limit 0, 51, -1, `abc` and a junk cursor are all 400 |
| A regression merged without the suite running | CI on every push and PR to `main`: `npm ci`, `prisma generate`, build, lint, unit tests on Node 24 | `.github/workflows/backend-ci.yml` | The CI badge in the root README |
| A user unable to delete their account and data | `DELETE /users/me` erases the user and everything they own in one transaction, after re-verifying the password with the hasher. Apple requires in-app deletion for any app offering sign-up | `src/users/users.controller.ts`, `src/users/users.service.ts` (`deleteAccount`) | `src/users/users.service.spec.ts`; `test/users.e2e-spec.ts` - 16 tests incl. another user's data untouched |
| A stolen phone wiping somebody's whole training history | A valid token alone cannot delete: the current password must be re-typed in the body, and a wrong one is a 401 that reaches no database call at all | `src/users/users.service.ts` (`deleteAccount`), `src/users/dto/delete-account.dto.ts` | `src/users/users.service.spec.ts` - asserts `$transaction` is never invoked on a wrong password; `test/users.e2e-spec.ts` - every row still present afterwards |
| Account deletion blocked, or half-done, by the history constraint | Sessions are deleted before the user inside one `$transaction`, so every `SetLog` is gone before the cascade reaches the custom exercises that `SetLog.exercise` `Restrict`s. Either both deletes happen or neither does | `src/users/users.service.ts` | `src/users/users.service.spec.ts` - asserts the two operations and their order; `test/users.e2e-spec.ts` - a user whose session logged sets against their own custom exercise |
| A password-confirmation endpoint used as a password oracle | `DELETE /users/me` carries the same 5/min per-IP `@Throttle` as `/auth/login`. No per-account lockout, deliberately: the route needs a valid signed token, so there is no anonymous guessing surface | `src/users/users.controller.ts`, `src/common/throttle.config.ts` | `test/throttle.e2e-spec.ts` covers the mechanism; the decorator is asserted by inspection |
| Production and development sharing one database | Two separate Supabase projects. `backend/.env` is dev, `backend/.env.production` is prod, and `.gitignore` ignores `.env.*` with `!.env.example` so a new env file is covered before it exists | `.gitignore`, `backend/.env.production` (untracked), `docs/DEPLOY.md` | Manual: `git check-ignore backend/.env.production` |
| A production migration run against the development database by accident | `npm run db:prod:deploy` compares the **Supabase project ref** of `.env.production` against `.env` and refuses if they match, prints the target with the password withheld, and requires the ref to be typed. It refuses to run without a TTY | `backend/scripts/deploy-prod-db.ts` | Manual, and exercised: all three refusal paths run and exit 1 |
| Migrations running on an unpredictable schedule against production | `prisma migrate deploy` is deliberately **not** in the Render build command. A build command re-runs on every retry, redeploy and rollback | `render.yaml` (`buildCommand`), `docs/DEPLOY.md` | Inspection: the build command is `npm ci --include=dev && npm run build` |
| The production signing key leaking from a human's machine | `JWT_SECRET` uses Render's `generateValue: true`: a base64-encoded 256-bit value (44 chars, past the 32-char floor) minted on first deploy, stored encrypted, and never displayed. It is never pasted into a terminal, chat or password manager, and prod tokens cannot be signed with the dev secret | `render.yaml`, `src/config/env.validation.ts` | Manual: the value is not visible in the Render dashboard or any log |
| The production database password reaching git or a shell history | `DATABASE_URL` is `sync: false` - typed into the Render dashboard, never in the repo. `deploy-prod-db.ts` passes credentials through the child process environment, never as a CLI argument, and prints only host/port/database/user/ref | `render.yaml`, `backend/scripts/deploy-prod-db.ts` | Manual: searching the repo for a `postgresql://` literal finds only placeholders |
| Supabase's auto-generated Data API exposing every row | Closed in the database, not just the dashboard, by migration `20261201090000_lock_down_data_api`: RLS enabled with **no policies** on all 8 tables, `REVOKE ALL ... FROM anon, authenticated`, and `ALTER DEFAULT PRIVILEGES ... REVOKE ALL` so future tables inherit nothing. The Data API is also switched off in the dashboard on both projects, but that is a toggle anyone can flip back - the migration is what survives it | `prisma/migrations/20261201090000_lock_down_data_api/migration.sql` | Proven by assuming the roles: SELECT/INSERT/UPDATE/DELETE on `User` as both `anon` and `authenticated` all return `permission denied for table User`, inside a rolled-back transaction |
| The Data API reaching a future sequence or function | Migrations `20261201100000` and `20261201110000` revoke sequence and function privileges in `public` from `anon`, `authenticated` and (for functions) `PUBLIC`, and set default privileges so new sequences and functions created by `postgres` inherit nothing for the two named roles. Matters because PostgREST publishes functions in an exposed schema as callable RPC endpoints, and a `SECURITY DEFINER` function runs as its owner - so an auto-granted helper could read straight past RLS | `prisma/migrations/20261201100000_lock_down_data_api_sequences_functions/migration.sql`, `prisma/migrations/20261201110000_revoke_public_execute_on_functions/migration.sql` | Proven by creating a sequence, a function and a serial table as `postgres` inside a rolled-back transaction and asserting `has_sequence_privilege`/`has_function_privilege`/`has_table_privilege` for both roles |
| The lockdown breaking the application it protects | Prisma connects as `postgres`, which carries the `BYPASSRLS` attribute (verified: `pg_roles.rolbypassrls` is true on both projects), and no table sets `FORCE ROW LEVEL SECURITY`. BYPASSRLS is a stronger guarantee than table ownership, which would stop applying if a table were ever reassigned | `prisma/migrations/20261201090000_lock_down_data_api/migration.sql` (rationale in the header) | The full suite against the locked-down database: 228 unit + 147 e2e green, and `migrate diff` reports no drift |
| A new Supabase project silently re-exposing everything | The production project was measured before use rather than assumed: `pg_default_acl` grants new `postgres`-created tables only `Dxtm` (TRUNCATE/REFERENCES/TRIGGER/MAINTAIN) to `anon`, never SELECT, so Supabase's opt-in default has landed there. The dev project granted full CRUD - the two were genuinely different, and the migration levels them | Audited via `pg_default_acl` and `information_schema.role_table_grants` | Re-runnable: the audit script prints grants, RLS state and schema USAGE per project |
| A broken commit taking the live API down | `autoDeployTrigger: checksPass` - Render deploys only once the branch's GitHub checks are green, and CI runs the build, lint and all unit tests | `render.yaml`, `.github/workflows/backend-ci.yml` | Manual: a failing CI run produces no deploy |
| An unhealthy instance receiving traffic | `healthCheckPath: /health`, which does a real `SELECT 1` and answers 503 when the database is unreachable, so a paused Supabase project fails the deploy instead of shipping an API that 500s on every query | `render.yaml`, `src/health/health.service.ts` | `src/health/health.service.spec.ts`; `test/health.e2e-spec.ts` |
| A deployment that builds but does not work | `npm run smoke -- <baseUrl>` drives register -> me -> 35 seeded exercises -> split -> session -> idempotent set + replay -> finish -> last-performance -> account deletion against the live URL, and exits non-zero on any failure | `backend/scripts/smoke.ts` | Verified: 12/12 against a local production build |

## The mobile client

The API is the security boundary, so nothing below is load-bearing on its own -
a client can be patched. These are the client-side obligations that come with
holding a bearer token on a device.

| Threat | Mitigation | Where | Proof |
|---|---|---|---|
| A stolen or backed-up device yielding a 7-day account token | The JWT is stored with `expo-secure-store`, which is the iOS Keychain (and the Android Keystore): hardware-backed and excluded from plain-text backups. Never AsyncStorage, which is an unencrypted file in the app sandbox - and the test device is jailbroken | `mobile/src/auth/token-store.ts` | Mocked in `mobile/jest.setup.ts`; no plaintext persistence path exists in the app |
| A dead or revoked token leaving the app in a half-signed-in state | One `openapi-fetch` middleware treats any 401 as "the token is gone": it clears the Keychain entry, the in-memory token and the whole query cache, and the router's guard sends the user to login | `mobile/src/api/client.ts`, `mobile/src/auth/auth-context.tsx` | `mobile/src/auth/redirect.test.ts` |
| One user's cached data being shown to the next | `queryClient.clear()` on every sign-out and on every forced 401 sign-out, not just a state reset | `mobile/src/auth/auth-context.tsx` | - |
| A mistyped delete-account password signing the user out instead of failing | `DELETE /users/me` is exempt from the global 401 rule, along with login and register. The backend returns 401 for `'Password is incorrect'`, which is indistinguishable from an expired token at the HTTP level, so the exemption is by route, not by message | `mobile/src/api/client.ts` (`PATHS_EXEMPT_FROM_GLOBAL_401`) | Manual: wrong password on Settings leaves the session intact |
| A borrowed phone erasing every logged workout | Deletion needs the password re-typed behind a two-step confirmation, which is the backend's rule (Task 8) surfaced in the UI. A valid token alone is not enough | `mobile/app/(app)/settings.tsx`, `backend/src/users/users.service.ts` | `backend/test/users.e2e-spec.ts` |
| A secret leaking into the JS bundle | `EXPO_PUBLIC_*` values are inlined into the bundle by Metro, so the convention is enforced by naming: the only such variable is the API base URL. `.env` is gitignored (`.env`, `.env.*`, with `!.env.example`) | `mobile/.gitignore`, `mobile/src/api/config.ts` | - |

## Known limitations

These are real gaps. They are listed because a portfolio project that claims
to be airtight is less believable than one that knows where it is thin.

- **No refresh tokens and no revocation.** Access tokens live for 7 days and
  there is no deny-list, so a stolen token is valid until it expires. Logging
  out is purely client-side. This was a deliberate trade: being signed out
  mid-workout is worse than the exposure, for an app with one user. Refresh
  tokens are a stretch goal in `CLAUDE.md`.
- **`/auth/register` reveals whether an email exists.** A duplicate returns
  409. Login is careful not to leak this, so register undoes some of that
  work. The alternative — always returning 201 and sending a confirmation
  email — needs email infrastructure the project does not have. Accepted
  knowingly; it is the standard trade-off most consumer apps make.
- **The per-IP throttler and the per-account lockout are in-memory.** Both
  are per instance, so two Render instances double the effective allowance,
  and both are wiped by a restart or a redeploy — which hands an attacker a
  clean slate. `LoginAttemptStore` exists as a seam precisely so a Redis
  implementation is a one-line change in `auth.module.ts`.
- **No email verification and no password reset.** Anyone can register under
  an address they do not own, and a forgotten password means a lost account.
  Both need an email provider.
- **The request timeout does not cancel the work.** The interceptor frees the
  client at 10s, but a slow Postgres query keeps running and keeps holding
  its pooled connection. Proper cancellation needs `statement_timeout` on
  the database side.
- **No account lockout notification, and no audit log.** Failed logins are
  logged as warnings and nothing more; there is no record a user could review.
- **Rate limits key on IP.** Behind Render's proxy that means
  `X-Forwarded-For` with **three** trusted hops — `TRUST_PROXY_HOPS`, applied
  only in production. The chain is loopback → Render LB → Cloudflare → client,
  and the socket counts as a hop, so the intuitive "two proxies, so 2" is off
  by one. It was 1 until it was measured, which made `req.ip` resolve to
  Render's internal LB address and put every caller in the world into a single
  bucket; `docs/DEPLOY.md` has the re-measuring procedure for when Render
  changes its architecture, and that is a real maintenance obligation — a
  silently wrong value does not fail any test. Even when correct, a client on
  a shared NAT shares a budget with its neighbours, and IPv6 clients can
  rotate addresses cheaply.
- **Swagger is public in production.** Deliberate — the live docs are this
  project's demo — but it does hand an attacker a complete map of the API.
  `SWAGGER_ENABLED=false` turns it off without a code change.
- **No request signing or certificate pinning on the mobile side**, so a user
  who installs a hostile root CA on their own device can read their own
  traffic. Out of scope.
- **Resource ownership checks are per-feature.** The global guard proves
  *who* you are, not *what* you may touch. Every query is scoped to the
  authenticated user by convention (`CLAUDE.md`), and each resource gets an
  e2e test proving another user gets a 404 — but that is a convention backed
  by tests, not something the framework enforces. Exercises centralise it in
  one `findVisibleOrFail` helper; later resources should do the same.
- **Append positions have a benign race.** `orderIndex` for a new day or
  entry is `max + 1` read in a separate query, so two simultaneous adds can
  land on the same index. There is deliberately no unique constraint on
  (parent, orderIndex) - it would reject a legitimate reorder, which passes
  through states where two rows share an index - so the result is two rows
  sharing a position until the next reorder, not an error.
- **Rep ranges are not constrained in the database.** `targetRepsMin <=
  targetRepsMax` is enforced in the DTO and, for partial PATCHes, in the
  service. A `CHECK` constraint would need raw SQL in a migration, which
  Prisma's schema language cannot express, so a direct SQL write could still
  store an inverted range.
- **"One active session per user" is enforced in the service, not the
  database.** The natural constraint is a *partial* unique index
  (`CREATE UNIQUE INDEX ... ON "WorkoutSession"("userId") WHERE "endedAt" IS
  NULL`), which Prisma's schema language cannot express - adding it by raw SQL
  would then show up as drift on every `migrate diff`. So two `POST /sessions`
  requests arriving within the same few milliseconds can both pass the check
  and create a session. The cost is cosmetic: `GET /sessions/active` and the
  next `POST` both resolve to the newest one, and the stray session is
  discardable. Worth revisiting if the app ever gets offline sync, which would
  make concurrent starts routine rather than accidental.
- **`setNumber` append has the same benign race as `orderIndex`,** but with a
  constraint behind it: the max is read in a separate query, so two
  simultaneous logs of the same lift can compute the same number - and
  `@@unique([sessionId, exerciseId, setNumber])` then rejects one of them,
  which `AllExceptionsFilter` turns into a 409. Losing that race costs one
  retried tap, not a corrupted log.
- **Volume totals are computed in the API, not in Postgres.** `GET /sessions`
  pulls four columns from each session's sets and reduces them in JavaScript.
  That is safe only because a session is capped at 200 sets and a page at 50
  sessions - 10 000 scalar rows worst case. A `SUM(weight * reps) FILTER
  (WHERE NOT "isWarmup")` would be faster but needs `$queryRaw`.
- **Finished sessions stay editable, with no audit trail.** Deliberate -
  correcting a set after the gym is the normal case - but it does mean there is
  no record that a number was changed, and no point after which history is
  frozen.
- **An idempotency key is accepted forever, not within a window.** The key
  *is* the set's primary key rather than a cache entry, so there is no expiry
  and no sweeper - but it also means a client that reuses a key months later
  for a genuinely different set gets a 409 rather than a new row. That is the
  right answer (the key is identity, and reusing one is a client bug), but it
  differs from Stripe's `Idempotency-Key`, which expires after 24 hours.
- **The last-performance query trusts the schema, not the planner.** The
  `DISTINCT ON` query was checked with `EXPLAIN ANALYZE` against Supabase on
  60 finished sessions x 6 exercises x 4 sets (1 440 sets): index scan on
  `SetLog_exerciseId_idx`, no sequential scan over `SetLog`, 2.8 ms. The
  `WorkoutSession` side was a sequential scan only because that table was two
  pages; `WorkoutSession_userId_endedAt_idx` is there for when it is not. No
  index was added. Worth re-running once the database holds other users'
  history, because that is when `SetLog(exerciseId, ...)` selectivity changes.

- **A token outlives the account it belongs to.** `JwtAuthGuard` is stateless
  by design: it checks the signature and `exp` and nothing else. So after
  `DELETE /users/me`, a correctly-signed token still passes the guard. It
  cannot read anything - every query is scoped to the token's user id and
  that user now owns no rows, so lists come back empty - and it cannot write,
  because the user id no longer satisfies the foreign key (P2003 -> 409). But
  it is not a 401, and `/auth/me` returning 401 while `GET /splits` returns
  `200 []` is an inconsistency. Closing it properly means either a user
  existence check on every request (one extra query on every call, on a free
  instance) or a token denylist (state, which the stateless design exists to
  avoid). Pinned by a test in `test/users.e2e-spec.ts` so the behaviour is
  recorded rather than assumed, and worth revisiting with refresh tokens,
  which is the natural place for revocation.
- **Account deletion is immediate and irreversible.** No soft-delete window,
  no export-your-data step, no confirmation email. A user who mistypes their
  way through the flow loses everything, and the Supabase free plan has no
  automated backups to restore from. The password re-prompt is the only
  friction.
- **A function added to `public` later needs one explicit line.** The
  built-in Postgres default that grants `EXECUTE` on every new function to
  PUBLIC cannot be switched off by `ALTER DEFAULT PRIVILEGES` - both the
  `REVOKE EXECUTE` and `REVOKE ALL` forms were tried against the live
  database and changed nothing, because the stored default-ACL row does not
  list PUBLIC and the built-in grant is applied on top of it at creation
  time. So any future migration that creates a function in `public` must
  carry `REVOKE ALL ON FUNCTION public.my_fn(args) FROM PUBLIC;` itself.
  Sequences and tables have no such built-in grant and are fully handled by
  default privileges. There are zero functions in `public` on either project
  today, so nothing is exposed - this is a convention to keep, not an open
  hole.
- **The dashboard half of the lockdown is still unversioned.** The Data API
  toggle is a per-project dashboard setting, so it is invisible in review and
  a future click can flip it back. That no longer exposes data, because the
  grants and RLS now live in a migration - but it is why the migration
  exists rather than the toggle being treated as sufficient. The same
  unversioned-click problem applies to the `DATABASE_URL` pasted into Render.
- **The Security Advisor is not the source of truth here.** Lint
  `0013_rls_disabled_in_public` keys on RLS state in `public`; it does not
  know about grants, and the docs never promise it clears when the Data API
  is disabled. A clean advisor does not prove the door is shut, and a red one
  does not prove it is open. The grants query does.
- **`JWT_SECRET` rotation logs everyone out.** There is no second accepted
  secret, so rotation invalidates every token in circulation at once, with no
  refresh token to recover from it. Documented in `docs/DEPLOY.md` section 8;
  a graceful rotation belongs with refresh tokens.
- **The rate limits are per instance and reset on every deploy.** Already
  true, but deployment makes it concrete: Render redeploys on every green
  push to `main`, and each redeploy wipes the in-memory throttler and the
  login-attempt store, handing an attacker a clean slate. `LoginAttemptStore`
  is a seam so a Redis implementation is a one-line change.
- **The keep-alive workflow is a free-tier workaround, and a fragile one.**
  GitHub disables scheduled workflows in a repository with no pushes for 60
  days, and scheduled runs are best-effort. If both the ping and the pushes
  stop, Supabase pauses and the demo is down until someone clicks Restore.
- **Free instances cold-start, and that is observable.** 15 minutes idle ->
  spin down -> about a minute for the next request. Not a security property,
  but it does mean a timeout is the expected first response rather than a
  signal that something is wrong, which makes real outages harder to spot.
- **Exercise name uniqueness has a race.** The case-insensitive check is a
  `findFirst` followed by an `insert`, so two simultaneous creates can both
  pass it. `@@unique([userId, name])` only catches the exactly-equal case; a
  case-insensitive constraint needs a functional unique index on
  `lower(name)`, which Prisma's schema language cannot express. The cost of
  losing the race is one duplicate row in one user's own list.
- **The mobile client trusts the transport, and nothing more.** There is no
  certificate pinning, no jailbreak or root detection and no app attestation,
  so a user who controls the device can read the token out of their own
  Keychain or point the app at a proxy. That is accepted: the token only ever
  authorises that user's own data, and every query on the server is scoped to
  the authenticated user, so the worst case is a user attacking themselves.
- **Signing out is local only.** There is no server-side logout, because the
  token is stateless and valid until it expires - dropping it from the
  Keychain is the whole of signing out. A token already copied off the device
  survives a sign-out. This is the same gap as "no revocation" above, seen
  from the client.
- **`EXPO_PUBLIC_API_URL` is part of the bundle, not a runtime setting.** A
  development build pointed at a laptop cannot be repointed without rebuilding,
  and conversely a bundle built against a local IP would be useless if shared.
  Only a nuisance today; it would matter if staging and production builds ever
  shipped side by side.
