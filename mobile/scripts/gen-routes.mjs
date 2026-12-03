#!/usr/bin/env node
/**
 * Regenerates .expo/types/router.d.ts, the typed-routes declaration that makes
 * a wrong `href` a compile error.
 *
 *   npm run gen:routes
 *
 * Why this script exists: expo-router generates that file from the `app/`
 * directory, but only as a side effect of `npx expo start` - the dev server
 * watches for added and deleted route files and rewrites it. `expo export`
 * does not, and `.expo/` is gitignored, so on a fresh clone (and in CI) the
 * declaration is simply absent and every `href` falls back to `string`.
 *
 * Worse, a *stale* copy is actively misleading: it reports newly added routes
 * as invalid paths. That is what happened in Task 9b, where every new
 * `/splits/...` href was a type error until the file was regenerated.
 *
 * So this calls the generator directly. It reaches into
 * `@expo/router-server`'s build output, which is internal - if an SDK upgrade
 * moves it, this script fails loudly with the paths it tried, and
 * `npx expo start` remains the supported fallback. Nothing else depends on it:
 * typecheck simply gets less strict about hrefs if it has not been run.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

/** The generator reads this to decide what the route root is. */
process.env.EXPO_ROUTER_APP_ROOT = join(projectRoot, 'app');

function requireFrom(id, paths) {
  try {
    return require(require.resolve(id, { paths }));
  } catch (cause) {
    throw new Error(
      `Could not load "${id}" from ${paths.join(', ')}. ` +
        'expo-router may have moved its typed-routes generator; ' +
        'run `npx expo start` once instead, which regenerates the same file.',
      { cause },
    );
  }
}

const { requireContext } = requireFrom('expo-router/internal/testing', [
  projectRoot,
]);
const { EXPO_ROUTER_CTX_IGNORE } = requireFrom('expo-router/_ctx-shared', [
  projectRoot,
]);
const { getTypedRoutesDeclarationFile } = requireFrom(
  '@expo/router-server/build/typed-routes/generate',
  [
    // The CLI nests its own copy of router-server; check both layouts.
    join(projectRoot, 'node_modules/expo/node_modules/@expo/cli'),
    projectRoot,
  ],
);

/**
 * `requireContext` is expo-router's test helper for building the same
 * `require.context`-shaped object Metro hands the router at runtime: a lazy
 * index of every file under `app/`. The generator walks it to work out the
 * route tree, so it needs no bundler and no dev server.
 */
const context = requireContext(
  process.env.EXPO_ROUTER_APP_ROOT,
  true,
  EXPO_ROUTER_CTX_IGNORE,
);

const declaration = getTypedRoutesDeclarationFile(context);
if (!declaration) {
  throw new Error(
    'The generator produced nothing. Is there an app/ directory with routes?',
  );
}

const outDir = join(projectRoot, '.expo/types');
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, 'router.d.ts');
writeFileSync(outFile, declaration);

console.log(`Wrote ${outFile}`);
