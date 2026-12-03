import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import SessionDetailScreen from '../../app/(app)/history/[sessionId]';
import { queryKeys } from '@/api/query-client';
import { renderWithProviders } from '@/test-utils';

/**
 * The edit flow on a past workout: tap a set, change it, save - and the right
 * caches go stale afterwards.
 *
 * That last part is the reason this test exists rather than only a unit test
 * of the editor. Correcting a weight in a *past* session can change what the
 * next workout shows as "last time", so the screen has to invalidate more
 * than the session it is on. Asserting it here, through the real mutation
 * hook and the real QueryClient, is the only place that wiring is visible.
 */
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack, replace: jest.fn() }),
  useLocalSearchParams: () => ({ sessionId: 'session-1' }),
}));

jest.mock('@/api/client', () => ({
  api: { GET: jest.fn(), PATCH: jest.fn(), DELETE: jest.fn() },
  call: (run: () => Promise<unknown>) => run(),
  callEmpty: (run: () => Promise<unknown>) => run(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('@/api/client') as {
  api: { GET: jest.Mock; PATCH: jest.Mock; DELETE: jest.Mock };
};

const BENCH = 'bench-id';

function session(overrides = {}) {
  return {
    id: 'session-1',
    splitDayId: null,
    splitName: 'PPL',
    splitDayName: 'Push',
    startedAt: new Date(2026, 11, 1, 17, 0).toISOString(),
    endedAt: new Date(2026, 11, 1, 18, 2).toISOString(),
    durationSeconds: 3720,
    notes: null,
    exerciseCount: 1,
    workingSetCount: 2,
    totalVolumeKg: 1240,
    exercises: [
      {
        exercise: {
          id: BENCH,
          name: 'Barbell Bench Press',
          muscleGroup: 'CHEST',
          equipment: 'BARBELL',
          isCustom: false,
        },
        sets: [
          {
            id: 'set-w',
            setNumber: 1,
            weight: 20,
            reps: 10,
            rpe: null,
            isWarmup: true,
          },
          {
            id: 'set-1',
            setNumber: 2,
            weight: 80,
            reps: 8,
            rpe: null,
            isWarmup: false,
          },
        ],
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  mockBack.mockReset();
  api.GET.mockReset();
  api.PATCH.mockReset();
  api.DELETE.mockReset();
  api.GET.mockResolvedValue(session());
});

describe('Session detail', () => {
  it('shows the totals, the times and both sets', async () => {
    await renderWithProviders(<SessionDetailScreen />);

    expect(await screen.findByText('Barbell Bench Press')).toBeTruthy();
    expect(screen.getByText('Push · PPL')).toBeTruthy();
    expect(screen.getByText('17:00 - 18:02 · 1 h 2 min')).toBeTruthy();
    // Volume in the default unit, kilograms.
    expect(screen.getByText('1,240 kg')).toBeTruthy();
    // The warm-up is shown, flagged with a W rather than a set number.
    expect(screen.getByText('W')).toBeTruthy();
    expect(screen.getByText('80 × 8')).toBeTruthy();
  });

  it('edits a set and sends only what changed', async () => {
    api.PATCH.mockResolvedValue(session());

    await renderWithProviders(<SessionDetailScreen />);
    await fireEvent.press(await screen.findByText('80 × 8'));

    // The editor is the same component the active workout screen uses.
    expect(screen.getByText('Edit set 2')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Weight'), '82.5');
    await fireEvent.press(screen.getByText('Save set'));

    await waitFor(() => expect(api.PATCH).toHaveBeenCalledTimes(1));
    // Reps and the warm-up flag are untouched, so they are not in the body:
    // a partial PATCH is what makes "clear the RPE" expressible at all.
    expect(api.PATCH).toHaveBeenCalledWith(
      '/sessions/{sessionId}/sets/{setId}',
      {
        params: { path: { sessionId: 'session-1', setId: 'set-1' } },
        body: { weight: 82.5 },
      },
    );
  });

  it('marks the history, the lift and "last time" stale after an edit', async () => {
    api.PATCH.mockResolvedValue(session());

    const { queryClient } = await renderWithProviders(<SessionDetailScreen />);
    /**
     * These are seeded because `invalidateQueries` on a key that is not in
     * the cache does nothing at all - it does not create a placeholder - so
     * without them the assertions would read `undefined` and prove nothing.
     * Seeding them is also what the real app looks like: the workout screen
     * has asked "what did I do last time" for this lift, the History tab has
     * a page of sessions, and the exercise library is cached.
     */
    queryClient.setQueryData(queryKeys.lastPerformance([BENCH]), {});
    queryClient.setQueryData(queryKeys.sessionHistory(), { pages: [] });
    queryClient.setQueryData(queryKeys.exerciseHistory(BENCH), { pages: [] });
    queryClient.setQueryData(queryKeys.exerciseList(), []);

    await fireEvent.press(await screen.findByText('80 × 8'));
    await fireEvent.changeText(screen.getByLabelText('Weight'), '82.5');
    await fireEvent.press(screen.getByText('Save set'));

    await waitFor(() => expect(api.PATCH).toHaveBeenCalledTimes(1));

    const invalidated = (key: readonly unknown[]): boolean | undefined =>
      queryClient.getQueryState(key)?.isInvalidated;

    expect(invalidated(queryKeys.lastPerformance([BENCH]))).toBe(true);
    expect(invalidated(queryKeys.sessionHistory())).toBe(true);
    expect(invalidated(queryKeys.exerciseHistory(BENCH))).toBe(true);
    // Editing a set has nothing to do with the exercise library.
    expect(invalidated(queryKeys.exerciseList())).toBe(false);
    // The session itself is refetched rather than left stale, because it is
    // the one query this screen is actively observing - an invalidation of an
    // active query refetches immediately and clears the flag, which is why
    // this one is asserted by the request and not by `isInvalidated`.
    await waitFor(() => expect(api.GET).toHaveBeenCalledTimes(2));
  });

  it('refuses an out-of-bounds weight without calling the API', async () => {
    await renderWithProviders(<SessionDetailScreen />);
    await fireEvent.press(await screen.findByText('80 × 8'));
    await fireEvent.changeText(screen.getByLabelText('Weight'), '1001');
    await fireEvent.press(screen.getByText('Save set'));

    expect(screen.getByText('That is over the 1000 kg limit.')).toBeTruthy();
    expect(api.PATCH).not.toHaveBeenCalled();
  });

  it('closes the editor without a request when nothing changed', async () => {
    await renderWithProviders(<SessionDetailScreen />);
    await fireEvent.press(await screen.findByText('80 × 8'));
    await fireEvent.press(screen.getByText('Save set'));

    // An empty PATCH would be a round trip that changes nothing.
    expect(api.PATCH).not.toHaveBeenCalled();
    expect(screen.queryByText('Edit set 2')).toBeNull();
  });

  it('shows the error state when the session will not load', async () => {
    api.GET.mockReset();
    api.GET.mockRejectedValue(new Error('nope'));

    await renderWithProviders(<SessionDetailScreen />);

    expect(await screen.findByTestId('session-error')).toBeTruthy();
  });
});
