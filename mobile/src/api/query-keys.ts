/**
 * Every query key in the app, in one place.
 *
 * **Why a factory and not inline arrays.** The cache is keyed by a *value*,
 * not by the hook that wrote it, so two hooks that spell the same array share
 * one cache entry whether they meant to or not. Centralising the spelling is
 * what makes an invalidation after a mutation impossible to miss by a typo.
 *
 * **The array form is hierarchical, and that is the sharp edge.** TanStack
 * Query matches partially: `invalidateQueries({ queryKey: ['exercises'] })`
 * matches `['exercises', 'list']` and `['exercises', 'detail', id]` too,
 * because the short key is a *prefix* of the long ones. That is the feature
 * that makes "refetch everything about exercises" one line.
 *
 * **The rule this file enforces: one key, one data shape.** Task 9d.2 was a
 * crash from breaking it. `useRecentSessions` (a plain `useQuery`, storing a
 * `SessionSummary[]`) and `useSessionHistory` (a `useInfiniteQuery`, storing
 * `{ pages, pageParams }`) both used `['sessions', 'history']`. Whichever
 * screen mounted second found the other's shape sitting in the cache, and
 * `InfiniteQueryObserver`'s constructor reads `data.pages.length` with no
 * guard - so opening History after the Workout tab threw
 * `Cannot read property 'length' of undefined` before a single render.
 *
 * Hence `infinite` below: the two paginated reads have their own namespace,
 * and a plain key can never equal or prefix one of them. `shared-cache.test`
 * asserts that for every key in this file, so a new hook that reuses a
 * namespace with a different shape fails a test rather than a phone.
 *
 * A **prefix invalidation is still safe** across shapes - invalidating marks
 * a query stale and refetches it through its own `queryFn`, so an infinite
 * query refetches its pages correctly. Only a `setQueryData` /
 * `setQueriesData` *write* can put the wrong shape in a key, so those are
 * only ever used here with a fully specific key and a matching value.
 */
export const queryKeys = {
  me: ['auth', 'me'] as const,

  exercises: ['exercises'] as const,
  exerciseList: () => ['exercises', 'list'] as const,
  /** One exercise by id, including archived ones (the list excludes those). */
  exerciseDetail: (exerciseId: string) =>
    ['exercises', 'detail', exerciseId] as const,
  /**
   * "Last time" for a set of exercises. The ids are part of the key *sorted*,
   * so the same batch requested in a different order is one cache entry rather
   * than two.
   */
  lastPerformance: (exerciseIds: readonly string[]) =>
    [
      'exercises',
      'last-performance',
      [...exerciseIds].sort().join(','),
    ] as const,

  splits: ['splits'] as const,
  /** The summaries shown on the Splits tab. */
  splitList: () => ['splits', 'list'] as const,
  /** One split's whole tree. Separate from the list so a day rename does not
   *  refetch every summary, and a rename does not refetch every tree. */
  splitDetail: (splitId: string) => ['splits', 'detail', splitId] as const,

  sessions: ['sessions'] as const,
  /** The one in-progress session, or null. Polled on focus. */
  sessionActive: () => ['sessions', 'active'] as const,
  sessionDetail: (sessionId: string) =>
    ['sessions', 'detail', sessionId] as const,
  /**
   * One page of recent sessions, used only to guess the next split day.
   * A plain array - deliberately *not* the history key below.
   */
  sessionRecent: () => ['sessions', 'recent'] as const,

  /**
   * Infinite queries. Everything under this namespace stores
   * `{ pages, pageParams }` and nothing else may be written here.
   */
  sessionHistory: () => ['sessions', 'infinite', 'history'] as const,
  /** One lift's full history, paginated. Every page under this one key. */
  exerciseHistory: (exerciseId: string) =>
    ['exercises', 'infinite', 'history', exerciseId] as const,
};
