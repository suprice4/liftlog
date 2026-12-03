import {
  QueryClient,
  type MutationFunctionContext,
} from '@tanstack/react-query';
import { ApiError } from './errors';
import { queryKeys } from './query-client';
import { activeSessionIdFromError, logSetMutationOptions } from './sessions';
import type { LogSetInput } from './sessions';
import type { SessionDetail } from './types';

/**
 * The client is mocked at the module boundary, so these tests exercise the
 * real mutation options - the real retry predicate, the real request body, the
 * real cache writes - against a fake transport.
 *
 * `call` is replaced with something that just runs the thunk: its own job
 * (unwrapping openapi-fetch's `{ data, error, response }` and normalising
 * failures into ApiError) is covered by client.test.ts and errors.test.ts.
 *
 * **What is deliberately not done here is driving TanStack Query's mutation
 * cache.** An earlier version of this file called
 * `mutationCache.build(...).execute(...)` to watch a real retry happen. It
 * worked, but every built mutation schedules a five-minute gc timeout, and
 * even after clearing the cache the suite kept a Jest *worker* alive - the run
 * passed and then Jest force-killed the worker, which is how a flaky CI job
 * starts. The retry *loop* belongs to the library and is tested there; what
 * belongs to this codebase is the predicate deciding whether to retry and the
 * fact that the id rides in the variables. Both are asserted directly below,
 * with no timers involved.
 */
jest.mock('./client', () => ({
  api: { POST: jest.fn() },
  call: (run: () => Promise<unknown>) => run(),
  callEmpty: (run: () => Promise<unknown>) => run(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('./client') as { api: { POST: jest.Mock } };

const session: SessionDetail = {
  id: 'session-1',
  startedAt: '2026-12-03T10:00:00.000Z',
  endedAt: null,
  durationSeconds: null,
  splitName: 'PPL',
  splitDayName: 'Push',
  exerciseCount: 1,
  workingSetCount: 1,
  totalVolumeKg: 640,
  splitDayId: 'day-1',
  notes: null,
  exercises: [],
};

const input: LogSetInput = {
  id: '3f1b0c8e-0000-4000-8000-000000000001',
  exerciseId: 'exercise-1',
  weight: 80,
  reps: 8,
  isWarmup: false,
};

const apiError = (statusCode: number, kind: 'http' | 'network' = 'http') =>
  new ApiError({ message: `status ${statusCode}`, statusCode, kind });

/** A dropped connection: no status, and retryable. */
const networkFailure = () => apiError(0, 'network');

function options(queryClient = newClient()) {
  return logSetMutationOptions('session-1', queryClient);
}

/**
 * TanStack Query v5 hands `mutationFn` a second argument - the client, the
 * meta and the mutation key - so that a mutation can reach the cache without
 * closing over it. This one ignores it (the set id travels in the variables),
 * but the type requires one, so the tests pass what the retryer would.
 */
function fnContext(): MutationFunctionContext {
  return { client: newClient(), meta: undefined };
}

/**
 * Every QueryClient created here is registered so it can be torn down.
 *
 * This is not housekeeping. `setQueryData` builds a Query, and every Query
 * schedules a garbage-collection timeout - five minutes by default. A client
 * left holding data keeps those timers alive, the Node process with them, and
 * Jest reports "did not exit one second after the test run has completed",
 * which in CI is a hung job rather than a failed one. `clear()` cancels them.
 */
const clients: QueryClient[] = [];

function newClient(): QueryClient {
  const client = new QueryClient();
  clients.push(client);
  return client;
}

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

/** The retry option is a union; this narrows it to the predicate form. */
function retryPredicate(
  retry: ReturnType<typeof options>['retry'],
): (failureCount: number, error: Error) => boolean {
  if (typeof retry !== 'function') {
    throw new Error('expected useLogSet to use a retry predicate');
  }
  return retry as (failureCount: number, error: Error) => boolean;
}

describe('logSetMutationOptions', () => {
  beforeEach(() => {
    api.POST.mockReset();
    api.POST.mockResolvedValue(session);
  });

  it('posts the set to this session', async () => {
    await options().mutationFn?.(input, fnContext());

    expect(api.POST).toHaveBeenCalledWith('/sessions/{sessionId}/sets', {
      params: { path: { sessionId: 'session-1' } },
      body: input,
    });
  });

  /**
   * The point of Task 7, and the reason this mutation may retry at all: the id
   * is part of the *variables*, so every attempt carries the one the UI minted
   * when Log was tapped. A `mutationFn` that generated the id itself would
   * invent a new primary key per attempt and log duplicate sets - which is
   * what this asserts, by calling it the way the retryer does.
   */
  it('sends the same id, byte for byte, on every attempt', async () => {
    const { mutationFn } = options();

    await mutationFn?.(input, fnContext());
    await mutationFn?.(input, fnContext());
    await mutationFn?.(input, fnContext());

    const bodies = api.POST.mock.calls.map(
      (callArgs) => (callArgs[1] as { body: LogSetInput }).body,
    );
    expect(bodies).toHaveLength(3);
    expect(bodies[0]?.id).toBe(input.id);
    // Identical bodies are what make attempts 2 and 3 a 200 replay rather than
    // a 409 "set id already used".
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
  });

  it('does not mint anything itself - the body is the variables', async () => {
    await options().mutationFn?.(input, fnContext());
    const body = (api.POST.mock.calls[0]?.[1] as { body: LogSetInput }).body;
    expect(body).toBe(input);
  });

  describe('the retry predicate', () => {
    const retry = () => retryPredicate(options().retry);

    /**
     * `failureCount` is 0-based: it is 0 when deciding whether to retry after
     * the *first* failure. Comparing it against 3 directly therefore allowed
     * four requests, which is the bug these assertions pin down.
     */
    it('allows exactly three attempts in total', () => {
      expect(retry()(0, networkFailure())).toBe(true); // attempt 2
      expect(retry()(1, networkFailure())).toBe(true); // attempt 3
      expect(retry()(2, networkFailure())).toBe(false); // stop
      expect(retry()(3, networkFailure())).toBe(false);
    });

    it('retries the failures that could plausibly succeed later', () => {
      expect(retry()(0, networkFailure())).toBe(true);
      expect(retry()(0, apiError(500))).toBe(true);
      expect(retry()(0, apiError(503))).toBe(true);
      expect(retry()(0, apiError(429))).toBe(true);
    });

    it('does not retry a 409 - that id is genuinely taken by another set', () => {
      expect(retry()(0, apiError(409))).toBe(false);
    });

    it('does not retry the other client errors', () => {
      for (const statusCode of [400, 401, 403, 404]) {
        expect(retry()(0, apiError(statusCode))).toBe(false);
      }
    });

    it('does not retry something that is not an ApiError', () => {
      // Every API failure arrives as an ApiError, so this is a bug somewhere
      // else - retrying it would only repeat the bug.
      expect(retry()(0, new Error('programmer error'))).toBe(false);
    });
  });

  describe('caching the response', () => {
    it('writes the session into both the detail and active keys', () => {
      const queryClient = newClient();
      options(queryClient).onSuccess?.(session, input, undefined, fnContext());

      // Written, not invalidated: the response *is* the new state of the
      // session, so refetching would ask for what is already in hand.
      expect(
        queryClient.getQueryData(queryKeys.sessionDetail('session-1')),
      ).toEqual(session);
      expect(queryClient.getQueryData(queryKeys.sessionActive())).toEqual({
        session,
      });
    });

    it('does not put a finished session in the active-session cache', () => {
      const queryClient = newClient();
      const finished = { ...session, endedAt: '2026-12-03T11:00:00.000Z' };
      options(queryClient).onSuccess?.(finished, input, undefined, fnContext());

      expect(
        queryClient.getQueryData(queryKeys.sessionDetail('session-1')),
      ).toEqual(finished);
      expect(
        queryClient.getQueryData(queryKeys.sessionActive()),
      ).toBeUndefined();
    });
  });

  it('is keyed per session, so useMutationState can count pending sets', () => {
    expect(options().mutationKey).toEqual(['sessions', 'log-set', 'session-1']);
  });
});

describe('activeSessionIdFromError', () => {
  it('reads the id out of a 409 details object', () => {
    const error = new ApiError({
      message: 'A workout is already in progress',
      statusCode: 409,
      kind: 'http',
      details: { activeSessionId: 'session-9', startedAt: 'whenever' },
    });
    expect(activeSessionIdFromError(error)).toBe('session-9');
  });

  it('returns null for a 409 with no usable details', () => {
    for (const details of [
      null,
      {},
      { activeSessionId: 42 },
      { activeSessionId: '' },
    ]) {
      const error = new ApiError({
        message: 'conflict',
        statusCode: 409,
        kind: 'http',
        details: details as Record<string, unknown> | null,
      });
      expect(activeSessionIdFromError(error)).toBeNull();
    }
  });

  it('returns null for anything that is not a 409 ApiError', () => {
    expect(activeSessionIdFromError(new Error('nope'))).toBeNull();
    expect(
      activeSessionIdFromError(
        new ApiError({ message: 'x', statusCode: 400, kind: 'http' }),
      ),
    ).toBeNull();
    expect(activeSessionIdFromError(undefined)).toBeNull();
  });
});
