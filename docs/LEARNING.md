# Learning notes

A study guide for the LiftLog backend, one section per task. Each entry is a
concept in plain English, the Spring Boot equivalent where there is one, the
file(s) to open, and the interview questions it lets you answer.

Paths are relative to `backend/`.

---

## Task 1 — Backend foundation

### Dependency injection and modules

Nest builds an object graph at startup. A `@Module` lists `providers` (things
that can be injected), `controllers` (HTTP entry points), `imports` (other
modules whose exports it wants) and `exports` (what it lends out). A provider
is a singleton by default.

**Spring Boot:** a `@Configuration` class plus `@ComponentScan`, except Nest
makes the boundaries explicit instead of scanning packages. `providers` ≈
`@Bean`/`@Component`, `imports` ≈ importing another configuration, `exports`
is the part Spring has no direct analogue for — Spring beans are global
within the context, Nest's are module-scoped unless exported.

**Files:** `src/app.module.ts`, `src/health/health.module.ts`

**Interview questions:**
- How does DI work in NestJS, and how is it different from Spring's?
- Why is a provider not visible to other modules unless it is exported?

### Configuration and fail-fast validation

`ConfigModule.forRoot({ validate })` runs a `class-validator` schema over the
entire environment at boot. A missing `DATABASE_URL`, or a `JWT_SECRET` under
32 characters, throws before the server listens. Everything then reads values
through `ConfigService`, never `process.env`, so there is one validated source.

**Spring Boot:** `@ConfigurationProperties` with JSR-380 annotations plus
`@Validated` — the same idea, including the "fail at startup, not at the
first request" part.

**Files:** `src/config/env.validation.ts`, `.env.example`

**Interview questions:**
- Why validate configuration at startup instead of where it is used?
- What happens if an env var is missing in production?

### Prisma as the ORM, and the driver adapter

`schema.prisma` is the single source of truth for the data model; `prisma
migrate` turns changes into SQL files, and `prisma generate` produces a typed
client. This project uses the `prisma-client` generator plus
`@prisma/adapter-pg`, so queries go through the `pg` driver rather than
Prisma's own Rust engine. The generated client is gitignored and rebuilt on
install and build.

**Spring Boot:** JPA/Hibernate entities plus Flyway migrations — but
inverted. With JPA the Java classes define the schema and Hibernate can
generate DDL; with Prisma the schema file is authoritative and the types are
generated from it. Prisma is closer to jOOQ in spirit: typed queries, no
lazy-loading proxies, no session/identity map, no `@Transactional` magic.

**Files:** `prisma/schema.prisma`, `prisma.config.ts`,
`src/prisma/prisma.service.ts`

**Interview questions:**
- Why is the generated client not committed?
- Why two connection strings (`DATABASE_URL` on the transaction pooler,
  `DIRECT_URL` on the session pooler)? — Because migrations need a real
  session; the transaction pooler cannot hold one.

### Lifecycle hooks and graceful shutdown

`PrismaService` implements `OnModuleInit`/`OnModuleDestroy` to connect and
disconnect, and `app.enableShutdownHooks()` makes Nest run destroy hooks on
SIGTERM — which is what Render sends on a redeploy. Without it, connections
leak on every deploy.

**Spring Boot:** `@PostConstruct`/`@PreDestroy`, and the shutdown hook
Spring Boot installs by default.

**Files:** `src/prisma/prisma.service.ts`, `src/main.ts`

**Interview questions:**
- What happens to in-flight requests and DB connections on a redeploy?

### A health check that means something

`/health` runs `SELECT 1` and returns 503 if it fails. "The process is alive"
is not the same as "the database is reachable" — a pooled connection can be
dead while Node happily answers.

**Spring Boot:** Actuator's `/actuator/health` with the DataSource indicator;
this is the hand-rolled version of the same idea.

**Files:** `src/health/health.service.ts`, `src/health/health.service.spec.ts`

**Interview questions:**
- What is the difference between liveness and readiness?
- Why 503 rather than 500 when a dependency is down?

---

## Task 2 — Auth

### Password hashing with argon2id

A hash is deliberately slow and memory-hard, so an attacker with the database
cannot test billions of guesses per second. argon2id won the Password Hashing
Competition and resists GPU attacks better than bcrypt because it needs a lot
of memory per guess. It is hidden behind an **abstract class** `PasswordHasher`
used as the DI token, so swapping implementations is one line in the module.

**Spring Boot:** `PasswordEncoder` with `Argon2PasswordEncoder` — the same
interface-plus-binding pattern, which is why the seam looks familiar.

**Files:** `src/auth/hashing/password-hasher.ts`,
`src/auth/hashing/argon2-hasher.ts`, `src/auth/auth.module.ts`

**Interview questions:**
- Why not SHA-256 with a salt?
- What is a work factor, and how do you choose one?
- Why an abstract class rather than an interface as the DI token? — TypeScript
  interfaces vanish at runtime, so they cannot be injection tokens; an
  abstract class survives compilation and doubles as the contract.

### JWT and a hand-rolled guard

A guard is a class with `canActivate()` that runs before the handler and
either returns true or throws. `JwtAuthGuard` is registered with `APP_GUARD`,
which makes it global: **every** route requires a valid bearer token unless it
carries `@Public()`. Secure by default — a new controller is protected before
anyone remembers to protect it.

**Spring Boot:** a `OncePerRequestFilter` in the security filter chain, plus
`SecurityFilterChain` rules. Spring defaults to deny-all when configured that
way; `APP_GUARD` is how you express that in Nest.

**Files:** `src/auth/guards/jwt-auth.guard.ts`,
`src/common/decorators/public.decorator.ts`, `src/auth/auth.module.ts`

**Interview questions:**
- Guard vs interceptor vs middleware vs pipe — what runs when?
- Why is "deny by default, opt out explicitly" safer than the reverse?
- What is in a JWT, and why is the payload readable by anyone?

### Metadata and custom decorators

`@Public()` is `SetMetadata(IS_PUBLIC_KEY, true)`; the guard reads it back
with `Reflector.getAllAndOverride`, which checks the handler first and then
the controller. `@CurrentUser()` is a `createParamDecorator` that pulls the
user the guard attached to the request, so handlers never touch `req`.

**Spring Boot:** a custom annotation read via `HandlerMethod`, or
`@AuthenticationPrincipal` for the parameter case.

**Files:** `src/auth/decorators/current-user.decorator.ts`,
`src/common/decorators/public.decorator.ts`

**Interview questions:**
- How does a guard know about an annotation on the handler?
- Why take the user id from the token rather than the request body?

### Not leaking account existence

Login returns the same 401 for an unknown email and a wrong password. That is
not enough on its own: without a password check an unknown email returns
*faster*, and timing alone is an oracle. So a miss still verifies against a
cached dummy hash.

**Files:** `src/auth/auth.service.ts`, `src/auth/auth.service.spec.ts`

**Interview questions:**
- What is a timing side channel, and how do you close one?
- Register returns 409 on a duplicate — doesn't that undo all of this? (Yes.
  See `docs/SECURITY.md` → Known limitations.)

### Safe response shapes

`userSafeSelect` is an explicit Prisma `select` of the four fields allowed out
of the API. The hash is never *fetched*, as opposed to fetched and then
deleted — so no future refactor can forget the deletion step.

**Spring Boot:** a DTO plus MapStruct, or `@JsonIgnore` on the entity field.
The Prisma approach is stronger: `@JsonIgnore` still loads the value into
memory and anything that bypasses Jackson can expose it.

**Files:** `src/users/user-select.ts`

**Interview questions:**
- Why return a DTO rather than the entity?
- Why is "never select it" better than "strip it before responding"?

---

## Task 3 — Exercises

### Shared rows with no owner, and the visibility rule

`Exercise.userId` is nullable: `null` means "default library", visible to
everyone and editable by nobody. Every read path carries the same `where`
fragment — `OR: [{ userId: null }, { userId }]` — which *is* the authorization
rule. A row that fails it is not forbidden, it is simply absent from the
result, which is why the single-item lookups can return 404 without having to
reason about whether a 403 would leak something.

**Spring Boot:** a `@Query` with `WHERE e.userId IS NULL OR e.userId = :userId`,
or Spring Security's `@PostAuthorize`/`@PreFilter`. The difference is where the
check lives: doing it in the `where` clause means the forbidden row never
loads, so there is nothing to forget to filter afterwards.

**Files:** `src/exercises/exercises.service.ts`, `prisma/schema.prisma`

**Interview questions:**
- How do you model rows that belong to everyone and to nobody?
- Why filter in the query rather than fetch and then check?

### 404 vs 403, and why the difference matters

Another user's exercise → **404**. A default-library exercise → **403**. That
is not inconsistency: a 403 says "this exists and you may not touch it", which
is information. It is only safe to say when the caller already knows the row
exists — and every user can see the whole default library. For a row the
caller should not know about at all, the honest answer is "no such thing".

**Files:** `src/exercises/exercises.service.ts` (`findVisibleOrFail`, `update`,
`remove`), `test/exercises.e2e-spec.ts`

**Interview questions:**
- When is a 403 a security bug?
- You return 404 for another user's resource. How do you keep that from
  becoming a 404 for a *bug* you can never debug? (The request id and the
  warn-level log line from Task 4.)

### Prisma enums, and why not free text

`MuscleGroup` and `Equipment` become real Postgres enum types. The database
rejects an invalid value even if something bypasses the API, `@IsEnum` rejects
it at the edge with a 400, and Swagger renders a dropdown. Free text would let
"Shoulders" and "SHOULDERS" silently split a filter in two.

Worth knowing how Prisma generates them: not as TypeScript `enum`s but as
`const` objects plus a union type (`export const MuscleGroup = {...} as const`).
That is what lets `@IsEnum(MuscleGroup)` work — a TypeScript `type` has no
runtime value to validate against.

**Spring Boot:** a Java `enum` with `@Enumerated(EnumType.STRING)`, plus
Hibernate's enum type or a converter. Same trade-off: a DB-level enum is safer
but every new value is a migration.

**Files:** `prisma/schema.prisma`, `src/exercises/dto/create-exercise.dto.ts`

**Interview questions:**
- Postgres enum vs a lookup table vs a check constraint — what do you give up
  with each? (An enum needs a migration to add a value; a lookup table lets
  users add their own but needs a join.)
- Why can a TypeScript type not be used as a validator?

### Soft delete where history demands it

Deleting an exercise someone has logged sets against would destroy the record
of what they lifted. So `DELETE /exercises/:id` branches:

- any `SetLog` references it → set `archivedAt` **and** delete its
  `SplitDayExercise` rows, in one transaction. It leaves the plan; the history
  keeps it.
- otherwise → hard delete, and the `onDelete: Cascade` on `SplitDayExercise`
  cleans up the plan rows.

Both return 204, because from the client's point of view the exercise is gone
either way. Archived rows are hidden from the list but still readable by id,
because a history screen has to render the name.

The transaction matters: half of this — removed from the plan but still active,
or archived but still scheduled — would be worse than neither.

**Spring Boot:** Hibernate's `@SQLDelete` + `@Where`, or a `deleted` flag with
`@FilterDef`. Prisma has no soft-delete feature, so it is an explicit column
and an explicit filter — more typing, but nothing hidden.

**Files:** `src/exercises/exercises.service.ts` (`remove`),
`prisma/schema.prisma`

**Interview questions:**
- Soft delete vs hard delete — how do you decide?
- Why is `SetLog.exercise` `onDelete: Restrict` rather than `Cascade` or
  `SetNull`? (Cascade would delete the history; SetNull would leave a set with
  no exercise. Restrict makes the database refuse the mistake.)
- What breaks if the archive and the split-day cleanup are not atomic?

### Case-insensitive uniqueness, and a race worth naming

A user must not end up with "Deadlift" and "deadlift" in the same picker, and
must not shadow a default. The check uses Prisma's
`{ equals: name, mode: 'insensitive' }` against the user's own non-archived
rows plus the library.

Be able to explain the hole: this is a read followed by a write, so two
simultaneous creates can both pass. `@@unique([userId, name])` only catches the
byte-identical case. A real fix is a functional unique index on `lower(name)`,
which Prisma's schema language cannot express — it would be raw SQL in a
migration. Accepted for now; the blast radius is one duplicate row in one
user's own list.

**Spring Boot:** the same pattern, and the same race. The usual fix is a DB
unique index on a normalized column plus catching the constraint violation.

**Files:** `src/exercises/exercises.service.ts` (`assertNameAvailable`)

**Interview questions:**
- Why is a uniqueness check in application code not actually a guarantee?
- How would you make this one airtight?

### Enforcing the bound that justifies skipping pagination

`CLAUDE.md` says every list endpoint is paginated unless it is small and
bounded. Exercises claim the exemption — so the bound has to be real:
`MAX_CUSTOM_EXERCISES = 200` non-archived per user, with the 201st returning
409. Without that, "bounded" is a hope, and the exemption is how an endpoint
quietly starts returning ten thousand rows.

Archived exercises deliberately do not count: they are not in the list the cap
exists to bound, and a lifter who has retired lifts over years should not be
locked out of adding new ones.

**Files:** `src/exercises/exercises.service.ts`,
`src/exercises/dto/list-exercises-query.dto.ts`

**Interview questions:**
- When is it acceptable not to paginate?
- How do you keep a "bounded" collection actually bounded?

### Idempotent seeding, and why the ids are hardcoded

The seed has to be safe to run on every deploy. The obvious key is the name,
and the schema even has `@@unique([userId, name])` — but it does not work
here, and the reason is a genuinely good interview answer:

1. In SQL `NULL` is never equal to `NULL`, so a unique index on
   `(userId, name)` does **not** stop two default exercises called "Deadlift".
   Postgres considers those rows distinct.
2. Prisma refuses to `upsert` on a compound unique key containing a nullable
   column, precisely because of (1).

So the stable identity has to be the primary key: 35 UUIDs generated once and
now permanent. They also make the data portable — a `SetLog` created locally
still points at the right exercise after the seed runs on Render.

**Spring Boot:** a Flyway `V__seed.sql` with `INSERT ... ON CONFLICT DO
UPDATE`, or `data.sql`. Same idea; Flyway additionally refuses to re-run a
versioned migration at all.

**Files:** `prisma/seed.ts`, `prisma.config.ts`

**Interview questions:**
- What does idempotent mean for a migration or a seed, and why does it matter?
- Why does `NULL != NULL` break the obvious unique constraint here?
- Why run the seed through `tsx` rather than `ts-node`? (The generated Prisma
  client imports its own files with `.js` specifiers while the files on disk
  are `.ts` — the same mismatch `jest.config.ts` works around with
  `moduleNameMapper`. tsx resolves it; ts-node does not.)

### Mapped types for DTOs

`UpdateExerciseDto extends PartialType(CreateExerciseDto)` re-declares every
property as optional while keeping the validators and the Swagger metadata, so
the name bounds live in exactly one place.

**Spring Boot:** no direct equivalent — you would write a second DTO or use
JSON Merge Patch. Nest's `PartialType`/`PickType`/`OmitType` rewrite the
class's validation metadata at runtime.

**Files:** `src/exercises/dto/update-exercise.dto.ts`

**Interview questions:**
- How do you avoid duplicating validation rules between create and update?

---

## Task 4 — Security and reliability hardening

### Exception filters, and why a central one matters

A filter catches exceptions thrown anywhere in the request — including inside
guards — and writes the response. `AllExceptionsFilter` is `@Catch()` with no
argument, so it catches everything, and it is registered as `APP_FILTER` so
it applies globally. It does three jobs: one response shape for every error,
one place that maps Prisma error codes to HTTP statuses, and one place that
decides a 500 says nothing but "Internal server error" while the real stack
goes to the log.

**Spring Boot:** `@RestControllerAdvice` with `@ExceptionHandler` methods, and
`ErrorAttributes` for the body shape. Same role; Nest's version also covers
guard failures, which in Spring would be handled separately by
`AuthenticationEntryPoint`.

**Files:** `src/common/filters/all-exceptions.filter.ts`,
`src/common/dto/error-response.dto.ts`

**Interview questions:**
- How do you keep stack traces out of API responses without losing them?
- Why map P2002 centrally instead of try/catch in every service?
- Why is the Prisma error matched by *shape* (`code` matching `/^P\d{4}$/`)
  rather than `instanceof`? — The generated client is regenerated on every
  install and is ESM; shape-matching keeps the filter unit-testable with a
  plain object and avoids coupling to Prisma's runtime internals.

### Interceptors and RxJS

An interceptor wraps the handler and can transform what comes back, because
Nest handlers return observables under the hood. `TimeoutInterceptor` pipes
`timeout(10_000)` and converts the resulting `TimeoutError` into a 503. Worth
knowing its limit: unsubscribing frees the *client*, it does not cancel the
query.

**Spring Boot:** a `HandlerInterceptor`, or an AOP `@Around` advice. The RxJS
part has no Spring MVC analogue unless you are in WebFlux, where it is
`Mono.timeout`.

**Files:** `src/common/interceptors/timeout.interceptor.ts`

**Interview questions:**
- Interceptor vs filter — which one sees a successful response?
- Your API returns 503 after 10s. Is the database query cancelled?

### Rate limiting at two levels

`@nestjs/throttler` as `APP_GUARD` gives 100 req/min per IP everywhere;
`@Throttle` tightens that to 5/min on the auth routes and `@SkipThrottle`
exempts `/health`. Per-IP is not enough on its own: a botnet has thousands of
IPs but only needs one email. So a second, per-**account** control counts
failures per email and returns 429 with `Retry-After` after five in fifteen
minutes.

Two design points worth being able to defend:

1. The lockout keys on the attempted email **whether or not the account
   exists**. Locking only real accounts would make the 429 a signal that the
   email is registered.
2. It is a *guard*, not service logic, because a guard has the response
   object (so it can set `Retry-After`) and runs before the handler (so a
   locked account never costs us an argon2 verification).

**Spring Boot:** Bucket4j or Resilience4j's rate limiter, usually as a filter;
the per-account part is normally hand-rolled there too.

**Files:** `src/common/throttle.config.ts`,
`src/auth/lockout/login-attempt-store.ts`,
`src/auth/lockout/memory-login-attempt-store.ts`,
`src/auth/guards/login-lockout.guard.ts`

**Interview questions:**
- Rate limiting per IP vs per account — what does each one stop?
- Why can an in-memory limiter not be trusted once you scale to two
  instances?
- Why does the store prune expired failures on read instead of using a timer?

### HTTP hardening: helmet, body limits, CORS

helmet sets defensive response headers (HSTS, `nosniff`, `X-Frame-Options`, a
CSP) and removes `X-Powered-By`. Swagger UI needs inline scripts to boot, so
the relaxed CSP is scoped to `/api/docs` only — the rest of the API keeps the
strict policy. The JSON body limit is 100kb, roughly a hundred times the
largest DTO, so a huge payload is a 413 rather than parsing work.

The CORS point worth understanding: **CORS is a browser mechanism.** The
browser asks permission before letting page JavaScript read a cross-origin
response. React Native is not a browser, has no origin and sends no
preflight, so the allowlist does nothing to the Expo app. It exists for
Swagger and any future web client. `CORS_ORIGINS` unset means permissive in
development and closed in production, so forgetting it on Render fails safe.

**Spring Boot:** Spring Security's `headers()` DSL, `spring.servlet.multipart`
/ container limits, and `@CrossOrigin` or a `CorsConfigurationSource`.

**Files:** `src/bootstrap.ts`, `src/config/env.validation.ts`

**Interview questions:**
- Does CORS protect your API? (No — it protects *browser users* of other
  sites. Anything that is not a browser ignores it entirely.)
- Why relax the CSP for one route rather than globally?
- Why is `trust proxy` enabled only in production?

### Structured logging, request ids and redaction

`nestjs-pino` wraps `pino-http` as middleware, which is what makes every log
line inside a request carry the same `requestId` without threading it through
every function. Output is pretty and colourised locally, newline-delimited
JSON in production (what a log aggregator wants), and silent under test.

Three details to be able to explain:

- **Request id provenance.** An incoming `X-Request-Id` is reused only if it
  matches `[A-Za-z0-9._:-]{8,128}`; otherwise a UUID is generated. Echoing an
  arbitrary client string back would let a caller inject newlines and forge
  log lines. The id goes in the log, the `X-Request-Id` response header and
  the error body, so a bug report maps to exactly one log line.
- **Redaction.** pino's `redact` replaces values *in the record* before
  serialization — not a post-hoc find-and-replace. Wildcards (`*.password`)
  cover nesting, because the alternative is trusting that nobody ever logs an
  object with a new shape.
- **Narrow serializers.** The `req`/`res` serializers pick only id, method,
  url and status, so bodies are never serialized and cannot leak by accident.

**Spring Boot:** Logback/Log4j2 with a JSON encoder, MDC for the correlation
id (usually populated by a filter), and a masking converter for secrets. pino's
`redact` is the equivalent of a Logback masking pattern, applied earlier.

**Files:** `src/common/logging/logger.config.ts`,
`src/common/logging/request-id.ts`,
`src/common/logging/logger.config.spec.ts`

**Interview questions:**
- How do you correlate a user's bug report with a log line?
- How do you keep secrets out of logs, and how would you prove it?
- Why is MDC/`AsyncLocalStorage` needed at all — why not pass the id as an
  argument?

### Connection pool sizing

`DB_POOL_MAX` (default 5) caps how many Postgres connections the instance
holds. Supabase's pooler limits connections per *project*, so an unbounded
pool starves migrations, the dashboard and any second instance — and the
symptom looks like "the database is down" rather than "we opened too many
connections".

**Spring Boot:** HikariCP's `maximum-pool-size`; same reasoning, same failure
mode.

**Files:** `src/prisma/prisma.service.ts`

**Interview questions:**
- How do you size a connection pool?
- What goes wrong when it is too large?

### Crash handling

`unhandledRejection` and `uncaughtException` are logged through pino and then
the process exits, so the platform restarts it. Swallowing them leaves a
process whose state you no longer understand serving traffic.

**Spring Boot:** an `UncaughtExceptionHandler`, though the JVM's failure modes
differ — a Node process is single-threaded, so one corrupted state is the
whole server.

**Files:** `src/main.ts`

**Interview questions:**
- Why exit rather than keep serving after an uncaught exception?

### Testability as a design constraint

Two decisions from this task are worth calling out, because they are the kind
of thing an interviewer probes:

- **`configureApp()` in `src/bootstrap.ts`.** Helmet, the body limit, CORS and
  Swagger used to live inside `bootstrap()` in `main.ts`, where no test could
  reach them — and the e2e specs each re-declared the `ValidationPipe` to
  approximate production. Now the pipe, filter and interceptor are module
  providers (`APP_PIPE`/`APP_FILTER`/`APP_INTERCEPTOR`) and the Express-level
  setup is one exported function the tests call. The e2e suite exercises the
  real configuration instead of a copy of it.
- **`{ provide: APP_GUARD, useExisting: ThrottlerGuard }`.** With `useClass`
  the only provider token is `APP_GUARD`, which every global guard shares, so
  a test cannot swap out just the throttler. `useExisting` keeps
  `ThrottlerGuard` as a token of its own. That matters: the first version of
  the lockout e2e test passed while proving nothing, because the per-IP
  throttler was answering the sixth login with its own 429.

**Interview questions:**
- How do you test security headers and body size limits?
- How would you notice that a passing test is passing for the wrong reason?

### CI and dependency hygiene

GitHub Actions runs `npm ci`, `prisma generate`, build, lint and unit tests on
Node 24 for every push and PR to `main`, with dummy env values — nothing in CI
touches a real database, and the e2e suite stays a local step because it
needs Supabase. `npm ci` (rather than `npm install`) installs exactly the
lockfile and fails if it disagrees with `package.json`. Dependabot opens
weekly PRs, with minor and patch updates grouped into one.

**Spring Boot:** the same workflow around Maven/Gradle, with `mvn -B verify`
and Dependabot or Renovate.

**Files:** `.github/workflows/backend-ci.yml`, `.github/dependabot.yml`

**Interview questions:**
- `npm ci` vs `npm install` — why does CI use the former?
- Why group minor and patch dependency updates but not majors?

## Task 5 — Splits

### Nested resources, and verifying the whole chain in the query

A split day is only reachable through its split, and an entry only through its
day: `/splits/:splitId/days/:dayId/exercises/:entryId`. That means three
things have to be true before a write — the entry is on that day, the day is
in that split, and the split belongs to the caller — and the tempting way to
check them is to fetch the entry, compare `entry.splitDayId` to `dayId`, fetch
the day, compare its `splitId`, and so on. That version has a bug waiting in
it: every one of those comparisons is an `if` somebody can forget, and a
missing one means "update by id" silently edits a row the caller does not own.

So the chain is expressed as relation filters inside one query instead:

```ts
where: {
  id: entryId,
  splitDayId: dayId,
  splitDay: { splitId, split: { userId } },
}
```

Prisma turns the nested relation filters into joins, so Postgres returns the
row only if the whole chain holds. There is no moment where the row has been
fetched but not yet authorised, and there is no second `if` to forget. The
three helpers at the bottom of `SplitsService` (`assertSplitOrFail`,
`assertDayOrFail`, `assertEntryOrFail`) are the only authorisation code in
the feature.

The failure is always a **404**, never a 403 — the same rule as exercises: a
403 would confirm the id exists. The interesting case is that a real day id of
*your own* split, requested under a different split of yours, is also a 404.
That is not an ownership failure, it is a chain failure, and collapsing both
into "not found" keeps the client contract simple.

**Spring Boot:** the equivalent is a derived query like
`findByIdAndSplitDay_Split_User_Id(...)`, or a `@Query` with the joins spelled
out — the point is identical: put the constraint in the query, not in a
service-layer `if`.

**Files:** `src/splits/splits.service.ts`,
`src/splits/split-days.controller.ts`,
`src/splits/split-day-exercises.controller.ts`

**Interview questions:**
- Why is a nested relation filter safer than fetching and then comparing?
- Why is a mismatched chain a 404 rather than a 400 or a 403?

### Why there is no "replace the whole split" endpoint

The convenient API would have been `PUT /splits/:id` taking the whole tree,
with the server diffing it. The reason it does not exist is in the data model:
`WorkoutSession.splitDayId` is `onDelete: SetNull`, which is what lets history
outlive the plan. A replace-all would delete and re-create the `SplitDay`
rows, and every past session that pointed at "Push A" would quietly have its
link set to null — a plan edit silently damaging history.

So day and entry ids have to be **stable across edits**, and the API is
granular: add a day, rename a day, delete a day, reorder days. `PATCH
/splits/:id` renames the split and nothing else. The cost is more endpoints;
the benefit is that an id, once handed to a client, keeps meaning the same
thing.

That is the general lesson: when plan and history are separate, the plan's
identifiers are part of its contract with history, not an implementation
detail. Task 6 will go one step further and snapshot the day's *name* onto the
session row, so a finished workout can still say "Push A" after the day is
deleted and the link really is null.

**Interview questions:**
- What breaks if `PUT /splits/:id` re-creates the day rows?
- When is a replace-all endpoint actually fine? (When nothing else references
  the children by id.)

### The server owns ordering

Clients never send `orderIndex`. It is not a property on any DTO, so
`forbidNonWhitelisted` turns an attempt into a 400 rather than an ignored
field. New days and entries **append** at `max + 1`, read with an `aggregate`
that returns `_max.orderIndex` and `_count` together — so the append position
and the "is this the 15th day?" limit check are one round trip.

Reordering is a separate endpoint that takes the **full ordered list of ids**
and requires it to be an exact permutation of the children currently there:
no missing, extra or duplicate ids, or 400. Three things fall out of that one
rule:

- The rewrite to `0..n-1` cannot leave a gap or a collision, because every
  position is being written.
- It is an **authorisation** check as much as a validation one. The updates
  run as `update({ where: { id } })`, which on its own would happily write a
  row from someone else's split — but an id that is not in the current child
  set never reaches that line.
- A stale client (one that did not see a day get deleted) gets a clear 400
  instead of writing a half-correct order.

All the rewrites go in one `$transaction`. There is deliberately **no unique
constraint on (parent, orderIndex)**: a reorder passes through intermediate
states where two rows share an index, so the constraint would reject a
perfectly legal reorder unless every statement were ordered by hand or the
constraint were deferred. The schema says so in a comment next to the index.

The accepted cost is a benign race: two simultaneous appends can read the same
`max`. Two rows then share a position until the next reorder — a cosmetic tie
in a sort, not corruption.

**Interview questions:**
- Why does a unique index on (parent, position) fight with reordering?
- Why is "send the whole order" better than "move item X to position 3"?

### Transactions: where they are, and where they are not

Three different levels of atomicity show up in this task, which makes it a
good place to notice that "wrap it in a transaction" is not one decision:

1. **`POST /splits` (the nested create).** One Prisma nested `create` writes
   the split, its days and all their entries. Prisma runs nested writes in a
   single transaction, so no explicit `$transaction` is needed — either the
   whole PPL exists or none of it does. The e2e suite proves it by sending a
   tree whose second day names a nonexistent exercise, then checking that no
   split was created.
2. **Reorder.** An array-form `$transaction` of independent `update` calls.
   The array form (rather than the interactive callback) is right precisely
   because none of the updates needs another's result.
3. **The validation reads.** Deliberately *outside* the transaction: the limit
   counts and the exercise-visibility check are the ones whose failure has to
   become a 409 or a 404, and keeping reads out keeps the write window short.
   The cost is a named race — an exercise archived in the millisecond between
   the check and the insert — whose worst outcome is one plan entry pointing
   at an archived exercise. That is cheaper than holding a transaction open
   across every validation query.

**Spring Boot:** `@Transactional` on the service method is the equivalent of
(2); Prisma's nested write is closer to a JPA cascade on a `@OneToMany` with
`CascadeType.PERSIST`, where the single `save` is what the transaction wraps.

**Interview questions:**
- When does the array form of `$transaction` beat the interactive one?
- Which checks belong inside a transaction, and which are better outside?

### Rep ranges, and where a cross-field rule lives

`targetReps Int` became `targetRepsMin` and `targetRepsMax`. That is a
domain-modelling choice, not a convenience: real programmes are written
"3 × 8–12", and a single number forces the user to lie about what the plan
says. Equal min and max still expresses a fixed target, so nothing was lost —
and because `SplitDayExercise` was empty, the migration could drop and re-add
the column instead of backfilling.

The rule `min <= max` is a **cross-field** rule, and it ended up in two places
for a reason worth being able to defend:

- **A custom class-validator constraint (`@AtLeast('targetRepsMin')`) on the
  DTO.** `POST /splits` can carry a tree of entries three levels deep, and the
  `ValidationPipe` reports every bad range in that tree in one 400, with the
  path to each (`days.1.exercises.1.targetRepsMax`). A service check would
  have to re-walk the tree and would report only the first failure. The
  validator returns `true` when either side is not a number, so it does not
  pile a third confusing error on top of the `@IsInt`/`@Min` errors that have
  already fired.
- **An explicit check in `SplitsService.updateEntry`.** A PATCH may send only
  `targetRepsMin`, and the value it has to be compared against is in the
  database. No DTO can see that, so the service merges the body over the
  stored row and checks the result. `targetRepsMin: 20` against a stored 6–8
  is a 400 even though 20 is a perfectly valid number on its own.

The general shape: **a DTO validates the request, a service validates the
resulting state.** When a rule spans both, it needs both.

**Spring Boot:** the DTO half is a custom `ConstraintValidator`; the service
half is the ordinary business-rule check you would write in the service
anyway.

**Files:** `src/splits/validation/at-least.decorator.ts`,
`src/splits/dto/create-split-day-exercise.dto.ts`,
`src/splits/splits.service.ts`

**Interview questions:**
- Why can't a DTO enforce every invariant on a PATCH?
- Why does `@AtLeast` pass when the other field is a string?

### Bounded lists, and `satisfies` for Prisma selects

The split endpoints skip pagination, and the justification is the same as for
exercises: the lists are bounded *because the service enforces the bound* — 20
splits per user, 14 days per split, 20 exercises per day. `GET /splits`
returns a `dayCount` from a `_count` aggregate rather than the tree, so the
list stays small no matter how big the splits get.

One TypeScript detail worth knowing: the reusable Prisma selects use
`satisfies Prisma.SplitSelect` rather than `as const`. Plain object inference
widens the nested `orderBy: { orderIndex: 'asc' }` to `string`, which Prisma's
`SortOrder` rejects; `as const` keeps the literal but checks nothing about the
shape. `satisfies` keeps the literal type *and* type-checks the object against
the real select, so a renamed column is a compile error in `split-select.ts`
rather than a runtime surprise.

**Files:** `src/splits/split-select.ts`

**Interview questions:**
- `as const` vs `satisfies` — when does each one help?
- What makes a list endpoint genuinely safe to leave unpaginated?

## Task 6 — Sessions

### Snapshots vs references

A `WorkoutSession` points at the `SplitDay` it came from, *and* stores a copy
of that day's name and its split's name. Storing both looks like duplication,
and in a normalised schema it is — deliberately.

The reference answers "what was I supposed to do today": it is live, so an
active session shows the plan as it is right now, and it is nulled out
(`onDelete: SetNull`) if the day is deleted. The snapshot answers "what did I
do on the 12th": it is written once, at start time, and never touched again.
Those are different questions, and only one of them can be answered by a join.

The rule of thumb: **a reference is for the present, a snapshot is for the
past.** Anything a history screen has to render after the source row changes
has to be copied at the time the event happened. Invoices work this way too —
they store the price charged, not a foreign key to a price that moves.

The giveaway that we needed this was already in the Task 5 schema comment: the
foreign key was `SetNull` rather than `Cascade`, so history survived — but it
survived with a hole in it, showing nothing where "Push" should have been.

**Files:** `prisma/schema.prisma` (`WorkoutSession`),
`src/sessions/sessions.service.ts` (`create`),
`test/sessions.e2e-spec.ts` ("history outliving the plan")

**Interview questions:**
- Why keep both `splitDayId` and `splitDayName` on the same row?
- When is denormalisation the correct answer rather than a shortcut?

### Cursor pagination, and why offset is wrong here

Workout history is the first list in this app that really grows, so it is the
first one paginated. It uses a **cursor** (keyset) rather than `offset`.

Offset pagination asks Postgres to find and discard rows:
`ORDER BY "startedAt" DESC OFFSET 200 LIMIT 20` has to walk 220 rows to return
20. The cost grows with the page number — page 50 is slower than page 1, for
the same amount of data returned. Keyset pagination asks a different question:

```sql
WHERE "userId" = $1
  AND ("startedAt" < $2 OR ("startedAt" = $2 AND "id" < $3))
ORDER BY "startedAt" DESC, "id" DESC
LIMIT 21
```

That is an index range scan starting exactly where the last page stopped, so
every page costs the same.

The bigger reason is correctness. This list is newest-first and the user keeps
adding to the front of it: finish a workout between page 1 and page 2 and every
row shifts down by one, so with `OFFSET 20` the client sees the last row of
page 1 again at the top of page 2. A cursor is a *position in the data*, not a
count of rows skipped, so an insert at the front cannot shift it.

Two implementation details that are easy to get wrong:

1. **The tiebreak is not optional.** `startedAt` is not unique — the e2e suite
   creates sessions in the same millisecond — so the cursor carries `id` as
   well, the `ORDER BY` ends in `id DESC`, and the predicate's second branch
   handles the equal-timestamp case. Without that, a row at a page boundary can
   be skipped or repeated.
2. **`take: limit + 1`.** Fetching one extra row is how the endpoint knows
   whether a next page exists, without a second `COUNT(*)` over the whole
   history. The extra row is dropped and `nextCursor` is null exactly when it
   was not there.

The cursor is base64 of `startedAt|id`. The base64 is not security — it decodes
in one line — it is a signal that the token is opaque, so the sort key can
change later without breaking a client that stored one. And because it is
client-supplied input that lands in a `where`, it is validated like any other:
both halves parsed and checked, 400 otherwise.

**Files:** `src/sessions/session-select.ts` (`encodeSessionCursor`,
`decodeSessionCursor`, `cursorWhere`), `src/sessions/sessions.service.ts`
(`list`)

**Interview questions:**
- Why can offset pagination show the same row twice?
- What has to be true of the columns in a cursor?

### Renumbering under a unique constraint

`SetLog` has `@@unique([sessionId, exerciseId, setNumber])` and `setNumber` is
contiguous and 1-based, so deleting set 2 of 3 has to pull set 3 down to 2.

Postgres checks a unique constraint **per statement**, not at the end of the
transaction (it is not `DEFERRABLE`, and Prisma cannot declare it so). So the
order of those updates is a correctness requirement, not a style choice:

- delete 2, then `3 -> 2`: at every point the set `{1, 2}` is unique. Fine.
- try it highest-first on a *shift up* — `2 -> 3` while a row 3 still exists —
  and the statement fails.

Ascending order is what keeps every intermediate state legal here, because each
row moves down into a slot that was vacated a statement earlier. Hence the
single `$transaction` with the delete first and the updates in ascending
`setNumber` order.

This is the same family of problem as the split reorder, solved the opposite
way: there, the fix was to have **no** unique constraint on `(parent,
orderIndex)`, because a reorder genuinely passes through colliding states. Here
the constraint is worth keeping — a duplicate `setNumber` would be a corrupted
log, not a cosmetic glitch — so the writes are ordered to respect it.

**Files:** `src/sessions/sessions.service.ts` (`removeSet`),
`src/sessions/sessions.service.spec.ts` ("renumbers the later sets down by
one, in ascending order")

**Interview questions:**
- Why does the order of updates inside one transaction matter at all?
- When would you drop a unique constraint instead of ordering the writes?

### One canonical unit

Every weight in the API and the database is **kilograms**. There is no `unit`
column and no conversion anywhere on the server.

The alternative — storing the number the user typed plus the unit they typed it
in — means every single read has to convert before it can compare, sum or
chart, and one forgotten conversion silently adds 2.2x to a volume total. Worse,
the bug is invisible in tests written by someone who only uses one unit.

So the conversion lives at exactly one boundary: the mobile app, on display and
on input. The server's job is to be the thing everyone agrees on. `Float`
(Postgres `double precision`) is fine for this because the DTO caps input at two
decimals and these numbers are only summed for display — if they were money,
`Decimal` would be the right call.

The discipline that makes it stick is documentation: the unit is stated in the
Swagger description of every weight field and at the top of both controllers,
because an undocumented canonical unit is just a convention waiting to be
broken.

**Files:** `src/sessions/dto/create-set.dto.ts`,
`src/sessions/sessions.controller.ts`, `prisma/schema.prisma` (`SetLog.weight`)

**Interview questions:**
- Why not store the user's preferred unit alongside the value?
- When would `Decimal` be worth the cost over `Float`?

### Idempotent writes, and what "the same request twice" should mean

`POST /sessions/:id/finish` is not a pure read, but sending it twice has the
same effect as sending it once: the second call returns 200 and leaves
`endedAt` exactly as it was.

That matters because the client is a phone in a gym basement. A request that
times out may well have succeeded, so the app has to be able to retry — and a
naive `endedAt = now()` would rewrite the workout's duration on every retry,
turning a 65-minute session into a 3-second one.

The pattern is: **read the current state, and only write if the state is not
already the desired one.** Not "write and swallow the error" — the check is
what makes the second call cheap and the result predictable. The same idea in
HTTP terms is why `PUT` is idempotent and `POST` usually is not; when a `POST`
*can* be made idempotent, it is worth doing.

Note what cannot be made idempotent *by itself*: `POST /sessions/:id/sets`.
Logging the same set twice is a legitimate thing to do — three sets of 60x8
are three rows — so the server has no way to tell a retry from a real second
set. The distinction is whether a repeat is plausibly a real second event, and
here only the *client* knows. That is exactly what Task 7 added: an optional
client-generated id, which supplies the missing information instead of
guessing at it. See "Idempotency keys" below.

The matching decision on the other side is the 409 from `POST /sessions` while
a session is active. Rather than silently returning the existing session (which
would be a different, sneakier kind of idempotency), it fails loudly and puts
the active session's id in the error body, so the app can ask the user: resume,
or discard?

**Files:** `src/sessions/sessions.service.ts` (`finish`, `create`),
`src/common/filters/all-exceptions.filter.ts` (`extractDetails`)

**Interview questions:**
- Which of our endpoints are idempotent, and why could `POST .../sets` not
  be made idempotent without help from the client?
- Why return a 409 with the active session rather than just returning it?

## Task 7 — "Last time", and idempotency keys

### Idempotency keys: the information the server does not have

Task 6 left `POST /sessions/:id/sets` as the one write that could not be made
idempotent. The reason was not laziness: three sets of 60x8 are three rows, so
when an identical request arrives twice the server genuinely cannot tell "the
response was lost and the app is retrying" from "the lifter did another set".

The missing information exists — the *client* knows which case it is — so the
fix is to let the client say so. It generates a UUID for the set and sends it
as `id`:

- id unused → create the set with it, **201**;
- id already used, in this session, with the same
  `exerciseId`/`weight`/`reps`/`rpe`/`isWarmup` → this is a retry: create
  nothing, return **200** with the current session;
- anything else → **409 Set id already used**.

Three design choices worth being able to defend:

**The key is the row's primary key, not a side table.** The alternative is a
`processed_requests` table mapping key → response, which is what you need when
the key must cover a *multi-row* operation or when the response is not
re-derivable. Here one request writes one row, so the row's own id is the
natural key: no second table, no expiry sweeper, and — crucially — the
uniqueness is enforced by the database rather than by our code.

**Comparing the payload is what makes it safe.** A key that only said "I have
seen this id" would let a buggy client overwrite set 1 with different numbers
and get a 200. So the stored row is compared field by field, with the same
defaults `create` writes (`rpe ?? null`, `isWarmup ?? false`) — otherwise a
retry that omitted `rpe` would look like a different request. A mismatch is a
409, not a silent write.

**The race needed a deliberate exception to a project rule.** CLAUDE.md says
to let Prisma errors bubble to `AllExceptionsFilter`. This is the one place
that catches one, and the comment in the code says why: the "have I seen this
id?" check is a read, so it cannot be atomic with the insert. Two identical
retries can both pass it, and one then loses on the primary key. That loser is
a *successful* retry — but only a second look at the row that won can tell,
and a global filter has no way to do that. So `addSet` catches P2002 on the id
specifically, re-runs the comparison, and answers 200 if it matches.

"On the id specifically" took measuring rather than guessing. `SetLog` has two
unique constraints — the primary key and `(sessionId, exerciseId, setNumber)`
— and the second one is the append race from Task 6, which must keep its own
error. Prisma 7 behind `@prisma/adapter-pg` does **not** populate
`meta.target`; it passes the driver's error through with the index name at
`meta.driverAdapterError.cause.constraint.index`. That shape was captured from
the live database and is what the unit test now uses as its fixture — a test
written against the shape I assumed would have passed while the feature was
broken, which is a good argument for checking fixtures against reality.

Compared with **Stripe's `Idempotency-Key` header**: same idea, three
differences. Ours rides in the body (one less thing for a mobile client to get
right, and it is part of the resource rather than metadata about the request);
it never expires, because it is an identity and not a cache entry, whereas
Stripe's keys age out after 24 hours; and a conflicting reuse is a 409 rather
than Stripe's "same key, different parameters" error, which is the same
decision by another name.

It also sets up **offline sync** (the stretch goal). With client-generated
ids, the app can write sets straight into local SQLite with their *final* ids
and flush the queue later, repeatedly, in any order, with no id reconciliation
and no deduplication pass. That is the real reason to do this now rather than
at Phase 4.

**Files:** `src/sessions/sessions.service.ts` (`addSet`, `isReplay`,
`isSetIdCollision`), `src/sessions/dto/create-set.dto.ts`,
`src/sessions/session-sets.controller.ts`

**Interview questions:**
- Why can the server not deduplicate a repeated set without a client key?
- Why is the key the primary key instead of a separate idempotency table?
- Why is comparing the payload necessary, and what breaks without it?
- Why is catching P2002 justified here when the project rule says not to?

### 201 vs 200, and taking over the status code

A retry must not say "created", because nothing was. The service therefore
returns `{ created, session }` rather than the session alone, and the
controller sets the status itself with `@Res({ passthrough: true })`.

`passthrough` is the part worth understanding. Injecting `@Res()` normally
makes Nest step back entirely: it assumes you will call `response.json()`
yourself, and the returned value is ignored — which silently breaks
interceptors and serialisation. `passthrough: true` says "I only want to touch
the response object, you still handle the body", so the timeout interceptor
and the exception filter keep working exactly as before. `@HttpCode()` is
removed from the handler, because it would override the dynamic status.

**Files:** `src/sessions/session-sets.controller.ts`

**Interview question:** what does `@Res({ passthrough: true })` change, and
what would break without `passthrough`?

### `DISTINCT ON`, and why this is the one place with raw SQL

"Last time" is the *latest row per group* problem: for each of up to 20
exercises, the most recent finished session containing a working set of it.

Postgres has a direct answer:

```sql
SELECT DISTINCT ON (s."exerciseId") ...
  ORDER BY s."exerciseId", w."startedAt" DESC, w."id" DESC
```

`DISTINCT ON (expr)` keeps the **first** row of each group in the given
`ORDER BY` — so the ordering *is* the selection, and the leading `ORDER BY`
column has to be the `DISTINCT ON` expression. One index-ordered pass, one
round trip.

Prisma's query API has neither `DISTINCT ON` nor lateral joins (`distinct` in
Prisma deduplicates *after* fetching, in the client), so the alternatives
were:

1. **N `findFirst` calls** — one round trip per exercise. On a Supabase pooler
   from Render that is 20 x ~30 ms of latency for one screen, and the cost
   grows with the split day. The *round trip count* is what matters here, not
   the complexity of each query.
2. **Fetch every qualifying session and pick in JavaScript** — correct, but
   the transfer is unbounded: a user with three years of history moves
   thousands of rows to answer "what did I bench last Tuesday?".
3. **One `DISTINCT ON`** — a fixed two queries (the winning pairs, then their
   sets) no matter how many exercises are asked about.

So raw SQL here buys an asymptotic improvement, not a micro-optimisation —
which is the bar for giving up Prisma's type safety. And giving it up is real:
the `<LatestSessionRow[]>` type parameter on `$queryRaw` is a *promise to the
compiler*, checked by nothing, so `parseLatestRows` validates the rows at
runtime and a mismatch is a 500. Compare `session-select.ts`, where the same
temptation (a `SUM(...) FILTER (...)` for volume) was declined, because there
the gain was speed on an already-bounded set.

**Injection safety** is the other half. The query is a Prisma **tagged
template**, not a string: every `${}` becomes a bound parameter in a prepared
statement, and `Prisma.join(ids)` expands to one placeholder per id rather
than to text. Values are therefore data to Postgres and can never be parsed as
SQL, whatever they contain. The rule to carry forward: `$queryRaw` with a
tagged template is safe; `$queryRawUnsafe` and any form of string
concatenation are not, and the UUID validation in the DTO is a second layer,
not the reason it is safe.

**The plan, measured rather than assumed.** 60 finished sessions x 6 exercises
x 4 sets (1 440 sets) seeded for a throwaway user on Supabase:

```
Unique  (cost=97.22..100.74 rows=6) (actual time=2.431..2.652 rows=6)
  ->  Sort  (actual time=2.430..2.515 rows=1080)
        Sort Key: s."exerciseId", w."startedAt" DESC, s."sessionId" DESC
        ->  Hash Join  (actual time=0.098..1.186 rows=1080)
              ->  Index Scan using "SetLog_exerciseId_idx" on "SetLog" s
                    Index Cond: ("exerciseId" = ANY (...))
                    Filter: (NOT "isWarmup")
                    Rows Removed by Filter: 360
              ->  Seq Scan on "WorkoutSession" w
                    Filter: (("endedAt" IS NOT NULL) AND ("userId" = ...))
Planning Time: 0.464 ms
Execution Time: 2.762 ms
```

No sequential scan over `SetLog` — it uses the `@@index([exerciseId])` that
has been in the schema since Task 6 — so **no index was added**. The
sequential scan on `WorkoutSession` is the planner being right: that table was
two pages at the time, and reading two pages beats an index lookup.
`WorkoutSession_userId_endedAt_idx` exists for when it is not. The honest
caveat: a nearly empty table makes any plan look good, so this is worth
re-running once there is other users' history to be selective against.

**Files:** `src/exercises/last-performance.service.ts`

**Interview questions:**
- What does `DISTINCT ON` do, and why must its expression lead the `ORDER BY`?
- Why are N+1 *round trips* the problem here rather than N+1 *queries*?
- How is a Prisma tagged template injection-safe, and what would make it
  unsafe?
- Why raw SQL here but not for the volume totals in `GET /sessions`?

### Defining the question before answering it

Most of this task was deciding what "last time" means. Four rules, each of
which changes the number on screen:

- **Finished sessions only** (`endedAt IS NOT NULL`). The session you are
  standing in is not last time; comparing against itself would make the
  progress indicator meaningless.
- **At least one non-warm-up set of that exercise.** A session where you only
  warmed up on bench has no bench performance to compare against, so it is
  skipped and an older session wins.
- **Ordered by `startedAt` desc, tiebreak `id`.** The tiebreak is not optional
  — the e2e suite creates sessions within the same millisecond, and without it
  "latest" would be whatever Postgres felt like returning.
- **All sets come back, warm-ups included and flagged.** The UI dims them; the
  API does not decide for it. But `topSet` ignores them by the *flag* and not
  by the weight — one mislabelled warm-up should not become the headline.

The same separation as everywhere else shows up here too: `assertVisible`
allows **archived** exercises, where `assertUsableInPlan` does not. You must
not *schedule* a lift you have retired, but you must still be able to read its
history. Two rules, two helpers, one visibility predicate underneath.

And the batch endpoint returns one entry per *requested* id, in the requested
order, with `null` for a lift with no history — so the client can zip the
response straight onto its list without a lookup. One invisible id fails the
whole request with a 404 rather than returning `null` for it: otherwise the
difference between "not yours" and "no history" would be an id oracle.

**Files:** `src/exercises/last-performance.service.ts`,
`src/exercises/exercises.service.ts` (`assertVisible`),
`src/exercises/dto/last-performance-query.dto.ts`

**Interview questions:**
- Why does an active session never count as "last time"?
- Why is the `id` tiebreak in the ordering not optional?
- Why may `assertVisible` return archived exercises when `assertUsableInPlan`
  may not?
- Why does one bad id fail the whole batch?

### Route order in Nest, and a small trap

`GET /exercises/last-performance` and `GET /exercises/:id` match the same
path. Nest resolves routes **in declaration order**, so with `:id` first the
batch route is captured by it and `ParseUUIDPipe` rejects the literal string
`last-performance` as a malformed UUID — a 400 on a route that exists.

The fix is one line of ordering, which is also why there is an e2e test
asserting the batch route still answers 200. A static segment that could be
read as a parameter value always goes first.

**Files:** `src/exercises/exercises.controller.ts`,
`test/last-performance.e2e-spec.ts`

**Interview question:** why is `@Get('last-performance')` declared before
`@Get(':id')`, and how would the bug show up?

## Task 8 — Deploying it

### Deleting an account, and why the order of a cascade is your problem

`DELETE /users/me` exists because Apple requires in-app account deletion from
any app that offers sign-up. It turned out to be the most interesting data
modelling problem in the project so far.

The naive implementation is one line: `prisma.user.delete({ where: { id } })`.
Every relation from `User` is `onDelete: Cascade`, so Postgres walks the graph
and removes the splits, the custom exercises and the sessions, and the
sessions take their `SetLog`s with them. Except for one edge:

```prisma
exercise Exercise @relation(fields: [exerciseId], references: [id], onDelete: Restrict)
```

`SetLog.exercise` is `Restrict` on purpose — history must never lose the name
of the lift it was logged against (Task 3). And `Restrict` does not care that
the exercise is only being deleted as part of a cascade. If Postgres happens
to reach the user's custom `Exercise` rows *before* the `SetLog` rows that
reference them, the constraint fires and the whole delete is refused.

The order in which a database applies sibling cascades is not something you
get to specify. So the fix is to stop relying on it:

```ts
await this.prisma.$transaction([
  this.prisma.workoutSession.deleteMany({ where: { userId } }),
  this.prisma.user.delete({ where: { id: userId } }),
]);
```

Deleting the sessions first takes every one of that user's `SetLog`s with
them, so by the time the `User` row goes there is nothing left to reference
the exercises. Two things make this safe:

- **The array form of `$transaction` runs its operations in order, in one
  database transaction.** Either both deletes happen or neither does, so a
  failure halfway cannot leave an account with no history. (The other form,
  `$transaction(async (tx) => ...)`, is for when later queries depend on
  earlier results. Here they do not, so the array form is both shorter and
  cheaper — it is a single round trip.)
- **No other user's `SetLog` can reference this user's custom exercise.** An
  exercise is only attachable if it is visible to the caller, which means
  their own or a default-library one. So clearing *this* user's sessions
  clears every row that could possibly block the cascade. That argument is
  what makes `deleteMany({ where: { userId } })` sufficient rather than
  merely likely to work.

The thing worth internalising: **`onDelete` rules are declarative, but their
interaction is not.** A `Restrict` anywhere in a graph makes every delete that
reaches it order-dependent, and the fix is to do the dependent part yourself,
inside a transaction, instead of hoping.

The e2e test is built to fail if this is ever "simplified" back to one delete:
the user it deletes has a session with sets logged against their own custom
exercise, which is exactly the shape that trips the constraint.

### Re-authentication, and a 401 that is not about the token

The endpoint takes `{ password }` and verifies it again. The reasoning is
worth stating because it is a pattern, not a one-off: **a token proves who you
are, not that you are present.** For a read, or even for editing a set, the
token is enough. For an irreversible action, you want evidence that the person
holding the phone right now knows the password. GitHub does this before you
delete a repository; so does every bank before a transfer.

That produces an unusual shape: a `401` on a request whose token was perfectly
valid. The status is still right — the request was not authorised to do this —
but it means the mobile app cannot treat every 401 as "log out and show the
login screen". It has to distinguish by endpoint.

### A module cycle, and where a shared provider belongs

`UsersService` needed `PasswordHasher` to verify the password. The binding
lived in `AuthModule`:

```ts
{ provide: PasswordHasher, useClass: Argon2Hasher }
```

But `AuthModule` already imports `UsersModule`, so importing `AuthModule` from
`UsersModule` is a circular dependency. Nest can be talked into tolerating one
with `forwardRef()`, and that is almost always the wrong answer: a cycle means
the module boundaries are describing something that is not actually a
hierarchy.

The fix is to notice that hashing does not belong to auth at all. It is a leaf
capability both features use, so it becomes its own module:

```ts
@Module({
  providers: [{ provide: PasswordHasher, useClass: Argon2Hasher }],
  exports: [PasswordHasher],
})
export class HashingModule {}
```

Both `AuthModule` and `UsersModule` import it, neither imports the other, and
the argon2 binding is still exactly one line in exactly one place.

**Spring comparison:** this is the difference between a `@Bean` declared
inside a feature's `@Configuration` and one hoisted into a shared
`@Configuration` that several features `@Import`. In Spring you can get away
with being sloppier, because the default component scan drops every bean into
one application context and there are no module boundaries to violate. Nest's
modules are real encapsulation — a provider is only injectable where it is
exported and imported — which catches the design mistake. That strictness is
the feature.

### `NODE_ENV=production` means two different things

The single most likely first-deploy failure, and a genuinely confusing one.
The build command is:

```
npm ci --include=dev && npm run build
```

Why the flag? Because `NODE_ENV=production` is overloaded:

- **The app** needs it. It is what switches on the CORS allowlist, JSON
  logging instead of pretty-printing, and `trust proxy`.
- **npm** reads the same variable and interprets it as "do not install
  devDependencies".

And everything that *performs* the build is a devDependency: the Nest CLI,
TypeScript, and the Prisma CLI that `npm run build` calls for
`prisma generate`. So with `NODE_ENV=production` set and no flag, the install
succeeds, looks healthy, and the build then dies with `nest: not found`.

`--include=dev` installs them for the build step only; `node dist/main` does
not load any of them at runtime.

The general lesson: an environment variable that both your code and your
tooling read is a variable with two meanings, and they will eventually
disagree.

### Build-time versus run-time, and why migrations are neither

A deploy has two phases with very different properties:

| | Build | Run |
|---|---|---|
| Runs | once per deploy, maybe retried | continuously |
| Has the devDependencies | yes | no |
| Can be re-run without warning | **yes** | n/a |

That last row is why `prisma migrate deploy` is not in `buildCommand`, which
is where a lot of tutorials put it. Render re-runs a build on a retry, a
redeploy and a rollback. A migration that executes on an unpredictable
schedule against production is how data gets lost — and a *rollback* running
a forward migration is a particularly nasty version of it.

So migrations are a third thing: a deliberate, interactive, local act.
`npm run db:prod:deploy` prints its target, refuses if it points at the dev
project, and makes you type the project ref.

### Redirecting the Prisma CLI at another database

`prisma.config.ts` does `import "dotenv/config"` and reads
`env("DIRECT_URL")`, so the CLI always targets `backend/.env`. There is no
`--env-file` flag to point it elsewhere.

The lever is a detail of dotenv worth remembering: **dotenv never overwrites a
variable that is already set.** So the script parses `.env.production` itself
and passes the values into the child process's environment:

```ts
spawnSync('npx prisma migrate deploy', {
  shell: true,
  env: { ...process.env, DIRECT_URL: directUrl, DATABASE_URL: databaseUrl },
});
```

By the time `dotenv/config` runs inside `prisma.config.ts`, both variables are
already populated, loading `.env` is a no-op for them, and
`env("DIRECT_URL")` resolves to production. The child inherits the
redirection; the parent process never has the production credentials in its
own `process.env` at all, because the script uses `dotenv.parse` (which
returns an object) rather than `dotenv.config` (which mutates the
environment).

Two related habits in that script:

- **Secrets go through the environment, never through `argv`.** A command-line
  argument is visible in `ps` output and lands in shell history. An
  environment variable passed to a specific child is not.
- **Identify a database by its identity, not its address.** The task asked for
  a guard that refuses if the prod host matches the dev host. That is wrong
  for Supabase: every project in a region shares one pooler hostname
  (`aws-1-ap-southeast-1.pooler.supabase.com`), so a host check would refuse
  a perfectly good prod project that happens to sit in the same region as dev,
  and refuse it permanently. The **project ref** (in the pooler username,
  `postgres.<ref>`) is the real identity. Finding the right key to compare on
  is most of the work in a guard like this.

### The two poolers, and why migrations need the slow one

Supabase offers the same database on two ports and they are not
interchangeable:

- **6543, the transaction pooler.** Hands a connection back to the pool after
  every statement. Excellent for a web app with many short queries, which is
  why it is `DATABASE_URL`. It cannot hold session-level state — prepared
  statements, advisory locks, `SET` — because the next statement may land on a
  different physical connection.
- **5432, the session pooler.** One connection for the length of the session.
  This is `DIRECT_URL`, used only by the Prisma CLI.

Migrations need the second one, because DDL and the advisory lock Prisma takes
to stop two concurrent migrations are exactly the session-level state the
transaction pooler cannot keep. Pointing migrations at 6543 produces hangs and
confusing errors rather than a clean refusal, so the script warns when
`DIRECT_URL` is not on 5432.

### Infrastructure as code, even for one service

`render.yaml` does nothing a few minutes of clicking could not. It is worth
having for the same reasons migrations live in the repo: the configuration is
reviewable in a diff, it is reproducible if the service is ever recreated, and
the *reasons* can live next to the values as comments. "Why is the build
command like that?" is answered in the file rather than in somebody's memory.

Two fields worth knowing:

- `autoDeployTrigger: checksPass` — deploy only when the branch's CI checks are
  green, rather than on every commit. (It replaces the deprecated
  `autoDeploy: true/false`.) On a single free instance this matters more than
  it sounds: a broken push would otherwise take the live API down for a cold
  start plus a failed health check.
- `generateValue: true` on `JWT_SECRET` — the platform mints a random
  256-bit value, stores it encrypted, and never shows it to anyone. This is
  strictly better than generating one yourself: **a secret that was never
  pasted into a terminal, a chat window or a password manager cannot leak from
  any of them.** The flip side is that it is now unrecoverable, which is fine
  because nothing needs to recover it — rotating means generating a new one.

### What a smoke test is for

There is already an e2e suite: 147 tests, real HTTP, real database. So what
does a 12-step script add?

They answer different questions. **The e2e suite asks "is the logic correct?"
The smoke test asks "is *this URL* serving that logic?"** A passing test suite
is entirely compatible with a deployment that is broken because the build
shipped an old commit, an env var is missing, the migrations did not run, the
seed did not run, or a proxy in front of the app is mangling bodies. Those are
deployment facts, and only a request to the real URL can check them.

Which is why the single most valuable assertion in it is the dullest:

```ts
check(defaults.length === 35, `expected 35 default exercises, found ${defaults.length}`);
```

A fresh production database with migrations applied but no seed returns `0`
there, and every other endpoint still works. Nothing in the unit or e2e suites
can catch that, because they run against a database that was seeded long ago.

Two design points. **Cleanup goes in a `finally`**, so a run that fails at
step 7 still deletes its account and never litters production. And the cleanup
step *is* a test — it exercises `DELETE /users/me`, so the hardest-to-test
endpoint gets covered on every live run.

### Free-tier realities, and documenting them honestly

Two separate dormancy problems, which are easy to conflate:

| | Render free instance | Supabase free project |
|---|---|---|
| Idle before it sleeps | 15 minutes | days |
| Wake-up | automatic, ~1 minute | **manual dashboard click** |

The manual part is what makes the Supabase one worth automating: the API
cannot wake its own database, so a quiet fortnight means the demo is broken
until someone notices. A workflow that pings `/health` every three days is
real database activity (it runs `SELECT 1`), so the pause timer never expires.

The Render cold start is deliberately *not* worked around. Pinging every 10
minutes to fake an always-on instance would be ~4,300 Actions runs a month and
plainly against the spirit of the plan. So it is documented instead — in the
README for visitors, with a 90-second wait in the smoke test, and as a note
that the mobile app needs a generous first-request timeout.

Writing that down as "this is a free-tier workaround, here is what it does not
do, delete it when the project is on a paid plan" is better engineering than
quietly adding a cron job. A workaround nobody records becomes load-bearing
infrastructure nobody understands.

### Knowing what the docs do not say

Two things could not be answered from Render's documentation, and the useful
skill was noticing rather than assuming:

- **Does `.node-version` get read from `rootDir` or from the repo root?** The
  docs only say "the root of your repo". `backend/.node-version` may therefore
  be ignored entirely. Rather than depend on undocumented behaviour, the
  blueprint sets `NODE_VERSION`, which is documented as the highest-precedence
  source, and the ambiguity stops mattering.
- **How many proxy hops sit in front of the app?** Not documented at all —
  and the guess in the code was wrong. This one got its own section below,
  because it was the single most instructive bug of the task.

### `trust proxy`, and an off-by-one that disabled the rate limiter

The code shipped with `app.set('trust proxy', 1)`, written before there was
anything to measure it against. The comment confidently said "Render
terminates TLS and proxies to us, so trust one hop". Measuring it on the live
deployment showed what the app really receives:

```
x-forwarded-for: 143.44.x.x, 172.71.x.x, 10.30.x.x
                 client       Cloudflare   Render LB
socket.remoteAddress: ::1
cf-connecting-ip: 143.44.x.x
req.ip  (with trust proxy = 1):  10.30.253.133
```

Two surprises. Render fronts the app with **Cloudflare**, which its docs never
mention, and it proxies into the container over **loopback**, so the socket
address is `::1`.

The consequence was not subtle. `req.ip` resolved to Render's internal
load-balancer address, which is the same for every request that instance ever
serves — so the per-IP throttler had **one bucket for the entire internet**.
The 100/min global limit and the 5/min auth limit were still being enforced,
just collectively: one noisy caller could lock out every user, and no
individual caller was limited at all. A rate limiter that is silently global
is arguably worse than none, because it looks like protection.

**Why the fix is 3, not 2.** The intuitive count is "Cloudflare and Render,
so two proxies, so 2". That is off by one. Express delegates to `proxy-addr`,
which builds its candidate list as `[socket, ...XFF reversed]` and walks from
the near end, returning the first address it does not trust:

```
[0] ::1            loopback  ← the socket counts as a hop
[1] 10.30.x.x      Render LB
[2] 172.71.x.x     Cloudflare
[3] client         what we actually want
```

`n=1` returns index 1 (Render's LB — the bug). `n=2` returns index 2,
Cloudflare's edge: still a shared address, just shared with a different set
of strangers, and it would have *looked* plausible in a casual check because
it is a public IP in roughly the right country. `n=3` returns the client.

**Why a bigger number is not "safer".** It is tempting to set `trust proxy:
true` and be done. That makes Express take the leftmost `X-Forwarded-For`
entry — which is whatever the *client* sent, because each proxy appends
rather than replaces. A client could then send `X-Forwarded-For: 1.2.3.4`,
get its own private rate-limit bucket, and change it whenever the bucket ran
out. Too high is a vulnerability; too low is merely a malfunction. 3 is
spoof-resistant precisely because a forged entry lands further left than
index 3 and is never selected.

**The general lesson.** `trust proxy` is the boundary between data the
platform asserts and data the client asserts, and it is expressed as a bare
integer with no type safety and no error when it is wrong. Nothing fails
loudly; the rate limiter just quietly stops being per-client. Three habits
follow:

1. **Measure it on the real deployment.** It cannot be derived from docs
   (Render's say nothing), from the framework, or from reasoning — only from
   what arrives at the socket. A throwaway endpoint reporting `req.ip`,
   `req.ips` and the raw headers answers it in one request, and is deleted
   immediately afterwards.
2. **Verify the behaviour, not just the number.** The number being 3 is a
   claim; "the sixth login from one machine is a 429 and a different client is
   unaffected, and a forged `X-Forwarded-For` does not win a fresh bucket" is
   evidence.
3. **Put it in the environment.** The value describes the platform, not the
   code, so `TRUST_PROXY_HOPS` means a future Render architecture change is a
   dashboard edit and a restart instead of a release — with the measured
   default still in the code so a missing variable cannot silently reintroduce
   the bug.

---

## Task 9a — Expo foundation and auth

> First mobile task. Paths in this section are relative to `mobile/`, not
> `backend/`.

### Expo and Expo Go, and what decides the SDK version

**Expo** is a managed layer over React Native: a curated set of native modules
(camera, Keychain, SQLite) with one JS API each, a bundler config that works
out of the box, and a build service. **Expo Go** is a pre-built host app from
the App Store that already contains those native modules, so a JS bundle can
be loaded into it over Wi-Fi and run on a real phone with no Xcode and no
Mac. That is the entire reason this project can be developed on Windows.

The trade is that Expo Go contains *one* fixed set of native modules — the one
matching its SDK version. So two constraints bite:

1. **The app's SDK must match the installed Expo Go's SDK.** Not "a supported
   SDK" — *the* one. There is one Expo Go on the App Store, so the project's
   SDK is decided by Apple's current listing, not by us. It is SDK 58 today.
2. **Only libraries already inside Expo Go can be used.** Adding a library
   with its own native code (not just JS) means Expo Go can no longer run the
   app, and the workflow changes to a *development build* — a custom Expo Go,
   compiled with that module included, sideloaded as an IPA. Everything in
   this task is Expo Go compatible; `expo-doctor` in CI is what notices when
   that stops being true.

Verifying it, concretely: `node -e "require('expo/package.json').version"`
reports 58.1.0, and `npx expo-doctor` passes its "packages match versions
required by installed Expo SDK" check, which is the one that catches a
sibling package (react-native, jest-expo, babel-preset-expo, eslint-config-expo)
drifting off the SDK matrix.

The device floor is a *separate* constraint, and it is the one with a deadline:
SDK 56 raised the minimum to **iOS 16.4**, and the iPhone X is permanently on
16.7.16. A margin of 0.3. The day an SDK requires iOS 17, Expo Go on this phone
is finished and the only route left is a development build.

> **This section originally said the App Store capped at SDK 54, and the app
> was built on 54 because of it.** It did not, or no longer did: Expo Go on the
> phone was 58, and the project would not open. See "The SDK 54 to 58 upgrade"
> at the end of this section — the lesson there is the most useful thing in it.

**Spring Boot parallel.** Expo's SDK version is a BOM. `npx expo install X`
is `spring-boot-starter`-style curation: it picks the version of X that the
rest of the SDK was tested against, instead of the newest. Plain `npm install`
is `mvn dependency` with no dependency management section — and it is how two
copies of `expo-font` ended up in the tree during this task, one at 14 (SDK
54's) and one at 58 (newest), because `@expo/vector-icons` has it as a peer
and npm resolved it on its own.

### expo-router: file-based routing, and route groups

`expo-router` is Next.js's app router for React Native. A file in `app/` *is*
a route: `app/(auth)/login.tsx` is `/login`. A folder in parentheses is a
**group**: it shares a layout and organises files but adds nothing to the URL,
so `app/(app)/index.tsx` is `/`, not `/app`.

Groups are what make a signed-out shell and a signed-in shell coexist:

```
app/_layout.tsx        providers + the auth guard, wrapping everything
app/(auth)/_layout.tsx a plain Stack: login, register
app/(app)/_layout.tsx  a Tabs bar: home, settings
```

`_layout.tsx` is `layout.tsx` in Next terms — the shell its folder's routes
render inside, and the only place app-wide providers can go.

**Web React comparison.** In React Router you would write a `<ProtectedRoute>`
wrapper component. Here the guard lives in the root layout and reads
`useSegments()`, which returns the current route as its segments *including*
the group names: `['(auth)', 'login']`. The decision itself was pulled out
into `src/auth/redirect.ts` as a pure function:

```ts
resolveRedirect('signedOut', ['(app)', 'settings'])  // '/login'
resolveRedirect('signedIn',  ['(auth)', 'login'])    // '/'
resolveRedirect('loading',   anything)               // null
```

Pure, so it is unit tested with no renderer and no navigation mock — the same
reason the backend's logic lives in services rather than controllers. One of
its tests asserts *idempotence*: applying the result again returns null. A
redirect loop on a phone does not throw, it just freezes.

### "No flash of the wrong screen"

Three things must finish before the app knows what to render: read the
Keychain, ping `/health`, call `/auth/me`. Until then the native splash screen
stays up (`SplashScreen.preventAutoHideAsync()` at module scope in
`src/splash.ts`, before React mounts) and `RootNavigator` returns `null`
rather than a navigator. There is nothing on screen to flash. The splash comes
down from exactly two places, whichever gets there first, hence the idempotent
`hideSplashOnce()`.

### expo-secure-store, and why not AsyncStorage

AsyncStorage is React Native's `localStorage`: an unencrypted file in the app
sandbox. `expo-secure-store` is the iOS **Keychain** (and the Android
Keystore): hardware-backed, and excluded from plain-text backups. The thing
being stored is a 7-day bearer token for the whole account, and the test
device is jailbroken, so a readable file is not a hypothetical.

The web has no real equivalent. The closest idea is an `httpOnly` cookie,
where the browser holds the credential and JS never sees it — the difference
being that here the app *does* hold it and has to attach it by hand.

`src/auth/token-store.ts` swallows read and delete failures on purpose: a
missing token and an unreadable one both lead to the login screen, and signing
out must never fail because a key was already gone.

### Generated API types: the contract as a build artifact

`openapi-typescript` turns the backend's OpenAPI document into a `paths` type;
`openapi-fetch` is a ~5kB wrapper over `fetch` that takes that type and makes
the URL, path params, body and response all type-checked. Mistyping a route or
reading a field the server does not return is a compile error.

```powershell
npm run gen:api                             # live API
npm run gen:api -- http://localhost:3000    # local backend
```

Nest serves the document next to Swagger UI: `SwaggerModule.setup('api/docs')`
also mounts **`/api/docs-json`**. That path is not separately configurable,
which is why `scripts/gen-api.mjs` hard-codes it.

The generated file is **committed**. Two reasons, both about diffs: the app
builds on a fresh clone with no network and no backend, and a change to the
API contract shows up as a reviewable diff in the mobile repo instead of as a
runtime surprise.

**This immediately found a real backend bug.** `@ApiProperty({ nullable: true })`
with no `type:` makes `@nestjs/swagger` fall back to `type: object`, so eleven
nullable response fields were documented as freeform objects. Swagger UI shows
that without complaint; `openapi-typescript` turns it into
`Record<string, never> | null`, which would have made `endedAt`,
`durationSeconds`, `splitName`, `splitDayName`, `splitDayId`, `notes`,
`nextCursor` and `rpe` unusable. Fixed in the backend first, in its own
commit.

**The general lesson:** documentation nobody machine-reads is documentation
nobody checks. Generating a client is a test of the spec. The same is true of
Spring's `springdoc-openapi` — the annotation compiles whether or not it says
anything useful.

### One error type for every failure

`src/api/errors.ts` is the most-tested file in the app, because every failure
the user ever sees goes through it. The backend's `AllExceptionsFilter`
guarantees one body shape for every error, which makes this possible:

```
{ statusCode, error, message, path, timestamp, requestId, details? }
```

`ApiError` normalises three cases into one:

| Case | `kind` | `statusCode` |
|---|---|---|
| the server answered 4xx/5xx | `http` | the real status |
| the request never arrived | `network` | 0 |
| given up on before an answer | `timeout` | 0 |

Details worth knowing:

- `message` is a string, **or an array** for a validation 400. Both are
  handled: the array is kept in `fieldMessages` and joined for display.
- `parseErrorBody` is deliberately *total*. Render's load balancer answers
  with HTML when the instance is down, so "the body is the standard shape" is
  an assumption that will be violated in production.
- **`Retry-After` may be seconds or an HTTP date** (RFC 9110). The backend's
  lockout sends seconds; a proxy is free to send a date. Both are parsed, and
  `formatRetryAfter` rounds minutes **up** — telling someone to wait 14
  minutes when it is 14m40s earns them a second lockout.
- `requestId` is surfaced in the UI on a 5xx only. It is the one string that
  finds the request in the backend's pino logs.

`openapi-fetch` never throws for an HTTP error — it returns `{ data, error }`,
Go style — but lets a network failure reject. `call()` in `src/api/client.ts`
funnels both through `ApiError`, so every caller and TanStack Query see
exactly one failure type.

### The 401 rule, and the exemption that matters

Any 401 means the token is dead: drop it, clear the query cache, go to login.
That lives in an `openapi-fetch` middleware rather than in each call site.

Three routes are **exempt**, in `PATHS_EXEMPT_FROM_GLOBAL_401`:

- `/auth/login` and `/auth/register` — a 401 there is bad credentials, and
  there is no session to lose.
- **`DELETE /users/me`** — it 401s when the re-typed password is wrong
  (`users.service.ts`: `'Password is incorrect'`). Without the exemption,
  fat-fingering the confirmation would sign you out. Found by reading the
  backend rather than by testing, which is the argument for having written it.

The token lives in a module variable, not React state: the client is not a
component and must not re-render to pick up a new token. The sign-out callback
is *injected* (`setUnauthorizedHandler`) so the provider imports the client
and never the reverse — the same require-cycle discipline that made
`HashingModule` its own module in Task 8.

### TanStack Query: why server state is not `useState` or Context

Data the server owns is not this app's state, it is a **cache of someone
else's state**. `useState` means hand-writing five things every time: loading
and error flags, staleness, de-duplicating the same request from two screens,
invalidating after a mutation, and refetching on foreground. Context is not
better — it solves *sharing*, not *freshness*, and every consumer re-renders
on every change.

TanStack Query keeps a keyed cache outside React. A component declares what it
needs and reads `data` / `isPending` / `error`. Same library as on the web;
only the environment signals have to be wired up, because React Native has no
`window`:

```ts
AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
```

The two defaults that are decisions rather than taste:

- **Queries retry, mutations never.** GETs are idempotent, and the retry
  predicate only retries what could plausibly work — network, timeout, 429,
  5xx — because retrying a 404 just makes the user wait three times as long
  for the same answer. A POST that times out *may have succeeded*; a blind
  retry would log the set twice. Task 7's client-generated set ids exist so
  that retrying can be made safe **explicitly, per endpoint**, which is not
  the same as a global default.
- **`queryClient.clear()` on sign-out.** One user's cached exercises must
  never be visible to the next.

Client state — form fields, which tab is open — still belongs in `useState`.
The dividing question is "does the server own it".

### The cold-start screen

The API is on Render's free tier: it spins down after 15 minutes idle and
takes about a minute to wake. Without handling, the first launch of the day
looks like a broken app — the login button does nothing for 60 seconds, then
works.

`ServerGate` pings `/health` (the only unauthenticated, un-throttled route)
with a 90-second timeout and three outcomes: fast answer → render the app and
never show anything; slow → a calm panel naming the cause; failure → the error
and a Retry button.

The detail that makes it not annoying is the **1.5-second grace period**. A
warm server answers in well under that, so the panel never flashes on a normal
launch. A spinner that appears for 200ms is worse than no spinner.

**The general lesson:** naming a cost turns a bug report into a known
limitation. "Free hosting sleeps when idle" is a sentence; a 60-second dead
button is not.

### Mirroring validation on the client

`src/auth/validation.ts` re-states the DTO rules — email `@MaxLength(254)`,
password 8–72 on register, name 50. Not for security: the server validates
again and is the only thing that decides. It is to avoid paying a round trip
to Singapore for a typo.

The subtle part is copied deliberately: **login validation is looser than
register validation**. `LoginDto` has no `@MinLength`, because rejecting a
7-character login would leak that the stored password is longer, and would
lock out anyone whose password predates a rule change. The client mirrors
that, and the test says why.

### iPhone X specifics

- **Safe areas.** `SafeAreaView` from `react-native-safe-area-context` (not
  the one in `react-native`, which only insets the top, and only on iOS). Without
  it a title sits under the notch and a button sits under the home indicator,
  where it is not just ugly but untappable.
- **44pt tap targets**, per Apple's HIG — and about what a thumb between sets
  needs. It is a theme constant, so it is not re-decided per component.
- **`KeyboardAvoidingView` behaviour differs by platform**: `padding` on iOS,
  which slides the view; `height` on Android, which already resizes the window,
  so `padding` double-counts.
- **Autofill props are not decoration.** `autoComplete`, `textContentType`,
  `keyboardType` and `autoCapitalize` are the difference between iOS offering
  a saved password and the user typing an email with a capital first letter.
  `newPassword` on register is what makes iOS offer to *generate* one.

### Account deletion is a shipping requirement

App Store Review Guideline 5.1.1(v): an app that creates accounts must offer
deletion in-app. That is why `DELETE /users/me` exists (Task 8) and why
Settings has a danger zone. The flow is two-step — native confirm dialog, then
a password panel — because there is no undo: the backend deletes sessions and
the user row in one `$transaction`.

`Alert.prompt` was not used: it is iOS-only, and the Android test pass is Task
9d's problem but should not be made harder here.

### Things that bit, worth remembering

- **`babel.config.js` is required for Jest, not for Metro.** Metro applies
  `babel-preset-expo` on its own, so `expo start` works without it, and the
  Expo template ships no such file. Jest has no such default, and dies on
  the Flow annotations in `react-native/jest/setup.js` with a confusing
  `SyntaxError: Unexpected token, expected ","`. `babel-preset-expo` also has
  to be an explicit devDependency.
- **`jest-expo` not `jest-expo/ios` runs every suite once per platform**,
  including web. There is no web target here, so the preset is pinned to iOS.
  (`platforms` in app.json is now explicitly `["ios", "android"]` for the same
  reason.)
- **npm installs optional peer dependencies.** `expo-router` lists `react-dom`
  as optional; removing it from the template let npm float to the newest, which
  demanded a newer `react` than the SDK pins, and the install failed with
  `ERESOLVE`. It is pinned to the SDK's own react version instead (`19.3.0` on
  SDK 58).
- **`npx expo export` is the cheapest "does it actually run" check on CI.** It
  catches what `tsc` cannot: a module Metro resolves differently, a missing
  asset, an uninstalled plugin. It is in `mobile-ci.yml` alongside
  `expo-doctor`, which is the actual guard on the SDK version.
- `npm audit` reports high-severity findings in the Expo toolchain's
  transitive dependencies (`image-size`, `decode-uri-component`). They are
  build-time Metro dependencies, not code shipped in the bundle, and
  `npm audit fix --force` would break the SDK pin. Left alone, deliberately.

### Interview questions this answers

- Why not store a JWT in AsyncStorage?
- What is the difference between client state and server state, and why does
  that change which tool you reach for?
- Why would you generate API types instead of hand-writing them, and what does
  that catch that tests do not?
- How do you prevent a flash of the wrong screen during an async auth check?
- Why retry a GET but never a POST?
- `Retry-After`: what are its two formats, and which way do you round?
- How does file-based routing express authorisation, and how do you test a
  redirect guard without a renderer?
- Why is "which Expo SDK should this app use" not a decision you get to make,
  and what is the one command that answers it?

---

### The SDK 54 to 58 upgrade

This is the part worth re-reading, because the mistake was not technical.

**What went wrong.** The project was pinned to SDK 54 on the stated premise
that the App Store's Expo Go stopped there. Expo Go on the phone was **58**, so
the first real attempt to run the app failed instantly:

```
the installed Expo Go is for SDK 58.0.0, the project uses SDK 54
```

The premise had either always been wrong or had expired — Expo's own changelog
for SDK 58 says Expo Go for it was "released within a few weeks" of October
2026, which by December had happened. Either way the failure mode is the same.

**The lesson.** A fact about someone else's release schedule is not a project
decision, and it goes stale without telling you. The cheap check existed the
whole time: `npx expo start` and read what Expo Go says. One command would have
caught it before a line of code was written. Anything of the form "platform X
currently supports Y" belongs behind a command that re-derives it, not in a
document that asserts it.

The *rule* that replaced it is better because it is self-checking: "the SDK
must match the Expo Go on the phone." It names how to find the answer rather
than recording an answer.

**How the upgrade was done.** Not by editing version numbers:

```powershell
npx expo install expo@^58.0.0 --fix
npx expo-doctor@latest
```

`--fix` resolves the whole matrix at once — expo, react, react-native, every
`expo-*` module, `jest-expo`, `babel-preset-expo`, `eslint-config-expo`,
TypeScript — which is exactly the thing that cannot be done by hand. Four SDKs
were jumped, so the migration guides for 55, 56, 57 and 58 all had to be read,
not only the newest.

It did not go cleanly: the first `--fix` upgraded `dependencies`, then died on
a stale nested module (`@expo/require-utils`) before touching
`devDependencies`, leaving `jest-expo@54` next to `expo@58`. The fix is
unglamorous and worth remembering — delete `node_modules` and
`package-lock.json`, `npm install`, re-run `npx expo install --fix`.

**What actually changed, and what each one teaches.**

| Change | Why |
|---|---|
| React 19.1 → 19.3, RN 0.81 → 0.88, TS 5.9 → 6.0.3, Jest 29 → 30 | All chosen by `--fix`. The earlier note that Jest was "held at 29 to match jest-expo 54" was only ever true *of SDK 54*. |
| `newArchEnabled` and `android.edgeToEdgeEnabled` removed from app.json | SDK 55 deleted both from the schema: the Legacy Architecture is gone, and edge-to-edge is mandatory on Android 16+. Options disappear when they stop being choices. |
| `@react-navigation/*` dropped | SDK 56 cut expo-router's dependency on react-navigation. Nothing imported it directly, so it was three packages of dead weight — and mixing both navigation cores is unsupported. |
| `types: ["jest", "node"]` added to tsconfig | TypeScript 6 stopped auto-including everything in `node_modules/@types`. Suddenly `describe`, `it` and `process.env` were all type errors. |
| tsconfig `exclude` restated | A local `exclude` *replaces* the inherited one rather than extending it — so `expo/tsconfig.base`'s entries had to be written out again. Worth knowing generally about `extends`. |
| Tab icons take their colour from `focused` | RN 0.88 widened `ColorValue` to `string \| number \| NativeColorValue \| null`, which `@expo/vector-icons` will not take. Rather than cast a union we do not want, the icons read the theme directly — the app already knows its own colours. |

**The two lint errors that were real bugs.** React 19.3's hooks rules are
errors, not warnings, and both findings were correct:

1. *"Cannot access refs during render"* — `auth-context.tsx` assigned
   `clearSessionRef.current` in the render body. With the React Compiler
   enabled (it is, in app.json), a render can be discarded; the ref write would
   not be. Fixed by moving it into an effect.
2. *"Calling setState synchronously within an effect"* — `useServerWakeup`
   reset three state variables at the top of its effect. Fixed by not having
   state to reset: `attempt` is now the single source of truth and `checking`
   is **derived** by comparing an outcome's attempt against the current one.
   Shorter, and a stale result became impossible rather than unlikely.

Neither was fixed by disabling a rule. Both files are better than before,
which is the usual outcome when a linter and your instincts disagree about
React.

**The silent one, and how it was found.** SDK 56 made `expo/fetch` the global
`fetch`. The client's timeout wrapper had two dependencies on fetch behaviour
that no test and no type could check:

- that `fetch(request, { signal })` keeps the Request's url, method, headers
  and body while taking the signal from the init;
- that an abort arrives as an error named `AbortError`.

The first is fine — `expo/build/winter/fetch/fetch.js` reads `init.signal` and
falls back to the Request for everything else, so the bearer header and JSON
body survive. **The second was wrong.** Expo wraps an abort in a `FetchError`,
a plain `Error` subclass that never sets `name`, so `name === 'AbortError'` is
false and every timeout would have been reported to the user as "could not
reach the server".

The fix is a better design than the thing it replaced: stop *inferring*. The
wrapper owns the `AbortController`, so it knows perfectly well whether it
aborted the request, and now says so by throwing its own `TimeoutError`. The
`AbortError` check stays as a second route, because an abort landing while the
response body is read surfaces from the stream and never passes through that
`catch` at all.

**The general lesson:** this was found by *reading the dependency's source*,
because it was the one behaviour a green test suite could not vouch for. When
a library swap changes something that is only observable at runtime on a
device, the choices are to read the code or to ship a guess. And when you catch
yourself recognising a condition by the shape of an error string, look for
whoever actually knows the answer and have them say it instead.

**Verification after the upgrade:** typecheck clean, lint clean, 45/45 tests,
`expo export --platform ios` bundles, `expo-doctor` 20/20. None of which proves
it runs on the phone — that is the next step, and the whole reason the upgrade
happened.


## Debugging "could not reach the server" on a POST

The first run on the phone after the SDK 58 upgrade got past the cold-start
gate — so `GET /health` worked — but `POST /auth/register` reported "could not
reach the server". That sentence is our own catch-all for *every* network
failure, which makes it useless as evidence. The work split into two parts:
eliminating hypotheses, and building an instrument.

**Three hypotheses, eliminated with evidence rather than argument.**

1. *A leftover localhost or LAN base URL from when the API types were
   generated.* Ruled out: there is no `mobile/.env` at all, so
   `EXPO_PUBLIC_API_URL` is unset and `config.ts` falls back to the Render URL.
2. *The JSON body or the headers lost in `fetch(request, { signal })`.* This
   was the strongest suspect, because the timeout wrapper re-uses the `Request`
   that openapi-fetch built and attaches only a signal — and a POST that
   arrives with no body is indistinguishable, from the user's side, from a
   request the OS refused to send. Disproven by reading openapi-fetch 0.14.1
   (it calls `fetch(request, undefined)` on a `globalThis.Request`) and then by
   `src/api/client.test.ts`, which drives the real path with a substituted
   global `fetch` and asserts the method, the content-type, the bearer header
   and the serialized body all survive the merge.
3. *Expo's fetch mishandling a real `Headers` instance* — plausible because
   `/health` passes a plain object and the client passes `Headers`. Disproven
   by reading `normalizeHeadersInit` in
   `expo/build/winter/fetch/RequestUtils.js`, which handles
   `headers instanceof Headers` explicitly.

**The instrument: `src/api/dev-log.ts`.** The reason a log line was needed at
all, rather than a hunch, is that `JSON.stringify(new Error('x'))` is `"{}"` —
`Error`'s fields are not enumerable. A log that prints `{}` proves only that
something happened. `describeThrown` therefore reads the fields by name, walks
the `cause` chain (cycle-safe, depth-capped), and records
`constructor.name` *as well as* `name`, because Expo's `FetchError` leaves
`name` as the useless `'Error'` and the constructor is the only thing that says
which fetch implementation rejected. Everything is behind `if (!__DEV__)
return;`, and that it really is stripped was checked by exporting the iOS
bundle and grepping it for the log prefix, not assumed from how `__DEV__` is
documented to work.

**One real bug found along the way, unrelated to the symptom.**
`REQUEST_TIMEOUT_MS` was 15s — shorter than a Render cold start. The gate only
runs at launch, so an app left on the login screen for more than fifteen
minutes meets a sleeping instance on its next request and times out before it
can wake. Raised to 30s. Flagged separately rather than claimed as the cause,
because nothing yet ties it to the observed failure.

**A dependency conflict surfaced by the upgrade.** `npm install` began failing:
`openapi-typescript@7.13.0` declares `peer typescript@"^5.x"`, and SDK 58 pins
TypeScript 6.0.3. No release of openapi-typescript accepts TS 6 yet. The three
options were to downgrade TypeScript (not ours to choose — the SDK picks it),
to rewrite `gen:api` around the CLI instead of the programmatic API (it imports
`openapiTS` directly), or to tell npm we accept the stale range. The last is
both the smallest and the honest description of the situation, so
`package.json` now carries `"overrides": { "openapi-typescript": {
"typescript": "$typescript" } }` — `$typescript` meaning "whatever the root
depends on", so it tracks the SDK automatically rather than pinning a second
version that would silently rot.

**The general lesson:** when the error message is your own catch-all, the first
move is not to guess which failure it is hiding — it is to build the thing that
will tell you, and to keep it afterwards. The instrument outlives the bug.

### The actual cause: a cross-realm `instanceof`

The device log settled it in one line. Render had answered
`POST /auth/register 409 3ms` — the request arrived, the server replied
"an account with that email already exists", and the app reported "could not
reach the server". So the request was never the problem; our handling of a
perfectly good response was.

Two things pointed at the same place. "Could not reach the server" is only
produced for `kind: 'network'`, and only `ApiError.fromThrown` creates that —
so `call()` had taken its *catch* branch, meaning the promise rejected after
`fetch` had already returned. And Metro printed nothing, because `call()`'s
catch was the one failure path with no log line in it.

The throw came from openapi-fetch:

```js
const result = await m.onResponse({ request, response, ... });
if (result) {
  if (!(result instanceof Response)) {
    throw new Error("onResponse: must return new Response() when modifying the response");
  }
  response = result;
}
```

Our auth middleware ended with `return response;` — harmless-looking, since it
was handing back the very object it had been given. But since SDK 56 the global
`fetch` is Expo's, and it resolves to a `FetchResponse extends
ConcreteNativeResponse`, which is **not** a `globalThis.Response`. So
`result instanceof Response` was false, and openapi-fetch threw on *every*
request through the client — a 200 as readily as a 409. The only thing that
worked was `/health`, because it deliberately uses a bare `fetch` and never
touches the client at all. It had all worked on SDK 54 because React Native's
own fetch returned React Native's own global `Response`.

**The fix is smaller than the bug.** Both hooks only ever observe, or mutate
`request.headers` in place, so neither has anything to hand back. Returning
nothing skips openapi-fetch's validation entirely, and is also an honest
description of what they do.

**Why the tests could not have caught it.** `client.test.ts` already drove the
real openapi-fetch path with a substituted global `fetch` — and passed, because
Jest's global `Response` *is* the real one, so `instanceof` held. An
`instanceof` check only fails when the value comes from a different realm or a
different class, which is precisely what a test double is not. The regression
test therefore manufactures the condition: `ForeignRealmResponse` delegates to
a real `Response` and deliberately fails `instanceof Response`. Verified by
restoring `return response` and watching three of the four new tests fail.

**Three lessons worth keeping.**

1. `instanceof` across a library boundary is a latent platform dependency. A
   library that validates your return value by class identity will work for
   years and then break when the platform swaps its fetch out from under you.
   Returning nothing where nothing is needed removes the dependency.
2. Every `catch` that flattens an error needs a log line *before* it flattens.
   The missing log in `call()`'s catch cost more time than the bug did: it
   turned "openapi-fetch threw after the response arrived" into "could not
   reach the server", which sent us hunting for a network problem that did not
   exist.
3. One line of server log beat three carefully reasoned hypotheses. `POST
   /auth/register 409` eliminated the entire client-to-server leg at a stroke.
   When a system has two halves, find out which half first.

## Task 9b — Splits in the app

Four screens, one modal, a fourth tab, and the first optimistic update in the
codebase. The backend for all of it already existed since Task 5, so this task
was almost entirely about *where state lives* and *what the user sees while the
server has not answered yet*.

### Four tabs, and a stack inside one of them

`app/(app)/_layout.tsx` is a `Tabs` navigator; `app/(app)/splits/` is a folder
with its own `_layout.tsx` holding a `Stack`. That nesting is what gives the
Splits tab a list → detail → picker history while the tab bar stays put.

Two things are different from web React Router here, and both matter:

- **Each tab keeps its own history.** Switching from a split to Settings and
  back returns to that split, not to the list. On the web you would have one
  history stack and lose the position.
- **Navigators are components, not configuration.** Screen options can be set
  from inside the screen - `[splitId].tsx` renders `<Stack.Screen options={{
  title: split.name }} />` once the data arrives. The title is derived state,
  so it belongs with the data, not in the layout file that knows nothing about
  it.

`presentation: 'modal'` on the picker route gives the iOS sheet that slides up
and can be swiped away. Swipe-to-dismiss *is* the Cancel button, which is why
the picker has no Cancel of its own.

### Optimistic updates: the pattern, and when it is worth it

Every other mutation in this app waits for the server. Reorder does not, and
the reason is that ↑ is a *positional* gesture: if the row only moves after the
round trip, the next tap lands on whichever row slid into that spot. On a
sleeping Render instance that round trip is over a second.

TanStack Query's contract is three callbacks:

```ts
onMutate: async ({ dayIds }) => {
  await queryClient.cancelQueries({ queryKey: key }); // 1
  const previous = queryClient.getQueryData<SplitDetail>(key); // 2
  queryClient.setQueryData(key, applyDayOrder(previous, dayIds)); // 3
  return { previous }; // 4
},
onError: (_e, _vars, context) => {
  queryClient.setQueryData(key, context.previous); // 5
},
onSettled: () => queryClient.invalidateQueries({ queryKey: key }), // 6
```

1. **Cancel in-flight refetches.** A GET that was already on its way would land
   after the optimistic write and stomp it. This is the step people skip, and
   the resulting bug - "the row jumps back for a moment, sometimes" - is
   miserable to reproduce.
2. **Snapshot**, because step 3 destroys the only copy of the old state.
3. **Write the new state into the cache**, not into component state. The cache
   *is* the state, so every screen reading this split moves at once and there
   is no "is the real order in the cache or in this component" question.
4. **Return the snapshot as `context`**, which is TanStack Query's way of
   passing data from `onMutate` to `onError`/`onSettled`.
5. **Roll back** on failure. The row visibly jumps home, which is the honest
   report: the move did not happen.
6. **Invalidate either way.** The optimistic write saves nothing; the server's
   ordering is always the last word.

`applyDayOrder` and `applyEntryOrder` are pure functions - split tree plus id
list in, new split tree out - and they are unit tested without a QueryClient,
a renderer, or a mock server. That is the payoff of keeping the transformation
out of the callback.

**What a 400 means here.** Both reorder endpoints require an *exact
permutation* of what the server holds, so a 400 can only mean the client's list
was stale: a day deleted on another device, or an earlier request that landed
after this list was built. There is nothing for the user to fix, so the handler
refetches and says "Split was updated, refreshed". This is the first place in
the app where a status code is mapped to a *recovery* rather than to a message.

### Templates by name, not by id

The three starter splits (PPL, Upper/Lower, Full Body A/B/C) are defined in
`src/splits/templates.ts` by exercise **name**, then resolved against
`GET /exercises` at run time. The ids were right there in the backend's seed
and pasting them in would have worked - which is exactly the trap. It would
have put a second copy of the backend's primary keys in the app, silently wrong
for any database seeded differently and rotting the first time a seed entry was
replaced.

A name that does not resolve is **skipped and reported**, never fatal. One
missing lift should cost the user a row, not the whole split. `describeMissing`
turns the skipped names into one sentence, and the preview shows the resolved
tree *before* the POST, so what is created is never a surprise.

Creation is a single nested `POST /splits`: days and exercises in one body, one
transaction on the server. The alternative - create split, then 3 days, then 19
exercises - is 23 requests with 22 ways to end up half-built.

### Deriving the filter chips from the data

The picker's muscle-group chips come from `availableMuscleGroups(pool)`, not
from the `MuscleGroup` enum. The default library has no forearm exercise, so
rendering the enum would ship a FOREARMS chip that filters to nothing on day
one. The chips are derived from the pool *after* excluding what is already on
the day, so a chip can never produce an empty list.

The "create an exercise" form does the opposite and renders the whole enum -
because there the list is "what is allowed", and FOREARMS being missing from
the library is precisely why someone would be creating a forearm exercise.

All the filtering is client-side even though the endpoint accepts `search` and
`muscleGroup` params. `GET /exercises` is deliberately unpaginated (35 defaults
plus at most 200 custom), so the whole list is already in the cache: typing
costs no requests and shows no spinner, which is what you want on gym wifi.

### Precise invalidation

`GET /splits` returns summaries with a `dayCount`; `GET /splits/:id` returns
the tree. They are separate cache entries, so each mutation invalidates only
what it actually changed:

| Mutation | Detail | List | Why |
|---|---|---|---|
| rename split | yes | yes | the name is in both |
| add / delete day | yes | yes | `dayCount` changed |
| rename day, all entry writes | yes | no | the summary cannot see it |
| delete split | **removed** | yes | refetching a deleted row is a 404 |

`removeQueries`, not `invalidateQueries`, for the delete. Invalidating would
schedule a refetch of a split that no longer exists.

`useCreateSplit` also *seeds* the detail cache with the response, since the
create returns the whole tree - so navigating to the new split renders
instantly instead of spending a round trip on data already in hand.

### Edit mode is not a draft

The Edit toggle on the detail screen looks like a form mode and deliberately is
not one. Every control writes straight through to its own endpoint; there is no
Save button for the tree and nothing is lost by backgrounding the app
mid-edit. The toggle exists only to keep eleven controls off the screen while
you are *reading* the plan, which is what the screen is for most of the time.

The deeper reason there is no "save the whole split" button is a Task 5
decision: day and entry ids must stay stable because `WorkoutSession.splitDayId`
points at them. A whole-tree replace would delete and recreate rows, quietly
cutting every past session loose from its day. The API shape is what makes the
UI shape obvious.

Which is also why both delete confirmations say **"Your past workouts keep
their history."** That is true because of three backend decisions - the
`splitName`/`splitDayName` snapshots taken at session start, `SetNull` on
`splitDayId`, and `Restrict` on `SetLog.exercise` - not because of anything the
app does. "Delete my split" sounds like it should take the workouts with it, so
it is worth saying out loud.

### Double-tap protection, and the one place it is wrong

Mutations never retry (the global default from 9a), so a double tap is not just
wasteful: two moves racing would build two orders from the same starting list,
and the second would be a stale permutation. One `busy` flag therefore disables
every control while any mutation is in flight.

The reorder mutations are deliberately **excluded** from that flag. Their
optimistic update has already moved the row, so blocking the next tap for a
round trip would undo the responsiveness the optimistic write buys. Their own
400 handler is what covers the stale case.

### Small things worth keeping

- **`FlatList`'s `ListFooterComponent` takes an element or a component, not
  `null`.** A `cond ? <X/> : null` footer is a type error; invert it to
  `!cond ? undefined : <X/>`.
- **`.expo/types/router.d.ts` is generated by `expo start`, not by
  `expo export`, and `.expo/` is gitignored.** So typed routes are a local
  development aid: with the file present, a wrong `href` is a type error; in CI
  it is just a string. A stale copy is worse than none - it reported every new
  route as invalid until it was deleted and regenerated.
- **`Alert.alert` wrapped in a promise** (`src/components/confirm.ts`) lets a
  destructive action read linearly: `if (!(await confirmDestructive(...)))
  return;`. `onDismiss` resolves `false`, so tapping outside means no.
- **Errors stay until dismissed; info and success auto-dismiss.** A limit the
  user has hit ("20 exercises per day") is worth re-reading; "refreshed" is
  not. The `useNotice` timer is cleared on unmount, which is what stops a
  `setState` on a screen that has already been popped.
- **Backend 409 messages are shown verbatim.** Every limit - 20 splits, 14
  days, 20 exercises, duplicate exercise on a day - already arrives as a
  sentence written for a human. Replacing it with "Something went wrong" throws
  away the only part of the response that tells the user what to do next.

### Interview questions this answers

- *What is an optimistic update, and what breaks without `cancelQueries`?*
- *Why would you reorder a list by sending the whole id order rather than a
  "move" operation?* (The permutation check doubles as authorization: the
  updates then run on `where: { id }` alone.)
- *Your API has a list endpoint and a detail endpoint for the same resource.
  Which do you invalidate after which mutation, and why not just invalidate
  everything?*
- *Why would a client resolve references by name at run time instead of
  embedding ids?*
- *Why does deleting a plan not delete the history that came from it?*

## Task 9c - The active workout screen

The screen I actually use at the gym, so every decision here is about one
thing: logging a set has to be one tap, and it has to work on bad gym Wi-Fi.

### Getting the typed routes back

`.expo/types/router.d.ts` is what makes `href="/splits/new"` a *compile-time*
check instead of a string. It is generated by `expo start` and nothing else -
`expo export` does not write it - and `.expo/` is gitignored, so in CI and on a
fresh clone there is no such file and every href is just a string. In 9b I
deleted a stale copy (worse than none: it rejected every new route) and lost
the checking.

`scripts/gen-routes.mjs` fixes that without a dev server. It calls the
generator expo-router uses internally: build a `require.context` over `app/`
with `requireContext` from `expo-router/internal/testing`, hand it to
`getTypedRoutesDeclarationFile` from `@expo/router-server`, write the result.
`npm run gen:routes` is now a normal step after adding a route - and it caught
two wrong hrefs the first time it ran.

The lesson generalises: when a framework only exposes a capability through a
long-running command, the capability is usually a function somewhere in its
`node_modules`. Reading the package is cheaper than living without the check.

### Idempotency is what makes a retry safe

The global TanStack Query config has `retry: false` for every mutation, and
that is correct: retrying `POST /splits` after a timeout can create two splits,
because the client cannot tell "the request never arrived" from "the response
never came back".

Logging a set is the one place that ambiguity is removed. Task 7 made the set's
**primary key a client-generated UUID**, so the server can recognise a replay:
same id and same contents means 200 and nothing created, same id and different
contents means 409. That is what makes a retry a *question* ("did this one land?")
rather than a *command* ("do it again").

Two details carry the whole property:

- **The id is minted when the user taps Log**, in the screen, and passed in as
  a mutation variable. If `mutationFn` generated it, every attempt would invent
  a new primary key and three retries would log three sets. `sessions.test.ts`
  asserts the bodies of three attempts are identical, byte for byte.
- **Retry is opted into per mutation**, in `logSetMutationOptions`, not relaxed
  globally. Three attempts, exponential backoff, and only for failures that
  could plausibly succeed later (network, 429, 5xx) - never a 409, which means
  that id really is taken by a different set.

A test found a real bug here: `failureCount` is **0-based** - it is 0 when
deciding whether to retry after the first failure - so `failureCount >= 3`
allowed four requests. The fix is `failureCount + 1 >= LOG_SET_MAX_ATTEMPTS`,
and the test is named after the count, not the comparison.

### Offline: `onlineManager`, and what pausing does and does not give you

9a left `onlineManager` unwired, so TanStack Query always believed the device
was online. `@react-native-community/netinfo` closes that gap in four lines
(`startOnlineTracking` in `query-client.ts`), and it changes behaviour
everywhere at once:

- A query that would fail offline does not fire; it waits.
- A mutation fired offline goes to **paused**, and resumes when connectivity
  returns. The user taps Log, the set appears as pending, and it saves itself
  when the signal comes back.

`isInternetReachable ?? isConnected` is the right signal, in that order: gym Wi-Fi
with a captive portal is "connected" and useless.

The badge reads `onlineManager.isOnline()`, not NetInfo, via
`useSyncExternalStore`. The UI must say the same thing the queue is acting on;
two sources would show "Offline" beside a set that just saved.

**The honest limitation: paused mutations live in memory.** Kill the app with
sets paused and they are gone. Surviving that needs a persisted mutation cache
(`persistQueryClient` plus `defaultMutationOptions` keyed by mutation key) and
a stored resume handler, which is a real piece of work and not in this task.
It is why the badge says "sets will sync" and not "nothing can be lost".

### Units: one storage unit, converted only for display

The API stores kilograms, full stop. `lb` is a *display* preference, applied at
the two edges: `kgToDisplay` on the way out and `displayToKg` on the way in.

The risk with any such conversion is drift: log 225 lb, read it back, see
224.9, edit it, and now the stored value has moved. So the round trip is a
test, not an assumption - `units.test.ts` runs every common plate loading
(45 through 495 lb) through `displayToKg` then `kgToDisplay` and asserts
equality, then does it ten times in a row to prove it is a fixed point and not
merely close. Rounding the kilogram value to 2 decimals and the display value
to 0.1 is what makes that true; either rounding alone drifts.

Two further details:

- **The bounds check happens after conversion.** The DTO's limit is 1000 *kg*;
  checking 1000 against a pounds input would silently cap the user at 453 kg.
- **The stepper steps the displayed number** (2.5 kg / 5 lb) and snaps to that
  grid, rather than stepping kilograms and converting. Stepping 2.5 kg in lb
  mode would give 5.5 lb increments and an ugly number on every tap.

### AsyncStorage for preferences, SecureStore for the token

The unit and the rest-timer length go in `@react-native-async-storage/async-storage`;
the JWT stays in `expo-secure-store`. The distinction is the threat model, not
convenience: SecureStore is the iOS Keychain, which is encrypted, survives
backups properly, and is *slow and size-limited* because of it. It exists for
things that are dangerous in an attacker's hands. "This user thinks in pounds"
is not dangerous; it is not even private. Putting it in the Keychain would cost
a native round trip per read and buy nothing.

Both parsers are total (`parseUnit`, `parseRestSeconds`): stored preferences are
untrusted input, because a previous version of the app wrote them.

### Timers that survive a locked phone

iOS suspends JavaScript timers when the app backgrounds. A rest timer built as
`seconds--` on an interval therefore *freezes* when you put the phone in your
pocket, which is exactly when you are resting.

So nothing counts down. The timer stores `{ startedAtMs, durationSeconds }`,
and `remainingSeconds(timer, now)` is pure arithmetic over a wall clock. The
display re-renders on a tick, but the tick only asks what time it is - if the
app was asleep for 60 seconds the next render is simply 60 seconds further on.
Backgrounding becomes a rendering question instead of a correctness one.

`useNow` is a `useSyncExternalStore` over one interval, with the snapshot
**quantised** to the tick so React sees a stable value between ticks rather
than a new number every render. The first attempt set state inside an effect
body - banned by React 19's hooks lint, and rightly: it is a render-phase
side effect and a loop waiting to happen.

The clamp is both-ended. `Math.max(0, ...)` is obvious; `Math.min(duration, ...)`
is for a device clock that moves backwards (a timezone sync mid-set), which
would otherwise show more time remaining than the timer was set for.

### expo-notifications in Expo Go: the answer for later

Asked and worth recording. In Expo Go today:

- **Local scheduled notifications work** - `scheduleNotificationAsync` with a
  time interval trigger would fire a "rest over" banner with the app
  backgrounded. That is the feature we would actually want.
- **Remote push is not supported.** Expo dropped remote push from Expo Go in
  SDK 53 and the docs now say a development build is required for it. (Worth
  re-checking against the current docs before relying on it - this is the one
  claim here I took from documentation rather than from running it.)

So the rest timer could grow a background notification without leaving Expo Go,
but anything server-driven ("your training partner logged a set") needs a
development build. Not needed now; the in-app countdown plus a haptic at zero
covers the case where the phone is in your hand, which at the gym it is.

### Pure functions carried the screen

The active workout screen is the most stateful thing in the app, and almost
none of its logic lives in a component. Each of these is a plain function with
its own test file:

- `suggestNextDayId` - which day to offer next, from the split's day order and
  the recent sessions. Matches by the session's **snapshot names**, because a
  history summary has no `splitDayId`; wraps at the end; falls back to the
  first day.
- `prefillForNextSet` - the last set this session, else last time's working set
  in the same position, else nothing. Warm-ups count for the first rule and not
  the second, and the app never adds weight for you - it is a log, not a coach.
- `buildWorkoutCards` - plan entries in plan order, then unplanned exercises in
  first-logged order.
- `summariseLastTime` - "80 x 8, 8, 7" by grouping consecutive sets of equal
  weight, plus a relative day.
- `remainingSeconds` / `adjustDuration` - the timer arithmetic above.
- `validateSetInput` - the DTO's bounds, mirrored, after conversion.

Testing a React Native screen needs a renderer and a mocked navigator; testing
these needs neither, and they are where the bugs actually were.

### `setQueryData` instead of a refetch

Both set-write endpoints return the **whole session**, deliberately (Task 6), so
`onSuccess` writes it into `queryKeys.sessionDetail(id)` and, when it is still
running, into `sessionActive()`. The response *is* the new state - the totals the
header shows are recalculated server-side - so invalidating would throw it away
and ask for it again. On gym Wi-Fi that is the difference between a tap that
lands instantly and a tap followed by a spinner.

`DELETE /sessions/:id/sets/:setId` is the asymmetric one: 204, no body, so it
has nothing to write and must invalidate. The shape of the response decides the
cache strategy, not a house style.

"Last time" goes further and uses no invalidation at all: it can only change
when a *different* session is finished, so a 30-minute `staleTime` plus a query
key built from the sorted exercise ids means adding an exercise refetches (new
key) and logging a set does not. Expressing a refetch policy as a cache key is
usually better than remembering to invalidate.

### Things that bit, worth remembering

- **Jest passed and then refused to exit**, which in CI is a hung job rather
  than a red one. Three causes, found with `--detectOpenHandles`: NetInfo
  starts a self-rescheduling reachability poll on import (mocked);
  `mutationCache.build()` schedules a five-minute gc timeout per mutation (so
  the test asserts the options object directly instead of driving the real
  retryer); and `setQueryData` builds a Query with its own gc timeout (so every
  `QueryClient` a test makes is registered and `clear()`ed in `afterEach`).
  "The tests pass" and "the test process is clean" are different claims.
- **`mutationFn` takes two arguments in current TanStack Query** - variables and
  a context carrying the client, meta and mutation key - and `onSuccess` takes
  four. Calling them directly in a test is the only place that arity is
  visible; the library supplies it everywhere else.
- **Prefill is applied by remounting the input row with a `key`**, not by
  syncing a prop into state in an effect. Prop-to-state effects are a race by
  construction: the user types, the prop arrives late, the typing is lost.
  Changing the key throws the old state away at the moment the identity of the
  thing being edited changes, which is what was actually meant.
- **"Add exercise mid-workout" is local state**, because a session has no
  exercise list on the server - its exercises are derived from its sets. An
  exercise the user added but has not logged yet exists only on the device, and
  that is the honest model, not a shortcoming.
- **The tab route stays at `/`** by putting the workout screens in a
  parenthesised `(workout)` group. Parentheses group files without adding a URL
  segment, so the 9a auth guard's `HOME_ROUTE = '/'` keeps resolving while the
  tab gains its own stack.

### Interview questions this answers

- *When is it safe to retry a POST automatically, and what has to be true of
  the server?*
- *Why would a client generate a primary key?*
- *Your app stores weights in kilograms and some users think in pounds. Where
  does the conversion go, and how do you know a value does not drift when it is
  edited twice?*
- *Why is a countdown timer built on a stored timestamp rather than a decreasing
  counter?*
- *A mutation fires while the device is offline. What should happen, and what
  happens if the user force-quits the app?*
- *When do you write a mutation's response into the cache, and when do you
  invalidate instead?*

## Task 9d - History, and the polish pass

### An infinite query, and how it maps onto a cursor

A `useQuery` holds one value per key. A `useInfiniteQuery` holds a *list* of
pages under one key, plus the parameter each page was fetched with:

```
{ pages: [page1, page2, ...], pageParams: [undefined, cursor1, ...] }
```

Three options wire it to the API:

- `initialPageParam` - what to send for the first page. `undefined` here,
  because `GET /sessions` with no cursor means "from the newest".
- `queryFn({ pageParam })` - fetch *that* page; the parameter is the cursor.
- `getNextPageParam(lastPage)` - read the next cursor out of the page that
  just arrived, or return nullish to say there is no next page.

The backend already returns exactly that shape - `nextCursor` is a string
while more rows exist and `null` on the last page - so `getNextPageParam` is
one field read and `hasNextPage` falls out of it. Nothing in the screen tracks
a cursor, an offset or a page number; `fetchNextPage()` is the whole API.

The one guard that is **not** defensive: `onEndReached` fires repeatedly while
the user sits at the bottom of a list, so without
`if (hasNextPage && !isFetchingNextPage)` a fast flick sends three requests
with the same cursor and renders the same page three times.

### Invalidating precisely, when the thing that changed is not what is cached

Correcting a weight in a *past* workout is the most interesting cache problem
in this app, because it changes four things that are cached in three different
shapes:

1. that session's detail - a plain key,
2. the history list - an infinite query, one key holding every page,
3. that lift's own history - a per-exercise key,
4. **"last time" for that lift** - which is cached per *batch* of exercise ids.

The fourth has no key to invalidate. `queryKeys.lastPerformance` builds its key
from the whole sorted id list, because the workout screen asks for six lifts at
once, so there is no entry for "bench" on its own. The answer is
`invalidateQueries({ predicate })`: any cached batch whose id list contains the
edited exercise is stale, and every other batch is left alone. The key-matching
is a pure function with its own test, including the case that makes it exact -
the ids are joined with commas, so a naive `includes` would match one id that
is a prefix of another.

The lazy alternative is `invalidateQueries({ queryKey: ['exercises'] })`, which
also works and also throws away the exercise library and every other batch. On
a sleeping free instance that is several visible seconds.

One thing worth knowing: **invalidating a key that is not in the cache does
nothing at all.** It does not create a placeholder, so a test asserting
`isInvalidated` on an unseeded key reads `undefined` forever. And invalidating
a query a mounted screen is *observing* refetches it immediately and clears the
flag - so the assertion for that one is "a second request went out", not
"it is marked stale".

### Four states, not one

Every list screen now shows one of four things, and each is a shared component:

- **Loading: skeletons, not a spinner.** A spinner says "something is happening
  somewhere". A skeleton says what is coming and how much of it, and because it
  occupies the same space, the content does not jump when it lands. A spinner
  is still right for the *footer* of a list that is already on screen, where
  there is no shape to promise.
- **Empty: a sentence and the next action.** "No workouts yet" is a dead end;
  "No workouts yet - start one" is onboarding. An empty state is often the
  first thing a new user sees.
- **Error: what happened, a Retry, and the request id on a 5xx.** The id looks
  like noise, but it is the one string that finds the request in the backend's
  pino logs, and this app's user is also its on-call engineer. On a 4xx it is
  omitted: the client asked for something impossible and the id adds nothing.
- **Offline**, which was a genuine bug rather than a flourish. TanStack Query's
  default `networkMode: 'online'` does not *fail* a query when the device is
  offline - it **pauses** it. `status` stays `pending` and `fetchStatus`
  becomes `paused`, so a screen that only checks `isPending` shows its
  skeletons forever with no explanation. `isPaused` is that pair, and it is now
  checked before `isPending` on every list screen.

### One screen, two tabs

The exercise-history screen is reachable from a workout card and from a past
session. In expo-router a route *is* a file, and a file can only sit in one
stack, so the screen lives in `src/` as a component and each tab has a
three-line route file that renders it. Each tab then keeps its own back
history, which is the behaviour a native app is expected to have: wandering
into a lift's history from the Workout tab and switching to History and back
returns to where you were in each.

The other expo-router detail that bit: a **dynamic** href has to be passed in
the object form - `{ pathname: '/history/[sessionId]', params: { sessionId } }`
- not as a template string. The typed-route checker validates the *pattern*
plus its parameters, so the object form is what proves the parameter name
matches the route; a template string is just a string that happens to look
right. `npm run gen:routes` caught both of mine.

### Screen tests, finally

The rule in this project has been: extract the logic into a pure function and
test that; add a testing library when something is genuinely not extractable.
The History list crossed that line - "skeleton, then rows, then a second page
on scroll" is behaviour, not a calculation - so
`@testing-library/react-native` is now a dev dependency.

The client is mocked at the module boundary, so the query hooks, the paging,
the month grouping and the rows are all the real implementation and only the
transport is fake. Three things were worth learning:

- **RNTL 14 made `render` and `fireEvent` async.** The version for React 19
  wraps them in an async `act()` so effects and resolved promises flush before
  control returns. A forgotten `await` gives "`render` function has not been
  called" - a message that points nowhere near the cause, because the real
  problem is that `render` returned a Promise.
- **Because `render` flushes microtasks, an already-resolved mock has already
  painted** by the time the first assertion runs: the loading state is
  untestable, not absent. Holding the request open with a promise you resolve
  by hand is what makes "skeleton, then content" an actual sequence.
- **A settled mutation schedules a five-minute garbage-collection timer**, and
  Jest waits for the event loop to drain before exiting. One suite took **five
  minutes** to do five seconds of work. `gcTime: 0` for mutations in the test
  client, plus an `afterEach` that clears every client the helper created,
  took it to 5.2 seconds. Same lesson as Task 9c, met from a new direction:
  "the tests pass" and "the test process is clean" are different claims.

### The backend endpoint, and why it matched an existing definition

`GET /exercises/:id/history` could have been defined slightly differently -
include unfinished sessions, or count a session where the lift was only warmed
up. It does neither, because "last time" already made those choices, and the
first row of the history screen *is* the session "last time" reports. Two
endpoints answering the same question differently is the kind of inconsistency
a user notices and cannot explain, so an e2e test now pins them to each other.

It also reuses the session cursor rather than defining a second one. Same sort
key, same helpers, same meaning - one paging helper on the client covers both.

The per-session `volumeKg` and `topSet` are there for Phase 2: those are the
two series a progress chart plots, so the chart will page through this endpoint
rather than needing one of its own.

### Smaller things

- **The icon is a script.** There is no image library on this machine, and
  adding a native one to an Expo app for five one-off PNGs would be a poor
  trade - Node's `zlib` plus a CRC table is all a PNG needs. The payoff is that
  the mark is geometry: it re-renders at any size, recolours from the theme,
  and shows up in a diff.
- **`.gitattributes` with `eol=lf`.** Prettier formats with LF and
  `prettier --check` is part of lint, while git's autocrlf hands Windows a CRLF
  working tree - so lint failed after any checkout for reasons unrelated to the
  code. Worth fixing at the cause rather than with `endOfLine: "auto"`.
- **Haptics are one module with one `catch`.** Every call can reject - haptics
  switched off, a simulator - and an unhandled rejection in a release build is
  a real crash for a cosmetic feature. Naming them by meaning (`hapticLogged`,
  `hapticDeleted`) rather than by waveform also keeps them consistent: a logged
  set is a light impact because it fires dozens of times a session, finishing
  is a success notification because it happens once.
- **Dynamic Type works because nothing has a fixed height.** Every row uses
  `minHeight`, no `Text` sets `allowFontScaling={false}`, and the one line that
  was clamped to one line is now clamped to two.

### Interview questions this answers

- *How does cursor pagination on the server become infinite scroll on the
  client, and who owns the cursor?*
- *You edit a record on screen A. Screen B derives something from it. How do
  you decide what to refetch?*
- *A query is cached under a key built from a batch of ids. How do you
  invalidate it for one id?*
- *What does your app show while a request cannot even be attempted?*
- *When is a skeleton better than a spinner, and when is it worse?*
- *Your test suite passes in four seconds but the command takes five minutes.
  What is happening?*

## Task 9d.2 - One cache, one key, one shape

The History tab crashed on the phone the moment it was opened:

```
TypeError: Cannot read property 'length' of undefined
  getNextPageParam (@tanstack/query-core/infiniteQueryBehavior)
  new InfiniteQueryObserver -> useInfiniteQuery -> useSessionHistory
  -> HistoryScreen
```

Not in an event handler, not after a fetch: inside the observer's
**constructor**, before the screen had rendered once. That location is the
whole clue. An observer is built from whatever is already in the cache, so
something had put data of the wrong shape under the History tab's key before
History ever mounted.

### The query cache is one global store keyed by a value

TanStack Query keeps a single cache for the app, keyed by the array you pass.
Not by the hook, not by the screen - by the *value* of the key. Two hooks that
spell the same array are the same cache entry whether or not that was the
intention.

Two hooks spelled it the same way:

| Hook | Shape stored | Key (before) |
|---|---|---|
| `useRecentSessions` (Workout tab, to suggest the next split day) | `SessionSummary[]` | `['sessions','history']` |
| `useSessionHistory` (History tab) | `{ pages, pageParams }` | `['sessions','history']` |

An infinite query does not store the page; it stores a *list* of pages plus
the parameter each was fetched with. `getNextPageParam` reads
`data.pages.length` with no guard, because within an infinite query that field
cannot be missing. Feed it an array and `.pages` is `undefined`.

The Workout tab is the first tab, so it always ran first. The crash was
therefore 100% reproducible on the device and invisible everywhere else.

### Why every existing test passed

`src/test-utils.tsx` builds a **fresh `QueryClient` per test** - deliberately,
so one test's data cannot leak into the next. That isolation is also exactly
what hides a key collision: a test only ever sees the key it wrote itself. The
device has one client for the life of the process and mounts screens in tab
order.

So the regression test had to do the one thing the other screen tests refuse
to do - share a client across two renders, in tab order:

```tsx
const queryClient = createTestQueryClient();
await renderWithProviders(<RecentProbe />, { queryClient });   // Workout tab
await waitFor(() => expect(screen.getByText('recent:1')).toBeTruthy());
await renderWithProviders(<HistoryScreen />, { queryClient }); // crashed here
```

**General lesson:** per-test isolation is right, but it means cross-screen
cache interactions are untested by construction. Any bug whose cause is "two
screens share a cache" needs a test that shares the cache.

### Prefix matching: safe to invalidate, unsafe to write

Array keys are hierarchical, and TanStack Query matches *partially*:
`['exercises']` matches `['exercises','list']` and
`['exercises','detail',id]`, because the short key is a prefix of the long
ones. That is the feature behind "refetch everything about exercises" in one
line.

The distinction that matters:

- **Invalidating** across shapes is safe. Invalidation marks a query stale and
  refetches it through *its own* `queryFn`, so an infinite query repages
  itself correctly. `invalidateQueries({ queryKey: ['exercises'] })` hitting
  an infinite exercise history is fine.
- **Writing** across shapes is the bug. `setQueryData` / `setQueriesData` put
  a value in a key with no idea what shape that key expects. The audit found
  no prefix write in this app - every `setQueryData` uses a fully specific key
  with a matching value - so the collision came from the simpler failure: two
  hooks with literally the same key.

### The fix: namespaces per shape, not a `?.` guard

`data?.pages ?? []` would have hidden the crash and left the Workout tab and
the History tab fighting over one cache entry, each clobbering the other's
data on every refetch. The root cause is the shared key.

Keys moved out of `query-client.ts` into their own `src/api/query-keys.ts`,
with the rule stated in the file: **one key, one shape**. The two paginated
reads got a namespace of their own, and the plain one got its own name:

```ts
sessionRecent:   () => ['sessions', 'recent'] as const,              // array
sessionHistory:  () => ['sessions', 'infinite', 'history'] as const, // pages
exerciseHistory: (id) => ['exercises', 'infinite', 'history', id] as const,
```

The cost of splitting a key is that an invalidation now has to name both, so
finishing a session, deleting one and editing a past one all invalidate
`sessionHistory()` *and* `sessionRecent()`. That is a line of code; a shape
collision is a crash.

And because a convention nobody checks is a convention that lapses, there is a
structural test: no plain storage key may equal or prefix an infinite key.
Prefix roots (`['exercises']`, `['sessions']`) are excluded by name - they are
invalidation handles, never written to.

### The cold-start half of the same report

The device log also showed the launch `/auth/me` dying as "Fetch request has
been canceled", and a later call raising `TimeoutError`, while Render was
waking. The gate itself was fine: it pings `/health` with a 90s timeout, shows
"Waking up the server…" after 1.5s, and offers Retry on failure.

The composition was wrong. In `app/_layout.tsx`, `AuthProvider` sat **above**
`ServerGate`, and the provider asks `/auth/me` the moment it mounts - so the
token check raced the wake-up ping. The API client's timeout is 30s and a
free-tier wake is about 60s, so the check lost. Its catch branch cannot tell
"server unreachable" from "token rejected", and lands on the login screen
(keeping the token) - which is the right call for a request that genuinely
failed, and the wrong outcome for one that should never have been sent.

Moving the gate above the provider means the token check only ever runs
against a server that has already answered. The property that makes it work -
the gate mounts *none* of its children until `/health` resolves - is now
pinned by `server-gate.test.tsx`, because that is what a future provider
reordering would quietly break.

**Lesson:** a timeout is not an error type. "I could not reach the server" and
"the server said no" have to be distinguished at the source, or not relied on
at all - and the cheapest way not to rely on it is to not fire the request
until the server is up.

### And the offline case, which is a third thing again

The gate had two failure messages for three situations. In Airplane mode
`fetch` rejects in milliseconds, so the launch never reaches the "waking up"
panel - it goes straight to "Could not reach the server. Check your connection
and try again." That is true, and it is the wrong thing to say: the phone
already knows there is no network, so making the user investigate is a small
failure of nerve.

The gate now reads `useIsOnline()` - which reads `onlineManager`, the same
source as the offline badge and the paused mutation queue, so the gate cannot
contradict the rest of the app - and says "You are offline" with Retry. Three
causes, three messages: offline, slow, unreachable.

This matters most for the sideloaded build, where there is no laptop, no dev
server and no Metro log to read. A cold launch on a plane has to explain
itself on screen or not at all, which is why it is a "Done when" item rather
than a nicety.

### Questions I should be able to answer

- *Two hooks, two shapes, one key. What breaks, and when?*
- *Why is a prefix `invalidateQueries` safe across shapes while a prefix
  `setQueryData` is not?*
- *Your screen tests all pass and the app crashes on the first tab switch.
  What is different about the device?*
- *Why is `data?.pages ?? []` the wrong fix here?*
- *What does the auth provider do differently depending on whether a failed
  `/auth/me` was a 401 or a timeout, and why does that difference matter at
  launch?*

## Task 9d.1 - Why Expo pins versions, and where that belongs

Dependabot opened PR #6 with four bumps that all look like the safest kind:

```
react                     19.3.0 -> 19.3.1
react-dom                 19.3.0 -> 19.3.1
react-native-reanimated    4.7.1 -> 4.7.2
react-native-worklets     0.13.0 -> 0.13.1
```

Mobile CI failed at expo-doctor: *Check that packages match versions required
by installed Expo SDK*.

### An SDK version is not a package version

`expo@58` is not a library that happens to depend on React. It is a tested
*combination* - a particular React, a particular React Native, a particular
Reanimated, and about twenty `expo-*` modules - and the native code inside
Expo Go on the phone was built against exactly that combination. The list
lives in the installed SDK at `expo/bundledNativeModules.json`, and
`npx expo install` is the thing that knows how to read it.

So the question "is this a patch?" is the wrong question. The right one is
"has Expo shipped SDK 58 against this version?". For the exact pins -
`react: 19.3.0`, `react-native-reanimated: 4.7.1` - the answer for a patch
bump is no, and expo-doctor says so. A version Expo has not tested is not
safer for being one digit away.

The old ignore list reflected the wrong model. It ignored majors and minors
and let patches through, on the reasonable-sounding grounds that "patches
within the SDK matrix are the SDK's own bug fixes". They are not: the SDK's
own bug fixes arrive as a new `expo` patch that moves the whole matrix
together, which `expo install --fix` then applies. A patch that arrives on one
package alone is by definition off the matrix.

### Deriving the list instead of guessing it

The 26 packages were produced, not recalled:

```
node -e "const b=require('expo/bundledNativeModules.json'),p=require('./package.json');
  for (const n of Object.keys({...p.dependencies,...p.devDependencies}).sort())
    if (b[n]) console.log(n)"
```

plus `expo` and `babel-preset-expo`, which are not in that file but are the
SDK. The one-liner is in a comment in `dependabot.yml`, because the matrix
changes with every SDK and a hand-maintained list silently rots.

Then the list was checked **both ways** with a throwaway script: no pinned
package is left uncovered by a pattern, and no unpinned package is caught by
one. The second direction is the one that matters for the project's health -
`@tanstack/react-query`, `openapi-fetch`, `openapi-typescript` and
`@testing-library/react-native` are ordinary libraries and should keep getting
weekly PRs. Worth noticing that `react-native-*` does **not** match
`@testing-library/react-native`: a scoped name starts with `@`, so the pattern
cannot reach it.

### Why not just silence the check?

`package.json` has an `expo.install.exclude` field that tells
`expo install --check` and expo-doctor to stop complaining about a package.
That would have made CI green on PR #6 in one line.

It is the wrong line. Those two checks are the only automated knowledge in the
repo of what the phone can actually run - the Task 9a notes already record
that expo-doctor is the *only* check that catches a sibling package drifting
off the matrix. Excluding a package to make a bad PR mergeable disables the
alarm instead of the cause, and it stays disabled for every future drift of
that package, including the ones that would brick Expo Go on the test phone.

The honest place for the fix is upstream of the PR: Dependabot should not open
it. The rule becomes a statement about who owns these versions - Expo does -
rather than an exception carved into the thing that enforces it.

### Questions I should be able to answer

- *Why can a patch bump break an Expo app when a patch is supposed to be
  compatible?*
- *Where does Expo record which versions an SDK was tested against?*
- *Dependabot config vs. `expo.install.exclude`: both make CI green. What is
  the difference a month later?*
- *Which of your dependencies are not Expo's to choose, and how would you
  prove the ignore list does not catch them?*

## Task 9e - A real app, built without a Mac

Until now the app only existed inside Expo Go. Expo Go is a *host*: a signed
app from the App Store containing the native side of the SDK, which downloads
your JavaScript and runs it. That is why development needs no Mac, and also why
it is not the real thing - the icon on the home screen is Expo's, the app
cannot run without a Metro server unless it is published, and anything needing
native code the host does not already contain is unreachable.

A standalone build inverts that: the native side is compiled from your own
project, your JS is compiled to bytecode and embedded, and the result is an app
that launches on a plane.

### Signing is the part that needs Apple, and it is separable

An `.ipa` has to be signed to install on a phone. Signing needs an Apple
certificate and a provisioning profile that names the device, and both are tied
to an Apple ID. There is no Mac here, and the runner must not hold anyone's
Apple credentials.

The useful insight is that **signing is a separate step from building**.
Sideloadly, on the Windows laptop, signs the app at install time with a free
Apple ID. So the cloud's job is only the payload: a Release build with code
signing switched off.

```
CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""
```

Three switches rather than one, because `xcodebuild` honours them at different
stages and the project's own settings will otherwise put an identity back.

And the `.ipa` format turns out to be nothing: a zip containing a top-level
`Payload/` folder with the `.app` inside it. The "packaging" step is `mkdir`,
`cp -R`, `zip`.

### Continuous Native Generation: why `/ios` is not in the repository

`npx expo prebuild` *generates* `ios/` from `app.json` - the Xcode project, the
Podfile, the Info.plist, the asset catalogue. The alternative, committing the
generated folder, is the default for a bare React Native app, and Expo calls
not doing it Continuous Native Generation.

Keeping it out of git costs a few minutes of CI per build and buys three
things:

- **One source of truth.** The bundle id, the version, the splash colour and
  the plugin list live in `app.json`. With `/ios` committed there are two
  copies of each, and they drift - usually discovered when the app ships with
  the old icon.
- **No merge conflicts in generated XML.** `project.pbxproj` is machine-written
  and conflicts horribly.
- **SDK upgrades become possible.** `expo install expo@^NN --fix` changes what
  prebuild would emit. With a committed `/ios`, every upgrade is a hand-merge
  of native project files; without it, the folder is simply regenerated.

The cost is real and worth naming: you cannot open Xcode and change a setting,
because the change is erased on the next prebuild. Anything native has to be
expressed as config or as a config plugin. For this app that is no loss - it
has no custom native code, which is the same property that keeps it in Expo Go.

### Hermes, and proving the build is standalone

The embedded `main.jsbundle` is not JavaScript. Hermes - the engine React
Native uses on iOS by default - compiles the bundle **ahead of time to
bytecode**, so the app does not parse a megabyte of JS at launch. The file
starts with the magic bytes `c6 1f bc 03`.

That gives a cheap, decisive check, and the workflow fails the job on it. The
failure it is really looking for is a Release build that somehow shipped the
*development* bundle, which would begin with ASCII - an app that looks fine in
CI and then needs a Metro server to start. "Verify it, don't assume it" is the
same lesson as the `TRUST_PROXY_HOPS` measurement in Task 8: a wrong value here
fails no test, only the device.

Two more assertions in the same step:

- **`MinimumOSVersion` must allow iOS 16.7.** SDK 58's floor is 16.4 and the
  phone is an iPhone X on 16.7.16, its final iOS. A deployment target above
  that compiles perfectly and installs on nothing I own.
- **No `[liftlog:api]` strings in the bundle.** `__DEV__` is compiled to `false`
  in Release and the minifier drops the branch, so the dev logger should
  vanish. Task 9d checked that by hand once; it is a gate now.

### The Keychain is scoped to the signing identity

The login token lives in `expo-secure-store`, which is the iOS Keychain. A
Keychain item belongs to an access group, and the default group is the app's
bundle id prefixed by the signing team's identifier.

Sideloadly re-signs with a *free* Apple ID, so the team prefix is that
account's. The consequences fall out of that one fact:

- same Apple ID, same bundle id → same access group → **the login survives app
  restarts and every weekly re-sign**;
- a different Apple ID, or letting Sideloadly randomise the bundle id → a
  different access group → the old token is unreadable and the app opens at the
  login screen.

Nothing to fix: `readToken` already returns `null` on a failed read, and the
app treats an unreadable token exactly like a missing one. It is documented in
`docs/INSTALL-IOS.md` as a reason to keep the Apple ID and the bundle id fixed,
which is worth more than a code change would be.

### Settings -> About exists because there is no TestFlight

A sideloaded app has no build list, no crash reporter and no attached laptop.
"Which version is this, and which server is it talking to?" has exactly one
answerable place, so the app shows version, build number, git short SHA and API
host in small selectable text.

Where each value comes from is the interesting part. The version is the
embedded Expo config. The build number is the **workflow run number**, baked in
as `EXPO_PUBLIC_BUILD_NUMBER` - it identifies the run that produced the
artifact, which is what a bug report needs, where a timestamp would sort the
same and tell you less. The git SHA has no runtime source at all: a build
without one was built on the laptop, and the screen says "local build" rather
than leaving a gap.

### Questions I should be able to answer

- *What is Expo Go actually doing, and what can a standalone build do that it
  cannot?*
- *Why can an app be built unsigned in the cloud and signed on a Windows
  laptop?*
- *What is in an `.ipa`?*
- *Continuous Native Generation: what does committing `/ios` cost you, and what
  does not committing it cost you?*
- *What is in `main.jsbundle`, and how would you prove the app does not need a
  dev server?*
- *Why does the login survive a weekly re-sign but not a change of Apple ID?*

## Task 9e.1 - Derived state, client state, and the thing in between

The first real bug found by using the sideloaded app in a gym. Two symptoms:

- adding an exercise to a **freestyle** workout did nothing at all, online;
- sets logged offline in that workout "showed pending" and were then gone.

### The data model, and the gap it leaves

A session has no session-exercise table, on purpose. Its exercises *are* its
sets: `toSessionDetailView` groups the `SetLog` rows by exercise and returns
that. So "which exercises are in this workout" is **derived state**, and an
exercise you opened but did not lift leaves no trace - which is the behaviour
you want.

The gap is the interval between "added" and "first set logged". In that window
the exercise exists only on the device. Task 9c knew this and kept a list of
added exercise **ids** in `useState`. The ids were the mistake:

```ts
for (const id of addedExerciseIds) {
  const entry = logged.get(id);   // logged = Map built from session.exercises
  if (!entry) continue;           // ← always true for an unlogged exercise
  ...
}
```

`logged` is built from the server's `session.exercises`, which by definition
cannot contain an exercise with no sets. So the branch meant to render a
freshly added exercise could never fire. On a split day the `plan` supplied
the object and the card appeared anyway, which is why PPL looked fine; a
freestyle session has no plan, so every added exercise was dropped, the card
never rendered, and there was no Log button to log it with.

**The bug was in the test suite too, as an assertion:**

```
it('drops an added id with no exercise data behind it', () => {
  expect(buildWorkoutCards(session(), ['ghost'])).toEqual([]);
});
```

That reads as defensive programming. It is actually the bug written down and
blessed - "the server has never heard of this exercise" is the *normal* state
of a freshly added one, not an error. Worth remembering: a test can lock a bug
in place just as firmly as it can catch one.

### Why the architect's theory was wrong, and why that mattered

The working theory was that a refetch (`refetchOnReconnect`,
`refetchOnWindowFocus`, an invalidation) overwrote the client's list with
server data that had none. Plausible - it is the classic version of this bug -
and refuted in about ten minutes by reading `buildWorkoutCards` and then by a
test that failed *before any refetch happened*. The card never existed, so
nothing had to overwrite anything.

That distinction changed the fix. A refetch-overwrite bug is fixed by moving
the list somewhere a refetch cannot reach. This bug needed the list to carry
**whole exercise objects** rather than ids, because the real problem was that
the renderer had to ask the server for something only the client knew.

### The fix: two sources, merged and de-duplicated

`buildWorkoutCards(session, addedExercises)` now takes
`SessionExerciseInfo[]`, and the three groups are:

1. the plan, in plan order (split sessions);
2. everything with sets, in first-logged order (from the server);
3. locally added exercises not already covered by 1 or 2.

The added list lives in `src/workout/added-exercises.ts`: a module-level
`Map<sessionId, SessionExerciseInfo[]>` read through `useSyncExternalStore`,
cleared when the workout is finished or discarded. Outside React, so a remount
cannot lose it (opening an exercise's history and coming back used to wipe the
list); outside the query cache, so a refetch cannot overwrite it. The
architect's instinct about *where* to keep it was right even though the
diagnosis was not.

### The second half: an error nobody could see

The offline symptom pointed at a different problem, and the honest answer is
that I could not reproduce it as a separate fault - once a card exists, a set
queued offline resumes and POSTs by itself, which `freestyle.test.tsx` proves
without calling `resumePausedMutations` by hand. The likeliest explanation is
that it was the same bug: no card, no set.

But reading for it found a real defect next door. Sets were logged with

```ts
logSetMutation.mutate(input, { onError: showError });
```

Those per-call callbacks are attached to the **observer** that `useMutation`
creates, not to the mutation. A mutation outliving its observer is the whole
basis of offline queueing - so a set that failed after the screen unmounted
reported its failure to a callback that no longer existed. Silent data loss,
in the one case where the user is least able to notice.

Both callbacks moved onto the mutation's own options, where they run wherever
the mutation finishes, and a failure is written to a second store
(`failed-sets.ts`) that the screen renders as a banner naming the lift and the
numbers, with **Retry** and **Discard**. Retry re-sends the original
`LogSetInput`, including the id minted on the first tap, so it cannot
duplicate a set whose response was merely lost.

### What I checked and did not change

Two things I expected to be broken and proved were not, by reading query-core
rather than guessing:

- **A paused mutation is not garbage-collected when the screen unmounts.**
  `Mutation.removeObserver` does call `scheduleGc()` unconditionally, which
  looks alarming, but `optionalRemove` refuses to evict a mutation whose
  status is `pending` - and a paused mutation is pending. I had already added
  `gcTime: Infinity` with a confident comment about data loss before checking;
  the check showed the comment was fiction, so the change came back out. A
  test now pins the behaviour, with a real delay between unmount and
  reconnect, because without the delay the test wins the race by accident and
  proves nothing.
- **`setMutationDefaults` is not needed for resumption.** A mutation stores
  its own `mutationFn`, so `resumePausedMutations` can replay it with no
  component mounted. Defaults registered on the client matter when mutations
  are *rehydrated* from a persister after the app is killed - which this app
  does not do, and which stays on the limitations list.

The past-session screen (`app/(app)/history/[sessionId].tsx`) has no version
of this bug: it renders `data.exercises` directly and has no add-exercise
flow, which is correct - a finished workout's exercises really are its sets.

### Questions I should be able to answer

- *What is derived state, and where does this app derive a session's exercise
  list from?*
- *Why did the same code work on a split day and fail on a freestyle workout?*
- *How can a passing test suite contain the bug?*
- *Where do `mutate(vars, { onError })` callbacks live, and when do they never
  run?*
- *Why can Retry on a failed set never create a duplicate?*
- *What is the difference between a mutation being paused and being garbage
  collected?*

## Task 10 (R1) - The keyboard, and a comment that was the bug

The Android test pass started before the phone arrived, by reading the code
for things iOS had been hiding. The first finding was the biggest, and it was
sitting in a comment that explained itself confidently and wrongly.

### The idiom

Two screens, `login.tsx` and `register.tsx`, avoided the keyboard like this:

```tsx
<KeyboardAvoidingView
  // iOS slides the whole view up so the keyboard cannot cover the
  // button; Android resizes the window itself, so 'height' is right
  // there and 'padding' double-counts.
  behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
>
```

That comment is the single most copied piece of React Native folklore, and it
used to be true. `android:windowSoftInputMode="adjustResize"` really did
resize the window, so Android really did need less help than iOS.

**Edge-to-edge ended it.** Android apps built with Expo have been edge-to-edge
since SDK 54, with no opt-out, and an edge-to-edge window does not resize when
the keyboard opens - the keyboard is an inset, not a change in window size. So
`adjustResize` has nothing to act on. The platform that used to need the least
help now needs the most, and the branch gives it the least.

Expo's keyboard-handling guide is direct about the replacement: set a
`behavior` on both platforms, and `padding` usually works best. It shows no
`Platform.OS` branch at all.

### The other half: the screens with no avoider

The branch being wrong mattered less than where it was. `login` and `register`
were the *only* two screens that had any keyboard handling. Every input on the
path the app exists for had none:

- the weight and reps fields on the active workout screen
- the set editor, used by both the live session and session history
- the session notes field
- split renaming, day renaming, target editing

iOS tolerated this. Android would not have.

### The fix, and why it went in `Screen` rather than per screen

The first attempt wrapped the session screen's `ScrollView` by hand. That was
reverted. Opting in per screen is what had just been shown to fail - the
screens that most needed an avoider were exactly the ones whose authors did
not add one, and there is no check anywhere that would say so.

So `KeyboardAvoider` went inside `Screen`, the component every screen already
starts with, and the two hand-rolled ones were deleted. One wrapper, 24 usages,
nothing to remember.

It is free on a screen with no input: `padding` adds bottom padding equal to
the keyboard height, and with nothing focused there is no keyboard and the
padding is zero. Headers stay put because the padding lands at the bottom of
the wrapper rather than as an offset on the children.

### The pan trap, checked rather than assumed

`padding` and `android.softwareKeyboardLayoutMode: 'pan'` must never be
combined: the window pans *and* the view pads, so the input rises twice. The
project's `app.json` does not set the key, and rather than assume what that
means, the installed SDK's own types answered it:

```
softwareKeyboardLayoutMode?: 'resize' | 'pan';   // "Defaults to resize"
```

Default `resize`, so the trap is not armed and no config change was needed.
Reading the dependency's types beat both guessing and searching.

### Testing a layout prop, and three dead ends

The test had to catch "someone reintroduces the platform branch", in a suite
that runs entirely under `jest-expo/ios` against a project whose CI never
builds an Android binary. Three attempts failed first, each instructively:

1. `screen.root.props.behavior` - `undefined`. `behavior` is consumed by
   `KeyboardAvoidingView` and never reaches the host view. An assertion on it
   would have *passed while reading nothing*, which is worse than failing.
2. `screen.UNSAFE_getByType(KeyboardAvoidingView)` - removed in RNTL 14, so
   the composite element is simply not reachable.
3. A manual `view.unmount()` inside a loop - collided with RNTL's own cleanup
   and left every later render in the file detached, reported as
   `view.root` being `null` two tests away from the cause.

What worked was asking what the component *renders*, and measuring it:

```
behavior="padding"   ->  [{ flex: 1 }, { paddingBottom: 0 }]
behavior="height"    ->  { flex: 1 }
behavior="position"  ->  { flex: 1 }
no behavior          ->  { flex: 1 }
```

Only `padding` produces a `paddingBottom` entry. Asserting that is a real
behavioural check rather than a restatement of the source - and it was proved
to be one by putting the bad idiom back and watching the Android case go red.
A guard that has never been seen to fail is not yet a guard.

### What is still unverified

All of this is reasoning plus documentation. None of it has met an Android
phone. The checklist in `docs/ANDROID-TEST-PASS.md` exists because reading
code is how the Android bugs were *found*, not how they will be confirmed
fixed.

### Questions I should be able to answer

- *Why does edge-to-edge stop `adjustResize` from working?*
- *Why is `behavior="height"` on Android no longer the right answer, and what
  changed?*
- *Why does combining `padding` with `softwareKeyboardLayoutMode: 'pan'` move
  an input twice?*
- *Why is a shared wrapper in `Screen` a better fix here than adding a
  `KeyboardAvoidingView` to each screen that needs one?*
- *Why would asserting `props.behavior` have been a test that proves nothing?*
- *What does it mean to verify a test by deliberately breaking the code?*
