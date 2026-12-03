import {
  useInfiniteQuery,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { api, call } from './client';
import { queryKeys } from './query-keys';
import type { ExerciseHistoryPage, SessionPage, SessionSummary } from './types';

/**
 * The two paginated history reads, both `useInfiniteQuery`.
 *
 * **How an infinite query maps onto the backend's cursor.** A normal
 * `useQuery` holds one value per key. An infinite query holds a *list* of
 * pages under one key, plus the parameter each page was fetched with:
 *
 *   { pages: [page1, page2, ...], pageParams: [undefined, cursor1, ...] }
 *
 * Three things wire it to the API:
 *
 * - `initialPageParam` - what to pass for the first page. `undefined` here,
 *   because `GET /sessions` with no cursor means "from the newest".
 * - `queryFn({ pageParam })` - fetch *that* page. The parameter is the cursor.
 * - `getNextPageParam(lastPage)` - read the next cursor out of the page just
 *   received, or return `undefined`/`null` to say there is no next page.
 *
 * The backend returns exactly that: `nextCursor` is a string while more rows
 * exist and `null` on the last page. So `getNextPageParam` is one field read,
 * and `hasNextPage` falls out of it - TanStack Query treats a nullish next
 * parameter as "the end", which is why the server's `null` needs no mapping.
 *
 * `fetchNextPage` then appends to `pages`, which is what the list's
 * `onEndReached` calls. Nothing in the screen tracks a cursor, an offset or a
 * page number.
 */

type SessionHistory = UseInfiniteQueryResult<
  InfiniteData<SessionPage, string | undefined>
>;

export function useSessionHistory(): SessionHistory {
  return useInfiniteQuery({
    queryKey: queryKeys.sessionHistory(),
    queryFn: ({ pageParam }) =>
      call(() =>
        api.GET('/sessions', {
          params: {
            query: pageParam === undefined ? {} : { cursor: pageParam },
          },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    // `?? undefined` rather than returning the null directly: TanStack Query
    // accepts both as "no more pages", but the type parameter is
    // `string | undefined`, and matching it keeps `pageParam` from widening to
    // include null in the queryFn above.
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

type ExerciseHistory = UseInfiniteQueryResult<
  InfiniteData<ExerciseHistoryPage, string | undefined>
>;

export function useExerciseHistory(exerciseId: string): ExerciseHistory {
  return useInfiniteQuery({
    queryKey: queryKeys.exerciseHistory(exerciseId),
    queryFn: ({ pageParam }) =>
      call(() =>
        api.GET('/exercises/{id}/history', {
          params: {
            path: { id: exerciseId },
            query: pageParam === undefined ? {} : { cursor: pageParam },
          },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: exerciseId.length > 0,
  });
}

/**
 * Every session row loaded so far, flattened.
 *
 * Kept separate from the hook, and pure, because the screen wants one list
 * while the cache wants pages. `pages` can be undefined before the first
 * fetch resolves.
 */
export function flattenSessionPages(
  data: InfiniteData<SessionPage, string | undefined> | undefined,
): SessionSummary[] {
  return (data?.pages ?? []).flatMap((page) => page.items);
}

/* ------------------------------------------------------- precise invalidation */

/**
 * Invalidate "last time" for the exercises an edit touched - and only those.
 *
 * The problem this solves: editing a *past* session can change what the
 * workout screen shows as "last time", because that session might be the most
 * recent one. But the last-performance cache is keyed by a whole *batch* of
 * exercise ids (sorted and joined), so there is no single key to invalidate
 * for one exercise.
 *
 * So the match is done by predicate instead: any cached batch that contains
 * one of the affected ids is stale, every other batch is untouched. A
 * blanket `invalidateQueries({ queryKey: ['exercises'] })` would also work,
 * and would also throw away the exercise library and every other batch - on a
 * sleeping free instance, several needless requests.
 *
 * The key-matching itself is the pure `lastPerformanceKeyMatches` below, so it
 * is testable without a QueryClient.
 */
export function invalidateHistoryAfterEdit(
  queryClient: QueryClient,
  { sessionId, exerciseIds }: { sessionId: string; exerciseIds: string[] },
): void {
  void queryClient.invalidateQueries({
    queryKey: queryKeys.sessionDetail(sessionId),
  });
  // The summary row's duration, set count and volume all change with an edit.
  // Two keys, because the same list is read in two shapes: the History tab's
  // pages and the Workout tab's single recent page (see `query-keys.ts`).
  void queryClient.invalidateQueries({
    queryKey: queryKeys.sessionHistory(),
  });
  void queryClient.invalidateQueries({
    queryKey: queryKeys.sessionRecent(),
  });
  void queryClient.invalidateQueries({
    predicate: (query) =>
      lastPerformanceKeyMatches(query.queryKey, exerciseIds),
  });
  for (const exerciseId of exerciseIds) {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.exerciseHistory(exerciseId),
    });
  }
}

/**
 * True if `key` is a last-performance key whose batch includes any of
 * `exerciseIds`.
 *
 * The key's last element is the sorted, comma-joined id list built by
 * `queryKeys.lastPerformance`. Reading it back is a little bit of coupling,
 * which is why both live next to their tests: if the key shape changes, this
 * function's test fails rather than a screen silently going stale.
 */
export function lastPerformanceKeyMatches(
  key: QueryKey,
  exerciseIds: readonly string[],
): boolean {
  if (key[0] !== 'exercises' || key[1] !== 'last-performance') return false;
  const joined = key[2];
  if (typeof joined !== 'string') return false;

  const batch = new Set(joined.split(','));
  return exerciseIds.some((id) => batch.has(id));
}
