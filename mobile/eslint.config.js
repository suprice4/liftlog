// https://docs.expo.dev/guides/using-eslint/
//
// The backend lints with oxlint; Expo ships an ESLint config that knows about
// React Native and expo-router, so the mobile app uses that instead. Prettier
// is the formatter on both sides and uses the same .prettierrc options, so the
// two codebases still read the same.
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // The OpenAPI types are generated; linting them is noise in a diff.
    ignores: ['dist/*', '.expo/*', 'src/api/schema.ts'],
  },
  {
    // The build scripts are Node, not React Native: they run under `node`
    // before anything is bundled, so they legitimately use `Buffer`,
    // `process` and `console`. The Expo config assumes a Metro runtime, where
    // those are not globals.
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        Buffer: 'readonly',
        process: 'readonly',
        console: 'readonly',
        __dirname: 'readonly',
      },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      // Catches an unused import left behind by an edit, but allows the
      // conventional `_`-prefixed placeholder.
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
]);
