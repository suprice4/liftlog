import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import HistoryScreen from '../../app/(app)/history/index';
import { renderWithProviders } from '@/test-utils';

/**
 * The first screen test in the app, and the reason
 * `@testing-library/react-native` was finally worth adding: everything here
 * is behaviour that cannot be extracted into a pure function - "the skeleton
 * is replaced by rows", "scrolling to the bottom asks for page two", "an
 * empty answer offers the next action".
 *
 * **What is mocked, and where.** The API client, at the module boundary, same
 * as `sessions.test.ts`. So the query hooks, the infinite-query paging, the
 * grouping and the rows are all the real thing; only the transport is fake.
 * `call()` just runs the thunk, because its own job (unwrapping openapi-fetch
 * and normalising errors) has its own tests.
 *
 * expo-router is mocked because a router needs a navigator above it, and what
 * matters here is *which href was pushed*, which a jest.fn() records more
 * clearly than a real navigator would.
 */
/**
 * Named `mockPush` because babel-plugin-jest-hoist lifts `jest.mock` above
 * every other statement in the file and then refuses any factory that closes
 * over an out-of-scope variable - with one exception, an identifier beginning
 * with `mock`. That is the escape hatch for exactly this case: a spy the test
 * needs to assert on *and* the factory needs to return.
 */
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('@/api/client', () => ({
  api: { GET: jest.fn() },
  call: (run: () => Promise<unknown>) => run(),
  callEmpty: (run: () => Promise<unknown>) => run(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('@/api/client') as { api: { GET: jest.Mock } };

function summary(id: string, startedAt: string, overrides = {}) {
  return {
    id,
    startedAt,
    endedAt: startedAt,
    durationSeconds: 3720,
    splitName: 'PPL',
    splitDayName: 'Push',
    exerciseCount: 4,
    workingSetCount: 12,
    totalVolumeKg: 4120,
    ...overrides,
  };
}

/** Local dates: the grouping is by local calendar month. */
function local(year: number, month: number, day: number): string {
  return new Date(year, month - 1, day, 12).toISOString();
}

beforeEach(() => {
  mockPush.mockReset();
  api.GET.mockReset();
});

describe('History screen', () => {
  it('shows skeletons first, then the workouts', async () => {
    /**
     * The request is held open deliberately. `render` is async and flushes
     * the microtask queue, so an already-resolved mock would have painted the
     * rows before the first assertion could run - the loading state would be
     * untestable, not absent. Resolving by hand is what makes "skeleton,
     * then content" an actual sequence.
     */
    let release = (_page: unknown): void => {};
    api.GET.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );

    await renderWithProviders(<HistoryScreen />);

    expect(screen.getByTestId('history-skeleton')).toBeTruthy();
    expect(screen.queryByText('Tue 1 Dec')).toBeNull();

    release({ items: [summary('a', local(2026, 12, 1))], nextCursor: null });

    expect(await screen.findByText('Tue 1 Dec')).toBeTruthy();
    expect(screen.queryByTestId('history-skeleton')).toBeNull();
    // The section header and row text come from the real grouping and row
    // components, not from a mock.
    expect(screen.getByText('December')).toBeTruthy();
    expect(screen.getByText('1 workout')).toBeTruthy();
    expect(screen.getByText('Push · PPL')).toBeTruthy();
  });

  it('asks for the next page when the list reaches its end', async () => {
    api.GET.mockResolvedValueOnce({
      items: [summary('a', local(2026, 12, 1))],
      nextCursor: 'cursor-1',
    }).mockResolvedValueOnce({
      items: [summary('b', local(2026, 11, 20))],
      nextCursor: null,
    });

    await renderWithProviders(<HistoryScreen />);
    await screen.findByText('Tue 1 Dec');

    await fireEvent(screen.getByTestId('history-list'), 'onEndReached');

    expect(await screen.findByText('Fri 20 Nov')).toBeTruthy();
    // The second request carried the cursor the first page returned. This is
    // the assertion that getNextPageParam is wired to the right field.
    expect(api.GET).toHaveBeenNthCalledWith(2, '/sessions', {
      params: { query: { cursor: 'cursor-1' } },
    });
    // Both pages are on screen; the second did not replace the first.
    expect(screen.getByText('Tue 1 Dec')).toBeTruthy();
  });

  it('does not ask again once the last page has arrived', async () => {
    api.GET.mockResolvedValue({
      items: [summary('a', local(2026, 12, 1))],
      nextCursor: null,
    });

    await renderWithProviders(<HistoryScreen />);
    await screen.findByText('Tue 1 Dec');

    await fireEvent(screen.getByTestId('history-list'), 'onEndReached');
    await fireEvent(screen.getByTestId('history-list'), 'onEndReached');

    // `nextCursor: null` means there is no next page, so the guard in
    // onEndReached has to stop here - onEndReached fires repeatedly while the
    // user sits at the bottom.
    await waitFor(() => expect(api.GET).toHaveBeenCalledTimes(1));
    expect(screen.getByText('That is all 1 workouts.')).toBeTruthy();
  });

  it('offers the next action when there is nothing yet', async () => {
    api.GET.mockResolvedValue({ items: [], nextCursor: null });

    await renderWithProviders(<HistoryScreen />);

    expect(await screen.findByTestId('history-empty')).toBeTruthy();
    await fireEvent.press(screen.getByText('Start a workout'));
    expect(mockPush).toHaveBeenCalledWith('/');
  });

  it('shows the error state with a retry, and retries', async () => {
    api.GET.mockRejectedValueOnce(new Error('nope')).mockResolvedValueOnce({
      items: [summary('a', local(2026, 12, 1))],
      nextCursor: null,
    });

    await renderWithProviders(<HistoryScreen />);

    expect(await screen.findByTestId('history-error')).toBeTruthy();
    await fireEvent.press(screen.getByText('Retry'));

    expect(await screen.findByText('Tue 1 Dec')).toBeTruthy();
  });

  it('sends a running session to the workout screen, not the detail', async () => {
    api.GET.mockResolvedValue({
      items: [
        summary('live', local(2026, 12, 2), {
          endedAt: null,
          durationSeconds: null,
        }),
      ],
      nextCursor: null,
    });

    await renderWithProviders(<HistoryScreen />);
    await fireEvent.press(await screen.findByText('Wed 2 Dec'));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/session/[sessionId]',
      params: { sessionId: 'live' },
    });
    expect(screen.getByText('In progress')).toBeTruthy();
  });

  it('sends a finished session to the read-only detail', async () => {
    api.GET.mockResolvedValue({
      items: [summary('done', local(2026, 12, 2))],
      nextCursor: null,
    });

    await renderWithProviders(<HistoryScreen />);
    await fireEvent.press(await screen.findByText('Wed 2 Dec'));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/history/[sessionId]',
      params: { sessionId: 'done' },
    });
  });
});
