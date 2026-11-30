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

Not implemented yet. This section gets filled in when the exercises CRUD and
the default-library seed land.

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
