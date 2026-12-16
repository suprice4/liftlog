import NetInfo from '@react-native-community/netinfo';
import { API_BASE_URL } from './config';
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
 * **The probe is pointed at this app's own API, and that is the fix for a real
 * device bug.** NetInfo decides `isInternetReachable` by fetching a URL, and
 * its default is Google's `generate_204`. On the iPhone X that probe came back
 * failing while the connection was fine, so `isInternetReachable` was `false`
 * - not `null`, so the `??` chain took it - and the whole app believed it was
 * offline: "Offline, sets will sync" during workouts, and, because the picker
 * gated on the same flag, no way to create an exercise at all.
 *
 * Probing `/health` removes a third party from the answer and makes "online"
 * mean the only thing this app actually needs it to mean: *can I reach
 * LiftLog?* A reachable API with an unreachable Google is online for our
 * purposes, and the reverse is useless to us.
 *
 * `reachabilityTest` accepts **any** HTTP response, including a 503. Getting
 * a status back proves the network carried a request and an answer, which is
 * exactly the question `onlineManager` asks; a 503 means the API is awake but
 * its database is not, which is a different problem and already surfaces as a
 * real error from the request itself. Treating it as "offline" would pause
 * mutations that deserve to fail loudly.
 *
 * Unlike startAppFocusTracking there is nothing to unsubscribe: TanStack
 * Query owns the listener and replaces it if this is called again, so the
 * NetInfo subscription below is torn down by the manager itself.
 */
export function startOnlineTracking(): void {
  // Must run before any listener is added: NetInfo reads this configuration
  // when it sets its reachability probe up, not per request.
  NetInfo.configure({
    reachabilityUrl: `${API_BASE_URL}/health`,
    reachabilityTest: async (response) => response.status > 0,
    // `/health` is the backend's only unauthenticated, un-throttled route, so
    // polling it is safe - but there is no reason to be noisy about it.
    reachabilityLongTimeout: 60_000,
    reachabilityShortTimeout: 5_000,
    reachabilityRequestTimeout: 15_000,
  });

  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
      setOnline(state.isInternetReachable ?? state.isConnected ?? true);
    }),
  );
}
