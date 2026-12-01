/**
 * `npm run smoke -- <baseUrl>` - drive one whole user journey against a live
 * deployment and exit non-zero if any part of it is wrong.
 *
 *   npm run smoke -- https://liftlog-api.onrender.com
 *   npm run smoke -- http://localhost:3000
 *
 * This is not a replacement for the e2e suite. The e2e suite proves the
 * *logic* against a database; this proves that a particular deployed URL is
 * actually serving that logic - that the build shipped, the env vars are
 * right, the migrations ran, the seed ran, and the proxy in front of it is
 * passing bodies and headers through intact. Those are exactly the things a
 * passing test suite cannot tell you.
 *
 * It creates one disposable account and deletes it at the end through the
 * public API, so running it against production leaves nothing behind. The
 * cleanup is in a `finally`, so it also runs when a step fails partway.
 */
import { randomUUID } from 'node:crypto';

// ---------------------------------------------------------------- plumbing

const COLD_START_BUDGET_MS = 90_000;
const HEALTH_POLL_INTERVAL_MS = 3_000;
/** Generous: a free instance cold-starting is slow, not broken. */
const REQUEST_TIMEOUT_MS = 30_000;

let baseUrl = '';
let token = '';
let failures = 0;
let stepNumber = 0;
/** Set when we abandon the run early, rather than failing a single step. */
let stopped = '';

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

class StepFailure extends Error {}

/** Thrown for a mismatch we want reported as a clean failure, not a stack. */
function check(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new StepFailure(message);
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  auth?: boolean;
  /** Expected status. Omit to accept any and let the step assert it. */
  expect?: number;
}

interface Response<T> {
  status: number;
  body: T;
}

async function call<T>(
  path: string,
  options: RequestOptions = {},
): Promise<Response<T>> {
  const { method = 'GET', body, auth = true, expect } = options;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (auth) {
    check(token, `No token yet, but ${method} ${path} needs one`);
    headers.Authorization = `Bearer ${token}`;
  }

  let response: globalThis.Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error: unknown) {
    throw new StepFailure(
      `${method} ${path} did not complete: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  // 204 has no body, and a proxy error page is HTML rather than JSON, so
  // neither can be fed to .json() blindly.
  const text = await response.text();
  let parsed: unknown = undefined;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new StepFailure(
        `${method} ${path} returned ${response.status} with a non-JSON body: ` +
          `${text.slice(0, 200)}`,
      );
    }
  }

  if (expect !== undefined && response.status !== expect) {
    throw new StepFailure(
      `${method} ${path} expected ${expect}, got ${response.status}` +
        (parsed === undefined ? '' : ` - ${JSON.stringify(parsed)}`),
    );
  }

  return { status: response.status, body: parsed as T };
}

/** Runs one named step, prints its verdict, and keeps going on failure. */
async function step(name: string, body: () => Promise<string | void>) {
  stepNumber += 1;
  const label = `${String(stepNumber).padStart(2, ' ')}. ${name}`;
  const startedAt = Date.now();

  try {
    const detail = await body();
    const ms = Date.now() - startedAt;
    console.log(`  PASS  ${label}  (${ms}ms)${detail ? ` - ${detail}` : ''}`);
  } catch (error: unknown) {
    failures += 1;
    const ms = Date.now() - startedAt;
    const message =
      error instanceof StepFailure
        ? error.message
        : error instanceof Error
          ? `${error.name}: ${error.message}`
          : String(error);
    console.log(`  FAIL  ${label}  (${ms}ms)`);
    console.log(`        ${message}`);
  }
}

// ------------------------------------------------------------------- types

interface HealthBody {
  status?: string;
  /** "up" when SELECT 1 succeeded. The field is `db`, not `database`. */
  db?: string;
}
interface AuthBody {
  accessToken: string;
  user: { id: string; email: string };
}
interface ExerciseBody {
  id: string;
  name: string;
  isCustom: boolean;
}
interface SplitBody {
  id: string;
  days: { id: string; name: string }[];
}
interface SessionBody {
  id: string;
  endedAt: string | null;
  workingSetCount: number;
  totalVolumeKg: number;
}
interface LastPerformanceBody {
  items: {
    exerciseId: string;
    lastPerformance: {
      sessionId: string;
      sets: { reps: number }[];
      topSet: { weight: number; reps: number };
    } | null;
  }[];
}

// -------------------------------------------------------------------- main

async function waitForHealth(): Promise<string> {
  const deadline = Date.now() + COLD_START_BUDGET_MS;
  let attempts = 0;
  let lastProblem = 'no attempt made';

  while (Date.now() < deadline) {
    attempts += 1;
    try {
      const response = await fetch(`${baseUrl}/health`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const body = (await response.json().catch(() => ({}))) as HealthBody;

      if (response.status === 200) {
        return `ready after ${attempts} attempt(s), db "${
          body.db ?? 'unknown'
        }"`;
      }
      // 503 is /health doing its job: the app is up but SELECT 1 failed,
      // which usually means a paused Supabase project rather than a bad
      // deploy. Worth distinguishing in the output.
      lastProblem = `HTTP ${response.status}${
        body.db ? ` (db: ${body.db})` : ''
      }`;
    } catch (error: unknown) {
      lastProblem = error instanceof Error ? error.message : String(error);
    }

    await sleep(HEALTH_POLL_INTERVAL_MS);
  }

  throw new StepFailure(
    `still not healthy after ${Math.round(COLD_START_BUDGET_MS / 1000)}s ` +
      `and ${attempts} attempt(s). Last problem: ${lastProblem}`,
  );
}

async function main(): Promise<void> {
  const argument = process.argv[2];
  if (!argument) {
    console.error(
      '\n  Usage: npm run smoke -- <baseUrl>\n' +
        '  e.g.   npm run smoke -- https://liftlog-api.onrender.com\n',
    );
    process.exit(1);
  }

  try {
    const parsed = new URL(argument);
    // Trailing slashes would produce "//health".
    baseUrl = parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    console.error(`\n  "${argument}" is not a valid URL.\n`);
    process.exit(1);
  }

  // Unique per run, so repeated runs never collide on the unique email index
  // and two runs can overlap.
  const email = `smoke+${Date.now()}-${randomUUID().slice(0, 8)}@liftlog.test`;
  const password = 'smoke test correct horse battery staple';

  console.log(`\n  LiftLog smoke test`);
  console.log(`  target  ${baseUrl}`);
  console.log(`  account ${email}\n`);

  let userId = '';
  let benchId = '';
  let sessionId = '';

  try {
    await step(
      `wait for /health (up to ${COLD_START_BUDGET_MS / 1000}s cold start)`,
      waitForHealth,
    );

    // Everything below needs the app to be up. Without a token there is
    // nothing to test, so stop rather than cascade a dozen failures.
    await step('register a disposable account', async () => {
      const { body } = await call<AuthBody>('/auth/register', {
        method: 'POST',
        auth: false,
        body: { email, password },
        expect: 201,
      });
      check(body.accessToken, 'no accessToken in the register response');
      check(body.user?.id, 'no user.id in the register response');
      token = body.accessToken;
      userId = body.user.id;
      return `user ${userId}`;
    });

    if (!token) {
      throw new StepFailure(
        'cannot continue without a token - the remaining steps were skipped',
      );
    }

    await step('GET /auth/me returns that account', async () => {
      const { body } = await call<AuthBody['user']>('/auth/me', {
        expect: 200,
      });
      check(
        body.id === userId,
        `/auth/me returned ${body.id}, expected ${userId}`,
      );
      check(
        body.email === email,
        `/auth/me returned ${body.email}, expected ${email}`,
      );
      // The hash must never be in a response, on any deployment.
      check(
        !('passwordHash' in (body as Record<string, unknown>)),
        'passwordHash present in the /auth/me response',
      );
      return email;
    });

    await step('GET /exercises has the 35 seeded defaults', async () => {
      const { body } = await call<ExerciseBody[]>('/exercises', {
        expect: 200,
      });
      check(Array.isArray(body), 'the exercises response is not an array');
      const defaults = body.filter((exercise) => !exercise.isCustom);
      // The assertion that proves the seed ran on *this* database. A fresh
      // prod database with migrations but no seed returns 0 here.
      check(
        defaults.length === 35,
        `expected 35 default exercises, found ${defaults.length}` +
          (defaults.length === 0
            ? ' - has npm run db:prod:deploy been run?'
            : ''),
      );
      const bench = body.find(
        (exercise) => exercise.name === 'Barbell Bench Press',
      );
      check(bench, 'no "Barbell Bench Press" in the library');
      benchId = bench.id;
      return `${defaults.length} defaults`;
    });

    let pushDayId = '';
    await step('POST /splits builds a split with a day', async () => {
      const { body } = await call<SplitBody>('/splits', {
        method: 'POST',
        body: {
          name: 'Smoke PPL',
          days: [
            {
              name: 'Push',
              exercises: [
                {
                  exerciseId: benchId,
                  targetSets: 3,
                  targetRepsMin: 8,
                  targetRepsMax: 12,
                },
              ],
            },
          ],
        },
        expect: 201,
      });
      check(body.days?.length === 1, 'the split came back without its day');
      pushDayId = body.days[0].id;
      return `split ${body.id}`;
    });

    await step('POST /sessions starts a workout from that day', async () => {
      const { body } = await call<SessionBody>('/sessions', {
        method: 'POST',
        body: { splitDayId: pushDayId },
        expect: 201,
      });
      sessionId = body.id;
      check(body.endedAt === null, 'a new session should not be finished');
      return `session ${sessionId}`;
    });

    // The headline behaviour from Task 7, and the one most likely to be
    // broken by a proxy or a redeploy: the same id twice must not double-log.
    const idempotencyKey = randomUUID();
    const setBody = {
      id: idempotencyKey,
      exerciseId: benchId,
      weight: 80,
      reps: 5,
      rpe: 8,
    };

    await step('POST a set with a client-generated id -> 201', async () => {
      const { body } = await call<SessionBody>(`/sessions/${sessionId}/sets`, {
        method: 'POST',
        body: setBody,
        expect: 201,
      });
      check(
        body.workingSetCount === 1,
        `expected 1 working set, got ${body.workingSetCount}`,
      );
      check(
        body.totalVolumeKg === 400,
        `expected 400kg of volume, got ${body.totalVolumeKg}`,
      );
      return `set ${idempotencyKey}`;
    });

    await step('retry the identical set -> 200, nothing created', async () => {
      const { body } = await call<SessionBody>(`/sessions/${sessionId}/sets`, {
        method: 'POST',
        body: setBody,
        expect: 200,
      });
      // The real assertion: a replay must not add a second set.
      check(
        body.workingSetCount === 1,
        `the retry created a duplicate - working sets went to ${body.workingSetCount}`,
      );
      return 'still 1 set';
    });

    await step('reusing the id with different numbers -> 409', async () => {
      await call(`/sessions/${sessionId}/sets`, {
        method: 'POST',
        body: { ...setBody, reps: 6 },
        expect: 409,
      });
      return 'id correctly rejected';
    });

    await step('POST /sessions/:id/finish', async () => {
      const { body } = await call<SessionBody>(
        `/sessions/${sessionId}/finish`,
        { method: 'POST', expect: 200 },
      );
      check(body.endedAt !== null, 'the finished session has no endedAt');
      return `ended ${body.endedAt}`;
    });

    await step('"last time" reports that set', async () => {
      const { body } = await call<LastPerformanceBody>(
        `/exercises/last-performance?exerciseIds=${benchId}`,
        { expect: 200 },
      );
      check(body.items?.length === 1, 'expected exactly one item back');
      const last = body.items[0].lastPerformance;
      check(last, 'lastPerformance is null for the set we just logged');
      check(
        last.sessionId === sessionId,
        `last performance points at ${last.sessionId}, expected ${sessionId}`,
      );
      check(
        last.topSet.weight === 80 && last.topSet.reps === 5,
        `topSet is ${last.topSet.weight}x${last.topSet.reps}, expected 80x5`,
      );
      return `80kg x 5`;
    });
  } catch (error: unknown) {
    // A throw out here (rather than inside a step) means we chose to abandon
    // the run. It is not a step, so it must not be counted as one - it gets
    // its own line in the summary instead.
    stopped = error instanceof Error ? error.message : String(error);
    console.log(`  STOP  ${stopped}`);
  } finally {
    // Always, even after a failure: a smoke run must not leave accounts in
    // production. This is also the last functional step - it exercises
    // DELETE /users/me, the Apple-mandated deletion path.
    if (token) {
      await step('DELETE /users/me cleans up', async () => {
        await call('/users/me', {
          method: 'DELETE',
          body: { password },
          expect: 204,
        });
        // Prove it really went: the token must stop working.
        const after = await call('/auth/me');
        check(
          after.status === 401,
          `the token still works after deletion (got ${after.status})`,
        );
        return 'account gone, token dead';
      });
    } else {
      console.log('  SKIP  DELETE /users/me - never got a token');
    }
  }

  console.log('');
  if (failures === 0 && !stopped) {
    console.log(`  ${stepNumber}/${stepNumber} steps passed.\n`);
    process.exit(0);
  }

  const passed = stepNumber - failures;
  console.log(`  ${passed}/${stepNumber} steps passed, ${failures} FAILED.`);
  if (stopped) {
    console.log(`  Run abandoned early: ${stopped}`);
  }
  console.log('');
  process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
