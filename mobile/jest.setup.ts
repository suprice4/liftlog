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
