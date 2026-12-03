import { screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import HistoryScreen from '../../app/(app)/history/index';
import { ExerciseHistoryScreen } from '@/exercises/exercise-history-screen';
import { useRecentSessions } from '@/api/sessions';
import { useLastPerformance } from '@/api/last-performance';
import { queryKeys } from '@/api/query-keys';
import { createTestQueryClient, renderWithProviders } from '@/test-utils';

/**
 * Regression tests for Task 9d.2: the History tab crashed on device with
 * `Cannot read property 'length' of undefined` inside query-core's
 * `getNextPageParam`.
 *
 * **Why the device crashed and the tests did not.** The query cache is a
 * single store for the whole app, keyed by an array. Every other screen test
 * builds a *fresh* `QueryClient`, so each one only ever saw the key it wrote
 * itself. On the phone there is one client for the app's whole lifetime, and
 * the Workout tab mounts before History ever does - so by the time History
 * mounted, the cache already held a plain `SessionSummary[]` under the key
 * the infinite query wanted to find `{ pages, pageParams }` under.
 * `InfiniteQueryObserver`'s constructor reads `pages.length` off whatever is
 * in the cache, and an array has no `.pages`.
 *
 * So the test that catches it has to do the one thing the other screen tests
 * deliberately do not: share one client across two renders, in tab order.
 */

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('@/api/client', () => ({
  api: { GET: jest.fn() },
  call: (run: () => Promise<unknown>) => run(),
  callEmpty: (run: () => Promise<unknown>) => run(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('@/api/client') as { api: { GET: jest.Mock } };

function summary(id: string) {
  return {
    id,
    startedAt: new Date(2026, 10, 2, 12).toISOString(),
    endedAt: new Date(2026, 10, 2, 13).toISOString(),
    durationSeconds: 3720,
    splitName: 'PPL',
    splitDayName: 'Push',
    exerciseCount: 4,
    workingSetCount: 12,
    totalVolumeKg: 4120,
  };
}

/** Stands in for the Workout tab: the one screen that reads recent sessions. */
function RecentProbe(): React.ReactElement {
  const recent = useRecentSessions();
  return <Text>{`recent:${recent.data?.length ?? -1}`}</Text>;
}

/** Stands in for the workout screen's batched "last time" read. */
function LastPerformanceProbe(): React.ReactElement {
  const batch = useLastPerformance(['ex-1']);
  return (
    <Text>{`batch:${batch.data === undefined ? -1 : Object.keys(batch.data).length}`}</Text>
  );
}

beforeEach(() => {
  mockPush.mockReset();
  api.GET.mockReset();
});

describe('one query cache, two screens', () => {
  it('opens History after the Workout tab has loaded recent sessions', async () => {
    const queryClient = createTestQueryClient();

    api.GET.mockResolvedValue({ items: [summary('s1')], nextCursor: null });
    await renderWithProviders(<RecentProbe />, { queryClient });
    await waitFor(() => expect(screen.getByText('recent:1')).toBeTruthy());

    // Same client, as on the device. Before the fix this threw inside
    // InfiniteQueryObserver's constructor.
    await renderWithProviders(<HistoryScreen />, { queryClient });
    await waitFor(() => expect(screen.getByText('Push · PPL')).toBeTruthy());
  });

  it('opens an exercise history after the workout screen has cached its batch', async () => {
    const queryClient = createTestQueryClient();

    api.GET.mockResolvedValue({ items: [], nextCursor: null });
    await renderWithProviders(<LastPerformanceProbe />, { queryClient });
    await waitFor(() => expect(screen.getByText('batch:0')).toBeTruthy());

    await renderWithProviders(<ExerciseHistoryScreen exerciseId="ex-1" />, {
      queryClient,
    });
    await waitFor(() =>
      expect(screen.getByText('No history yet')).toBeTruthy(),
    );
  });
});

/**
 * The structural guard, so the next hook cannot reintroduce the collision by
 * reusing a key with a different shape.
 *
 * A key collides when one key is a prefix of the other (or equal), because
 * that is exactly the relation TanStack Query uses for partial matching: a
 * write or an invalidation aimed at the shorter key reaches the longer one.
 * For two keys holding *different shapes* that is a bug, which is why the
 * infinite keys get a namespace of their own.
 */
function isPrefix(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.every((part, index) => part === b[index]);
}

describe('query key namespaces', () => {
  const infinite = [
    queryKeys.sessionHistory(),
    queryKeys.exerciseHistory('ex-1'),
  ];
  /**
   * Storage keys only. `queryKeys.exercises` / `splits` / `sessions` are
   * deliberately *prefixes* of these - they are invalidation handles, never
   * written to - and a prefix invalidation across shapes is safe, because
   * invalidating refetches through each query's own `queryFn`.
   */
  const plain = [
    queryKeys.me,
    queryKeys.sessionRecent(),
    queryKeys.exerciseList(),
    queryKeys.exerciseDetail('ex-1'),
    queryKeys.splitList(),
    queryKeys.splitDetail('sp-1'),
    queryKeys.sessionActive(),
    queryKeys.sessionDetail('se-1'),
    queryKeys.lastPerformance(['ex-1']),
  ];

  it('never lets a plain key and an infinite key match each other', () => {
    for (const infiniteKey of infinite) {
      for (const plainKey of plain) {
        expect(
          isPrefix(plainKey, infiniteKey) || isPrefix(infiniteKey, plainKey),
        ).toBe(false);
      }
    }
  });

  it('keeps every key distinct', () => {
    const all = [...infinite, ...plain].map((key) => JSON.stringify(key));
    expect(new Set(all).size).toBe(all.length);
  });
});
