import { onlineManager } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { Text } from 'react-native';
import { ServerGate } from './server-gate';

/**
 * Task 9d.2, part two: the cold-start path.
 *
 * On the device, the first `/auth/me` of a launch came back as "Fetch request
 * has been canceled" and a second call raised `TimeoutError`, both while
 * Render was still waking. The cause was composition, not the gate:
 * `AuthProvider` sat *above* `ServerGate` in `app/_layout.tsx`, so its
 * launch-time token check fired at mount and raced the wake-up ping. The
 * client's timeout is 30s and a free-tier wake is about 60s, so the check
 * lost - and its catch branch cannot tell "unreachable" from "bad token", so
 * it landed on the login screen while the gate was still patiently waiting.
 *
 * The fix is the gate wrapping the provider, which only works because the
 * gate renders *nothing* of its children until `/health` answers. That is the
 * property worth pinning, because it is what a future provider reordering
 * would quietly break.
 */
jest.mock('@/api/health', () => ({ pingHealth: jest.fn() }));
jest.mock('@/splash', () => ({ hideSplashOnce: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { pingHealth } = require('@/api/health') as { pingHealth: jest.Mock };

beforeEach(() => {
  pingHealth.mockReset();
  onlineManager.setOnline(true);
});

afterEach(() => onlineManager.setOnline(true));

describe('ServerGate', () => {
  it('mounts no children until the server has answered', async () => {
    let wake = (): void => {};
    pingHealth.mockReturnValue(
      new Promise<void>((resolve) => {
        wake = () => resolve();
      }),
    );

    await render(
      <ServerGate>
        <Text>protected</Text>
      </ServerGate>,
    );

    expect(screen.queryByText('protected')).toBeNull();

    wake();
    await waitFor(() => expect(screen.getByText('protected')).toBeTruthy());
  });

  it('offers a retry instead of failing silently', async () => {
    pingHealth.mockRejectedValue(new Error('boom'));

    await render(
      <ServerGate>
        <Text>protected</Text>
      </ServerGate>,
    );

    await waitFor(() => expect(screen.getByText('Try again')).toBeTruthy());
    expect(screen.queryByText('protected')).toBeNull();
  });

  /**
   * The Airplane-mode launch, which is a "Done when" item for the sideloaded
   * build: no laptop attached, no dev server, no network. `fetch` rejects in
   * milliseconds, so this never reaches the "waking up" panel - and the
   * message has to name the actual cause rather than "could not reach the
   * server", because the phone already knows there is no network.
   */
  it('names the cause when the device is offline, and recovers on retry', async () => {
    await act(async () => onlineManager.setOnline(false));
    pingHealth.mockRejectedValueOnce(new Error('network request failed'));

    await render(
      <ServerGate>
        <Text>protected</Text>
      </ServerGate>,
    );

    await waitFor(() =>
      expect(screen.getByText('You are offline')).toBeTruthy(),
    );
    expect(screen.queryByText('Waking up the server…')).toBeNull();
    expect(screen.queryByText('protected')).toBeNull();

    // Airplane mode off, then Retry.
    await act(async () => onlineManager.setOnline(true));
    pingHealth.mockResolvedValueOnce(undefined);
    await fireEvent.press(screen.getByText('Try again'));

    await waitFor(() => expect(screen.getByText('protected')).toBeTruthy());
  });
});
