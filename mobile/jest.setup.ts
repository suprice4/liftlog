/**
 * React's `act()` support is opt-in per environment, and the flag has to be
 * set before the first render rather than by a library at import time.
 * Without it every state update from an effect - the settings provider
 * reading AsyncStorage, a resolving query - logs "The current testing
 * environment is not configured to support act(...)" and the update is not
 * flushed, so a screen test sees the loading state forever.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/**
 * expo-secure-store is a native module: there is no Keychain in Node, so it is
 * replaced with an in-memory map for tests. Keeping the mock here rather than
 * in each spec means every suite that reaches the token store gets it.
 */
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
    }),
    isAvailableAsync: jest.fn(async () => true),
    __store: store,
  };
});

/**
 * NetInfo is a native module too, and it does something the others do not: on
 * import it can start a self-rescheduling `setTimeout` chain that polls
 * internet reachability. Nothing in Node clears that timer, and a leaked timer
 * is what makes Jest finish a run and then sit there instead of exiting. It is
 * mocked so that no suite reaching `query-client.ts` depends on native
 * networking or leaves that poll behind.
 *
 * The mock returns an unsubscribe function from addEventListener, because
 * `startOnlineTracking` passes that through to TanStack Query's
 * `onlineManager`, and a listener that returns undefined would blow up there.
 */
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    addEventListener: jest.fn(() => () => {}),
    fetch: jest.fn(async () => ({
      isConnected: true,
      isInternetReachable: true,
    })),
    configure: jest.fn(),
  },
}));

/**
 * AsyncStorage is a native module as well. The package ships its own Jest
 * mock - an in-memory implementation of the whole API - so the settings
 * provider can read and write preferences in a test without a device.
 */
jest.mock(
  '@react-native-async-storage/async-storage',
  () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@react-native-async-storage/async-storage/jest/async-storage-mock') as unknown,
);
