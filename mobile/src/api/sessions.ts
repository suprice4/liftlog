import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationOptions,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { api, call, callEmpty } from './client';
import { ApiError, describeApiError } from './errors';
import { clearFailedSet, recordFailedSet } from '@/workout/failed-sets';
import { queryKeys } from './query-keys';
import type {
  Rpe,
  SessionDetail,
  SessionSummary,
  UpdateSetBody,
} from './types';

/**
 * Sessions: starting one, logging sets into it, and finishing it.
 *
 * Two things make this file different from splits.ts.
 *
 * **Every set write returns the whole session.** That was a deliberate backend
 * choice in Task 6 - the active-workout screen re-renders its totals after
 * every tap - and it means the response can be written straight into the cache
 * with `setQueryData` instead of triggering a refetch. One request per logged
 * set, not two, which on gym wifi is the difference between instant and
 * sluggish.
 *
 * **Logging a set is the only retrying mutation in the app.** See `useLogSet`.
 */

/* ------------------------------------------------------------------ queries */

/**
 * The active session, or `{ session: null }`.
 *
 * `staleTime: 0` because this is the question the Workout tab asks every time
 * it is focused, and a stale answer is the one thing it must not give: showing
 * "Start workout" to someone with a session running loses their sets.
 */
export function useActiveSession(): UseQueryResult<{
  session: SessionDetail | null;
}> {
  return useQuery({
    queryKey: queryKeys.sessionActive(),
    queryFn: () => call(() => api.GET('/sessions/active', {})),
    staleTime: 0,
  });
}

export function useSession(
  sessionId: string | undefined,
): UseQueryResult<SessionDetail> {
  return useQuery({
    queryKey: queryKeys.sessionDetail(sessionId ?? 'none'),
    queryFn: () =>
      call(() =>
        api.GET('/sessions/{sessionId}', {
          params: { path: { sessionId: sessionId as string } },
        }),
      ),
    enabled: Boolean(sessionId),
  });
}

/**
 * Recent sessions, used only to guess which day to suggest next.
 *
 * One page of 20 is plenty for that: the most recent session in a given split
 * is almost always within the last handful. Task 9d adds the paginated history
 * screen proper, which will want the cursor.
 */
export function useRecentSessions(): UseQueryResult<SessionSummary[]> {
  return useQuery({
    // `sessionRecent`, **not** `sessionHistory`: that one belongs to the
    // History tab's `useInfiniteQuery`, which stores `{ pages, pageParams }`
    // under it. Sharing the key crashed the History tab (Task 9d.2).
    queryKey: queryKeys.sessionRecent(),
    queryFn: async () => {
      const page = await call(() =>
        api.GET('/sessions', { params: { query: { limit: 20 } } }),
      );
      return page.items;
    },
  });
}

/* -------------------------------------------------------- session lifecycle */

/**
 * Start a session, optionally from a split day.
 *
 * The 409 is not caught here. It carries `details.activeSessionId` and
 * `startedAt`, which is the whole reason the backend has an opt-in `details`
 * channel - the screen needs to offer "resume that one" or "discard it", and
 * for that it needs the id. `activeSessionIdFromError` below reads it back out.
 */
export function useStartSession(): UseMutationResult<
  SessionDetail,
  Error,
  { splitDayId?: string }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { splitDayId?: string }) =>
      call(() => api.POST('/sessions', { body })),
    onSuccess: (session) => cacheSession(queryClient, session),
  });
}

/**
 * The id of the session that is already running, out of a 409's `details`.
 *
 * Returns null for anything else, including a 409 from somewhere else and a
 * `details` object whose shape has changed - this reads an `unknown` out of a
 * JSON body, so every step is checked.
 */
export function activeSessionIdFromError(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.statusCode !== 409) return null;
  const id = error.details?.activeSessionId;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

export function useFinishSession(): UseMutationResult<
  SessionDetail,
  Error,
  { sessionId: string }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId }: { sessionId: string }) =>
      call(() =>
        api.POST('/sessions/{sessionId}/finish', {
          params: { path: { sessionId } },
        }),
      ),
    onSuccess: (session) => {
      queryClient.setQueryData(queryKeys.sessionDetail(session.id), session);
      // The session is over, so "active" is now null. Written directly rather
      // than invalidated: the answer is known, and a refetch here would race
      // the navigation away from the screen.
      queryClient.setQueryData(queryKeys.sessionActive(), { session: null });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.sessionHistory(),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.sessionRecent(),
      });
    },
  });
}

/** Discard: deletes the session and its sets outright. */
export function useDeleteSession(): UseMutationResult<
  void,
  Error,
  { sessionId: string }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId }: { sessionId: string }) =>
      callEmpty(() =>
        api.DELETE('/sessions/{sessionId}', {
          params: { path: { sessionId } },
        }),
      ),
    onSuccess: (_data, { sessionId }) => {
      queryClient.removeQueries({
        queryKey: queryKeys.sessionDetail(sessionId),
      });
      queryClient.setQueryData(queryKeys.sessionActive(), { session: null });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.sessionHistory(),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.sessionRecent(),
      });
    },
  });
}

/**
 * Session notes. Called from a debounced effect, so it fires on a pause in
 * typing rather than per keystroke.
 */
export function useUpdateNotes(
  sessionId: string,
): UseMutationResult<SessionDetail, Error, { notes: string }> {
  return useMutation({
    mutationFn: ({ notes }: { notes: string }) =>
      call(() =>
        api.PATCH('/sessions/{sessionId}', {
          params: { path: { sessionId } },
          body: { notes },
        }),
      ),
    /**
     * Deliberately *not* written into the cache on success. The response holds
     * the notes as the server now has them, and writing that back while the
     * user is still typing would yank the cursor to the end of a stale
     * string. The TextInput owns the draft; the server owns the saved copy.
     */
  });
}

/* ------------------------------------------------------------------- sets */

export interface LogSetInput {
  /**
   * The client-generated UUID, created when the user taps Log and **reused by
   * every retry of that tap**. This is the whole idempotency mechanism.
   */
  id: string;
  exerciseId: string;
  weight: number;
  reps: number;
  rpe?: Rpe;
  isWarmup: boolean;
}

const LOG_SET_MAX_ATTEMPTS = 3;

/**
 * Log a set. The one retrying mutation in this app, and the reason Task 7
 * exists.
 *
 * **Why retrying is safe here and nowhere else.** Gym wifi drops *responses*,
 * not requests: the server writes the set and the app never hears about it. A
 * blind retry of an ordinary POST would then log the set twice. This request
 * carries `id` - the row's own primary key, generated on the device - so the
 * server can tell a retry from a new set:
 *
 * - unused id            -> 201, created
 * - same id, same values -> 200, nothing created (this was a retry)
 * - same id, different   -> 409 Set id already used
 *
 * The database enforces it, because the id *is* the primary key rather than an
 * entry in a side table, so even two simultaneous retries cannot both insert.
 * That is what makes `retry` safe, and it is a property of this endpoint
 * alone: `POST /sessions` or `POST /splits` have no such key, so a retry there
 * would create a second session or a second split. Hence `retry: 0` as the
 * global default and this opt-in.
 *
 * Three attempts with exponential backoff covers the realistic case - a tunnel
 * or a lift - without leaving a spinner up for a minute. Beyond that, the
 * mutation fails and the id is still in the caller's hands, so pressing Log
 * again re-sends the same id and is still not a duplicate.
 *
 * Offline is handled by a different mechanism: with `onlineManager` wired to
 * NetInfo, a mutation started while offline is *paused* rather than attempted,
 * and resumes on reconnect. Pauses are not retries and do not consume an
 * attempt.
 */
export function useLogSet(
  sessionId: string,
): UseMutationResult<SessionDetail, Error, LogSetInput> {
  const queryClient = useQueryClient();
  return useMutation(logSetMutationOptions(sessionId, queryClient));
}

/**
 * `useLogSet`'s options, as a plain object.
 *
 * Split out from the hook so the retry policy can be tested by executing a
 * real mutation against a mocked client - no renderer, no hooks testing
 * library. The thing worth proving is that three attempts send the *same* id,
 * and that is a property of these options, not of React.
 */
export function logSetMutationOptions(
  sessionId: string,
  queryClient: QueryClient,
): UseMutationOptions<SessionDetail, Error, LogSetInput> {
  return {
    mutationKey: ['sessions', 'log-set', sessionId],
    mutationFn: (input: LogSetInput) =>
      call(() =>
        api.POST('/sessions/{sessionId}/sets', {
          params: { path: { sessionId } },
          body: input,
        }),
      ),
    retry: (failureCount, error) => {
      // `failureCount` is 0-based - it is 0 when deciding whether to retry
      // after the *first* failure - so attempts made so far is
      // `failureCount + 1`. Comparing the raw count against 3 allowed four
      // requests; the test "gives up after three attempts" is what caught it.
      if (failureCount + 1 >= LOG_SET_MAX_ATTEMPTS) return false;
      // A 409 means this id is genuinely taken by a different set, and a 404
      // means the exercise or session is gone: neither improves with time.
      // Only the retryable failures - network, timeout, 429, 5xx - are worth
      // a second attempt, and ApiError already knows which those are.
      return error instanceof ApiError ? error.isRetryable : false;
    },
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    /**
     * Both callbacks live here, on the mutation's **own** options, rather
     * than being passed to `mutate(input, { onSuccess, onError })` at the
     * call site. That is the Task 9e.1 fix for the second half of the bug.
     *
     * Per-call callbacks are attached to the observer that `useMutation`
     * creates. A mutation outlives its observer on purpose - that is what
     * lets a set queued offline finish after the user has navigated away -
     * so an error reported only through a per-call `onError` is lost exactly
     * when it matters most: a set that failed while nobody was looking. These
     * run wherever the mutation finishes.
     */
    onSuccess: (session, input) => {
      cacheSession(queryClient, session);
      // The same id succeeding is what makes an earlier failure moot.
      clearFailedSet(sessionId, input.id);
    },
    onError: (error, input) => {
      recordFailedSet(sessionId, input, describeApiError(error));
    },
  };
}

export function useUpdateSet(
  sessionId: string,
): UseMutationResult<
  SessionDetail,
  Error,
  { setId: string; changes: UpdateSetBody }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      setId,
      changes,
    }: {
      setId: string;
      changes: UpdateSetBody;
    }) =>
      call(() =>
        api.PATCH('/sessions/{sessionId}/sets/{setId}', {
          params: { path: { sessionId, setId } },
          body: changes,
        }),
      ),
    onSuccess: (session) => cacheSession(queryClient, session),
  });
}

/**
 * Delete a set.
 *
 * The odd one out: this endpoint answers **204**, not the session, because
 * deleting renumbers every later set of that exercise and the server would
 * rather hand back nothing than a partially-reasoned diff. So this is the one
 * set write that has to refetch - `invalidateQueries` on both keys - instead
 * of writing the response into the cache. Worth knowing before assuming every
 * set mutation is symmetric.
 */
export function useDeleteSet(
  sessionId: string,
): UseMutationResult<void, Error, { setId: string }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ setId }: { setId: string }) =>
      callEmpty(() =>
        api.DELETE('/sessions/{sessionId}/sets/{setId}', {
          params: { path: { sessionId, setId } },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.sessionDetail(sessionId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.sessionActive(),
      });
    },
  });
}

/**
 * Write a session response into both places that hold it.
 *
 * `setQueryData`, not `invalidateQueries`: the response *is* the new state of
 * the session - the backend returns the whole thing after every set write - so
 * refetching would ask for something already in hand. On a sleeping Render
 * instance that saved request is a visible second.
 *
 * Both keys are written because the active-session query and the detail query
 * hold the same object under different keys. Keeping them in step here is why
 * no screen has to care which one it read from.
 */
function cacheSession(queryClient: QueryClient, session: SessionDetail): void {
  queryClient.setQueryData(queryKeys.sessionDetail(session.id), session);
  if (session.endedAt === null) {
    queryClient.setQueryData(queryKeys.sessionActive(), { session });
  }
}
