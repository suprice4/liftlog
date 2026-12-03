import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react-native';
import { SafeAreaProvider, type Metrics } from 'react-native-safe-area-context';
import { SettingsProvider } from '@/settings/settings-context';

/**
 * The provider stack every screen test needs, and a QueryClient configured
 * for tests rather than for a phone.
 *
 * **Why the client is rebuilt per test.** The app's client retries GETs and
 * caches for minutes, which in a test means a failure path waits for three
 * retries and a second test sees the first one's data. `retry: false` makes a
 * failing request fail once and immediately, which is what a test asserting
 * the error state wants.
 *
 * **Why the timers matter.** A finished mutation schedules a
 * garbage-collection timeout, five minutes by default, and a query does the
 * same. Those timers keep Node's event loop busy, and Jest waits for the loop
 * to drain before exiting - so a suite with one mutation in it took **five
 * minutes** to finish a run that did four seconds of work. `gcTime: Infinity`
 * schedules no timer at all for queries, `gcTime: 0` drops a settled mutation
 * immediately, and the `afterEach` below clears whatever is left. Same lesson
 * as `sessions.test.ts`: "the tests pass" and "the test process is clean" are
 * different claims.
 *
 * **Why everything here is `await`ed.** In @testing-library/react-native 14
 * - the version for React 19 - `render`, `rerender` and every `fireEvent` are
 * **async**: they wrap the work in an async `act()` so effects and resolved
 * promises are flushed before control comes back. A forgotten `await` returns
 * a Promise, so `result.getByTestId` is "not a function" and `screen` still
 * says "`render` function has not been called" - which is the confusing
 * symptom of the one real mistake.
 *
 * **Why `initialMetrics`.** `SafeAreaProvider` normally measures the device
 * and renders nothing until it has - in Jest it never does, so every screen
 * wrapped in `Screen` would render empty. Passing the iPhone X's real insets
 * skips the measurement, and incidentally means the tests run against the
 * geometry of the target device.
 */
const IPHONE_X_METRICS: Metrics = {
  frame: { x: 0, y: 0, width: 375, height: 812 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const clients: QueryClient[] = [];

export function createTestQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity, staleTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  clients.push(client);
  return client;
}

/**
 * Registered at import time, so every suite that imports this helper gets the
 * teardown without having to remember it.
 */
afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

export async function renderWithProviders(
  ui: React.ReactElement,
  { queryClient = createTestQueryClient() }: { queryClient?: QueryClient } = {},
): Promise<
  RenderResult & {
    queryClient: QueryClient;
    rerenderWithProviders: (next: React.ReactElement) => Promise<void>;
  }
> {
  const wrap = (child: React.ReactElement): React.ReactElement => (
    <SafeAreaProvider initialMetrics={IPHONE_X_METRICS}>
      <QueryClientProvider client={queryClient}>
        <SettingsProvider>{child}</SettingsProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );

  const result = await render(wrap(ui));

  /**
   * Swap the screen out while leaving the providers mounted - which is what
   * navigating away actually does on a phone.
   *
   * `result.unmount()` is not the same thing and gets a test quietly wrong:
   * it tears down the `QueryClientProvider` too, and `QueryClient.unmount()`
   * unsubscribes from `onlineManager`, so nothing can resume a paused
   * mutation afterwards. A test built that way "proves" that queued writes
   * are lost on navigation, when all it has done is switch off the thing that
   * would have replayed them. React reconciles the identical provider
   * elements here, so only the child is unmounted.
   */
  const rerenderWithProviders = async (
    next: React.ReactElement,
  ): Promise<void> => {
    await result.rerender(wrap(next));
  };

  return { ...result, queryClient, rerenderWithProviders };
}
