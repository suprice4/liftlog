/**
 * jest-expo is Expo's Jest preset: it wires up the React Native module mocks,
 * the Babel transform for JSX/TypeScript and the Metro-style module
 * resolution, so a test can import from `expo-*` without exploding.
 *
 * The preset is `jest-expo/ios` rather than plain `jest-expo` on purpose: the
 * plain one runs every suite once per platform (ios, android, web) and this
 * app has no web target. iOS is the primary platform, so that is the one
 * environment the unit tests run in.
 */
module.exports = {
  preset: 'jest-expo/ios',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testMatch: ['<rootDir>/src/**/*.test.ts', '<rootDir>/src/**/*.test.tsx'],
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/api/schema.ts'],
};
