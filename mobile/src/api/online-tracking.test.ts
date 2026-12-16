import NetInfo from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { API_BASE_URL } from './config';
import { startOnlineTracking } from './query-client';

/**
 * How the app decides it is online.
 *
 * This exists because of a device bug, not a hypothesis. On the iPhone X the
 * app believed it was offline on a working connection: "Offline, sets will
 * sync" during workouts, and - because the exercise picker gated on the same
 * flag - no way to create an exercise at all.
 *
 * The cause was NetInfo's **default reachability probe**, Google's
 * `generate_204`. When that fetch fails, `isInternetReachable` is `false`
 * rather than `null`, so the `??` chain takes it and every consumer of
 * `onlineManager` follows. Nothing about the device's actual connection was
 * wrong; the third party in the middle of the answer was.
 *
 * So the probe now asks the only question this app needs answered - *can I
 * reach LiftLog?* - and these tests pin that, because it is invisible
 * everywhere else: no screen shows which URL NetInfo polls, and a regression
 * would reappear as the same unexplained offline state.
 */
const configure = NetInfo.configure as jest.Mock;
const addEventListener = NetInfo.addEventListener as jest.Mock;

type NetInfoSnapshot = {
  isConnected: boolean | null;
  isInternetReachable: boolean | null;
};

/** Runs `startOnlineTracking`, then feeds NetInfo's listener one snapshot. */
function reportToManager(state: NetInfoSnapshot): boolean {
  let listener: ((state: NetInfoSnapshot) => void) | undefined;
  addEventListener.mockImplementation((fn: (s: NetInfoSnapshot) => void) => {
    listener = fn;
    return () => {};
  });

  startOnlineTracking();
  if (!listener) throw new Error('no NetInfo listener was registered');
  listener(state);
  return onlineManager.isOnline();
}

beforeEach(() => {
  configure.mockClear();
  addEventListener.mockClear();
});

afterEach(() => {
  onlineManager.setEventListener(() => () => {});
  onlineManager.setOnline(true);
});

describe('the reachability probe', () => {
  it('polls this app API, not a third party', () => {
    startOnlineTracking();

    expect(configure).toHaveBeenCalledTimes(1);
    const config = configure.mock.calls[0]?.[0] as { reachabilityUrl: string };
    expect(config.reachabilityUrl).toBe(`${API_BASE_URL}/health`);
  });

  it('does not point at the Google default that caused the bug', () => {
    startOnlineTracking();

    const config = configure.mock.calls[0]?.[0] as { reachabilityUrl: string };
    expect(config.reachabilityUrl).not.toContain('google');
    expect(config.reachabilityUrl).not.toContain('generate_204');
  });

  it('is configured before any listener is registered', () => {
    // NetInfo reads the configuration when it sets the probe up, so calling
    // configure afterwards would silently keep the old URL.
    const order: string[] = [];
    configure.mockImplementation(() => order.push('configure'));
    addEventListener.mockImplementation(() => {
      order.push('addEventListener');
      return () => {};
    });

    startOnlineTracking();

    expect(order).toEqual(['configure', 'addEventListener']);
  });

  it.each([200, 204, 401, 404, 500, 503])(
    'counts HTTP %i as reachable, because a status proves the round trip',
    async (status) => {
      startOnlineTracking();
      const config = configure.mock.calls[0]?.[0] as {
        reachabilityTest: (response: { status: number }) => Promise<boolean>;
      };

      // 503 in particular: the API is awake but its database is not. That is a
      // real error the request itself will report, not an absent network, and
      // treating it as offline would pause mutations that deserve to fail.
      await expect(config.reachabilityTest({ status })).resolves.toBe(true);
    },
  );
});

describe('what the manager is told', () => {
  it('is offline when the probe says unreachable', () => {
    expect(
      reportToManager({ isConnected: true, isInternetReachable: false }),
    ).toBe(false);
  });

  it('is online when the probe succeeds', () => {
    expect(
      reportToManager({ isConnected: true, isInternetReachable: true }),
    ).toBe(true);
  });

  it('is optimistic while the probe is still running', () => {
    // `null` means "not known yet". Pausing a set the user just logged on a
    // good connection is worse than being wrong for a second.
    expect(
      reportToManager({ isConnected: true, isInternetReachable: null }),
    ).toBe(true);
  });

  it('falls back to isConnected when reachability is unknown', () => {
    expect(
      reportToManager({ isConnected: false, isInternetReachable: null }),
    ).toBe(false);
  });

  it('is optimistic when NetInfo knows nothing at all', () => {
    expect(
      reportToManager({ isConnected: null, isInternetReachable: null }),
    ).toBe(true);
  });
});
