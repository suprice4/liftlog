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
