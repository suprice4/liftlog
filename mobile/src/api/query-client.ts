import NetInfo from '@react-native-community/netinfo';
import {
  focusManager,
  onlineManager,
  QueryClient,
} from '@tanstack/react-query';
import { AppState, type AppStateStatus } from 'react-native';
import { ApiError } from './errors';

/**
 * TanStack Query, and why server state does not go in useState or Context.
 *
 * Data that lives on the server is not this app's state - it is a cache of
 * someone else's state. Putting it in `useState` means hand-writing the five
 * things that makes hard every time: loading and error flags, "is this stale",
 * de-duplicating the same request fired by two screens, invalidating after a
 * mutation, and refetching when the app comes back to the foreground. Context
 * is worse, not better: it solves sharing, not freshness, and every consumer
 * re-renders on every byte that changes.
 *
 * TanStack Query keeps a keyed cache outside React, so a component only
 * declares *what* it needs (`useQuery(['exercises'])`) and reads
 * `data/isPending/error` off it. It is the same library as on the web, with
 * the same API; only the "window focus" and "is the device online" signals
 * have to be wired to React Native's own events, which is what this file does.
 *
 * Client state - what is typed in a form, which tab is open - still belongs in
 * useState. The split is "does the server own it".
 */

const MAX_QUERY_RETRIES = 2;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      /**
       * Queries are GETs, which are idempotent, so retrying is free of side
       * effects. Only retry the failures where retrying could work: a dropped
       * connection, a timeout, a 429, a 5xx. Retrying a 404 or a 400 just
       * makes the user wait three times as long for the same answer.
       */
      retry: (failureCount, error) => {
        if (failureCount >= MAX_QUERY_RETRIES) return false;
        return error instanceof ApiError ? error.isRetryable : false;
      },
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      /**
       * Gym data does not change behind your back: nobody else is logging
       * sets to your account. 30s is long enough to make tab switching feel
       * instant, short enough that a change made on another device shows up.
       */
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      /** Wired to AppState below; see startAppFocusTracking. */
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
    mutations: {
      /**
       * Never retry a mutation automatically. A POST that times out may well
       * have succeeded, and a blind retry would log the set twice. Task 7
       * added client-generated set ids precisely so that retrying can be made
       * safe *explicitly*, per endpoint - not as a global default.
       *
       * `useLogSet` is the one mutation that overrides this, because it sends
       * a client-generated primary key and the server answers a replay with
       * 200 instead of creating a second row. Nothing else may.
       */
      retry: 0,
    },
  },
});

/**
 * React Native has no `window`, so TanStack Query's refetch-on-focus never
 * fires on its own. AppState is the equivalent signal: 'active' means the app
 * is in the foreground. Returns the unsubscribe function.
 */
export function startAppFocusTracking(): () => void {
  const handleChange = (status: AppStateStatus): void => {
    focusManager.setFocused(status === 'active');
  };

  const subscription = AppState.addEventListener('change', handleChange);
  return () => subscription.remove();
}

/**
 * Wire TanStack Query's idea of "online" to the device's.
 *
 * Without this, `onlineManager` assumes the app is always online - the gap
 * left open at the end of Task 9a. Two things depend on it:
 *
 * - a mutation with the default `networkMode: 'online'` **pauses** instead of
 *   failing while offline, and resumes when connectivity returns. That is what
 *   turns "log a set in the basement" from an error into a delay.
 * - queries do not fire doomed requests, and refetch on reconnect.
 *
 * `isInternetReachable` is the field that matters, not `isConnected`: gym and
 * hotel wifi routinely associate and then go nowhere, and `isConnected` is
 * true for exactly that case. It is `null` while NetInfo is still probing, and
 * null is treated as online - being optimistic for a second is better than
 * pausing a set the user just logged on a perfectly good connection.
 *
 * Unlike startAppFocusTracking there is nothing to unsubscribe: TanStack
 * Query owns the listener and replaces it if this is called again, so the
 * NetInfo subscription below is torn down by the manager itself.
 */
export function startOnlineTracking(): void {
  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
      setOnline(state.isInternetReachable ?? state.isConnected ?? true);
    }),
  );
}

/**
 * Query keys in one place, so an invalidation after a mutation cannot miss by
 * a typo. The array form is hierarchical: invalidating ['exercises'] also
 * invalidates ['exercises', 'list', ...].
 */
export const queryKeys = {
  me: ['auth', 'me'] as const,
  exercises: ['exercises'] as const,
  exerciseList: () => ['exercises', 'list'] as const,
  /** One exercise by id, including archived ones (the list excludes those). */
  exerciseDetail: (exerciseId: string) =>
    ['exercises', 'detail', exerciseId] as const,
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
  sessionHistory: () => ['sessions', 'history'] as const,
  /**
   * "Last time" for a set of exercises. The ids are part of the key *sorted*,
   * so the same batch requested in a different order is one cache entry rather
   * than two.
   */
  /**
   * One lift's full history, paginated. The pages live under this one key:
   * `useInfiniteQuery` stores every page in a single cache entry.
   */
  exerciseHistory: (exerciseId: string) =>
    ['exercises', 'history', exerciseId] as const,
  lastPerformance: (exerciseIds: readonly string[]) =>
    [
      'exercises',
      'last-performance',
      [...exerciseIds].sort().join(','),
    ] as const,
};
