/**
 * jest-expo is Expo's Jest preset: it wires up the React Native module mocks,
 * the Babel transform for JSX/TypeScript and the Metro-style module
 * resolution, so a test can import from `expo-*` without exploding.
 *
 * The preset is `jest-expo/ios` rather than plain `jest-expo` on purpose: the
 * plain one runs every suite once per platform (ios, android, web) and this
 * app has no web target. iOS is the primary platform, so that is the one
 * environment the unit tests run in.
 *
 * `testTimeout` is 30s rather than Jest's default 5s, for the same reason
 * `test/jest-e2e.json` raised it in the backend: the limit was being hit by
 * machine load, not by slow tests.
 *
 * The suites that hit it are the ones that mount a component -
 * `server-gate`, `history-screen`, `shared-cache` and `freestyle`. A
 * `@testing-library/react-native` render flushes microtasks and waits on
 * React, so when Jest's workers compete for CPU a render that takes
 * milliseconds on an idle machine can take seconds. The whole suite runs in
 * about 20s quiet and has been seen to take 87s under load, which is where
 * the 5s per-test limit started firing.
 *
 * This matters because of how the failure reads: Jest reports
 * "Exceeded timeout of 5000 ms", which looks exactly like a real hang or a
 * promise that never settles, and it lands on whichever tests happened to be
 * scheduled during the squeeze - so the failing set changes between runs. It
 * cost real time during Task 10 to establish that six such failures after an
 * SDK bump were load and not a regression. A CI runner is a shared, loaded
 * machine, so this would have surfaced there eventually and looked like a
 * broken commit.
 *
 * 30s is headroom, not an expectation: nothing here should take anywhere
 * near it, and a test that genuinely hangs still fails, just later. If a
 * suite ever needs this raised again, the thing to fix is the test.
 */
module.exports = {
  preset: 'jest-expo/ios',
  testTimeout: 30000,
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testMatch: ['<rootDir>/src/**/*.test.ts', '<rootDir>/src/**/*.test.tsx'],
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/api/schema.ts'],
};
