import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import ActiveSessionScreen from '../../app/(app)/(workout)/session/[sessionId]';
import { queryKeys } from '@/api/query-keys';
import { resetAddedExercises } from '@/workout/added-exercises';
import { resetFailedSets } from '@/workout/failed-sets';
import { createTestQueryClient, renderWithProviders } from '@/test-utils';

/**
 * Task 9e.1: a freestyle session loses the exercises you add to it.
 *
 * Both halves of the device report are here, and both run against **one**
 * QueryClient and the real `onlineManager`, because that is the only
 * configuration in which either bug exists: a fresh client per test cannot
 * show a refetch overwriting anything, and a mocked-away online manager
 * cannot pause a mutation.
 */
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({ sessionId: 'session-1' }),
}));

jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));

/**
 * Named with the `mock` prefix because babel-plugin-jest-hoist lifts
 * `jest.mock` above everything else and then refuses a factory that closes
 * over an out-of-scope variable - with that one exception.
 */
const mockUuids = { count: 0 };
jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => `set-uuid-${++mockUuids.count}`),
}));

jest.mock('@/api/client', () => ({
  api: { GET: jest.fn(), POST: jest.fn(), PATCH: jest.fn(), DELETE: jest.fn() },
  call: (run: () => Promise<unknown>) => run(),
  callEmpty: (run: () => Promise<unknown>) => run(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('@/api/client') as {
  api: { GET: jest.Mock; POST: jest.Mock; PATCH: jest.Mock; DELETE: jest.Mock };
};

const SESSION_ID = 'session-1';
const CURL_ID = 'curl-id';

const CURL = {
  id: CURL_ID,
  name: 'Barbell Curl',
  muscleGroup: 'BICEPS',
  equipment: 'BARBELL',
  isCustom: false,
};

/** A freestyle session: no split day, so no `plan` and no planned cards. */
function freestyleSession(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_ID,
    splitDayId: null,
    splitName: null,
    splitDayName: null,
    startedAt: new Date(2026, 11, 3, 17, 0).toISOString(),
    endedAt: null,
    durationSeconds: null,
    notes: null,
    exercises: [],
    exerciseCount: 0,
    workingSetCount: 0,
    totalVolumeKg: 0,
    ...overrides,
  };
}

/** The exercise library the picker lists. */
function exerciseLibrary() {
  return [{ ...CURL, archivedAt: null, description: null }];
}

/**
 * Routes a GET by its path, because this screen fires three different ones
 * (the session, the exercise library for the picker, and the "last time"
 * batch) and they resolve in no fixed order.
 */
function routeGets(session: Record<string, unknown>): void {
  api.GET.mockImplementation((path: string) => {
    if (path === '/sessions/{sessionId}') return Promise.resolve(session);
    if (path === '/exercises') return Promise.resolve(exerciseLibrary());
    if (path === '/exercises/last-performance')
      return Promise.resolve({ items: [] });
    return Promise.resolve({ items: [] });
  });
}

beforeEach(() => {
  mockUuids.count = 0;
  api.GET.mockReset();
  api.POST.mockReset();
  api.PATCH.mockReset();
  api.DELETE.mockReset();
  onlineManager.setOnline(true);
  resetAddedExercises();
  resetFailedSets();
});

afterEach(() => onlineManager.setOnline(true));

/** Opens the picker and taps the one exercise in it. */
async function addBarbellCurl(): Promise<void> {
  await fireEvent.press(screen.getByText('Add an exercise'));
  await waitFor(() =>
    expect(screen.getByText('Add to this workout')).toBeTruthy(),
  );
  await fireEvent.press(screen.getByText('Barbell Curl'));
}

describe('freestyle: adding an exercise', () => {
  it('shows a card for an added exercise, and keeps it across a refetch', async () => {
    const queryClient = createTestQueryClient();
    routeGets(freestyleSession());

    await renderWithProviders(<ActiveSessionScreen />, { queryClient });
    await waitFor(() =>
      expect(screen.getByText('Freestyle workout')).toBeTruthy(),
    );

    await addBarbellCurl();

    // The card itself. Before the fix, nothing appeared at all: the added id
    // had no exercise object anywhere in the server's session, and
    // buildWorkoutCards dropped it.
    await waitFor(() => expect(screen.getByText('Barbell Curl')).toBeTruthy());

    // And it has to survive the session being refetched - which happens on
    // reconnect, on app foreground, and after any invalidation.
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.sessionDetail(SESSION_ID),
      });
    });

    await waitFor(() => expect(screen.getByText('Barbell Curl')).toBeTruthy());
  });
});

describe('freestyle: logging sets offline', () => {
  it('posts every set that was queued offline, once back online', async () => {
    const queryClient = createTestQueryClient();
    routeGets(freestyleSession());

    await renderWithProviders(<ActiveSessionScreen />, { queryClient });
    await waitFor(() =>
      expect(screen.getByText('Freestyle workout')).toBeTruthy(),
    );
    await addBarbellCurl();
    await waitFor(() => expect(screen.getByText('Barbell Curl')).toBeTruthy());

    // Airplane mode on. A mutation started now pauses instead of firing.
    await act(async () => onlineManager.setOnline(false));

    api.POST.mockImplementation(() =>
      Promise.resolve(freestyleSession({ exerciseCount: 1 })),
    );

    const weight = screen.getByLabelText('Weight (kg)');
    const reps = screen.getByLabelText('Reps');

    for (const set of [
      { weight: '40', reps: '10' },
      { weight: '40', reps: '8' },
    ]) {
      await fireEvent.changeText(weight, set.weight);
      await fireEvent.changeText(reps, set.reps);
      await fireEvent.press(screen.getByText('Log set'));
    }

    // Nothing left the device, and the user was told so.
    expect(api.POST).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByText(/sets will sync|Offline/i)).toBeTruthy(),
    );

    // Airplane mode off.
    // No explicit resumePausedMutations(): the device only ever flips the
    // connectivity flag, so that is all this test does. If TanStack Query
    // does not resume by itself here, it does not resume on the phone either.
    await act(async () => {
      onlineManager.setOnline(true);
      await Promise.resolve();
    });

    // Both sets, each with its own client-minted id, and no duplicates.
    await waitFor(() => expect(api.POST).toHaveBeenCalledTimes(2));
    const ids = api.POST.mock.calls.map(
      (call) => (call[1] as { body: { id: string } }).body.id,
    );
    expect(new Set(ids).size).toBe(2);
  });
});

describe('freestyle: a queued set does not depend on the UI', () => {
  /**
   * The strongest form of the requirement: the set must reach the server even
   * if the screen is gone. A mutation lives in the mutation cache, not in the
   * component, so unmounting must not cancel it - and the failure path must
   * not depend on a callback that died with the observer either, which is why
   * `onError` moved onto the mutation's own options.
   */
  it('posts a set queued offline even if the screen unmounts first', async () => {
    const queryClient = createTestQueryClient();
    routeGets(freestyleSession());

    const view = await renderWithProviders(<ActiveSessionScreen />, {
      queryClient,
    });
    await waitFor(() =>
      expect(screen.getByText('Freestyle workout')).toBeTruthy(),
    );
    await addBarbellCurl();
    await waitFor(() => expect(screen.getByText('Barbell Curl')).toBeTruthy());

    await act(async () => onlineManager.setOnline(false));
    api.POST.mockImplementation(() => Promise.resolve(freestyleSession()));

    await fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '40');
    await fireEvent.changeText(screen.getByLabelText('Reps'), '10');
    await fireEvent.press(screen.getByText('Log set'));
    expect(api.POST).not.toHaveBeenCalled();

    // The user walks away from the screen while still offline. The screen
    // unmounts; the providers - and so the QueryClient's onlineManager
    // subscription - stay, exactly as on the phone.
    await view.rerenderWithProviders(<Text>somewhere else</Text>);
    expect(screen.queryByText('Barbell Curl')).toBeNull();

    /**
     * Time passes before reconnecting, deliberately. `removeObserver`
     * schedules garbage collection as soon as the last observer goes away,
     * so the question "is a queued set still there a moment later?" has to
     * be asked after that timer could have fired, not in the same tick.
     *
     * It survives, and the reason is worth knowing: `optionalRemove` refuses
     * to evict a mutation whose status is `pending`, and a paused mutation is
     * pending. So the queue is safe across navigation by design, not by
     * luck - this test is what establishes that, and it would catch a
     * regression if that behaviour ever changed.
     */
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    await act(async () => {
      onlineManager.setOnline(true);
      await Promise.resolve();
    });

    await waitFor(() => expect(api.POST).toHaveBeenCalledTimes(1));
  });

  it('shows a failed set with a retry instead of dropping it silently', async () => {
    const queryClient = createTestQueryClient();
    routeGets(freestyleSession());

    await renderWithProviders(<ActiveSessionScreen />, { queryClient });
    await waitFor(() =>
      expect(screen.getByText('Freestyle workout')).toBeTruthy(),
    );
    await addBarbellCurl();
    await waitFor(() => expect(screen.getByText('Barbell Curl')).toBeTruthy());

    // A 409 is not retryable, so this fails on the first attempt.
    api.POST.mockRejectedValue(
      Object.assign(new Error('Set id already used'), { statusCode: 409 }),
    );

    await fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '40');
    await fireEvent.changeText(screen.getByLabelText('Reps'), '10');
    await fireEvent.press(screen.getByText('Log set'));

    await waitFor(() =>
      expect(screen.getByText('A set did not save')).toBeTruthy(),
    );
    // Named, with its numbers, so it can be re-entered by hand if need be.
    expect(screen.getAllByText(/Barbell Curl/).length).toBeGreaterThan(1);
    expect(screen.getByText('Retry')).toBeTruthy();

    // Retrying sends the same id, which is what makes it safe.
    api.POST.mockReset();
    api.POST.mockImplementation(() => Promise.resolve(freestyleSession()));
    await fireEvent.press(screen.getByText('Retry'));

    await waitFor(() => expect(api.POST).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByText('A set did not save')).toBeNull(),
    );
  });
});

describe('split-day sessions are unaffected', () => {
  /** The PPL path that worked on the device, pinned so it stays working. */
  it('still shows planned cards with targets, and takes an added exercise too', async () => {
    const queryClient = createTestQueryClient();
    routeGets(
      freestyleSession({
        splitName: 'PPL',
        splitDayName: 'Push',
        splitDayId: 'day-1',
        plan: [
          {
            id: 'entry-1',
            orderIndex: 0,
            exercise: {
              id: 'bench-id',
              name: 'Bench Press',
              muscleGroup: 'CHEST',
              equipment: 'BARBELL',
              isCustom: false,
            },
            targetSets: 3,
            targetRepsMin: 8,
            targetRepsMax: 12,
          },
        ],
      }),
    );

    await renderWithProviders(<ActiveSessionScreen />, { queryClient });

    await waitFor(() => expect(screen.getByText('Push')).toBeTruthy());
    expect(screen.getByText('Bench Press')).toBeTruthy();
    expect(screen.getByText(/0\/3 sets/)).toBeTruthy();

    // And an unplanned exercise added on top appears as well - which was
    // broken in the same way before the fix, just less visibly.
    await addBarbellCurl();
    await waitFor(() => expect(screen.getByText('Barbell Curl')).toBeTruthy());
    expect(screen.getByText('Bench Press')).toBeTruthy();
  });
});
