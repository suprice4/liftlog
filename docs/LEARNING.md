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

Note what is deliberately *not* idempotent: `POST /sessions/:id/sets`. Logging
the same set twice is a legitimate thing to do — three sets of 60x8 are three
rows — so the server cannot deduplicate it, and the app has to avoid
double-tapping. The distinction is whether a repeat is plausibly a real second
event.

The matching decision on the other side is the 409 from `POST /sessions` while
a session is active. Rather than silently returning the existing session (which
would be a different, sneakier kind of idempotency), it fails loudly and puts
the active session's id in the error body, so the app can ask the user: resume,
or discard?

**Files:** `src/sessions/sessions.service.ts` (`finish`, `create`),
`src/common/filters/all-exceptions.filter.ts` (`extractDetails`)

**Interview questions:**
- Which of our endpoints are idempotent, and why is `POST .../sets` not?
- Why return a 409 with the active session rather than just returning it?
