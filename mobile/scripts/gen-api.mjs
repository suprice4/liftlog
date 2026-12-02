#!/usr/bin/env node
/**
 * Regenerates src/api/schema.ts from the backend's OpenAPI document.
 *
 *   npm run gen:api                       # the live Render deployment
 *   npm run gen:api -- http://localhost:3000
 *
 * The generated file is committed on purpose. Two reasons: the app builds on a
 * fresh clone with no network and no backend running, and a change to an API
 * contract shows up as a reviewable diff in the mobile repo rather than as a
 * surprise at runtime.
 *
 * Nest serves the document next to Swagger UI: SwaggerModule.setup('api/docs')
 * also mounts 'api/docs-json'. That path is not configurable separately, which
 * is why it is hard-coded here rather than passed in.
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';

const DEFAULT_BASE_URL = 'https://liftlog-api-ddli.onrender.com';
const OPENAPI_JSON_PATH = '/api/docs-json';

const baseUrl = (process.argv[2] ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
const specUrl = `${baseUrl}${OPENAPI_JSON_PATH}`;
const outFile = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../src/api/schema.ts',
);

const header = [
  '/**',
  ' * GENERATED FILE - do not edit by hand.',
  ' *',
  ' * Regenerate with `npm run gen:api` (see scripts/gen-api.mjs). Sourced from',
  ` * the backend's OpenAPI document at ${OPENAPI_JSON_PATH}.`,
  ' */',
  '',
].join('\n');

console.log(`Fetching ${specUrl}`);
console.log(
  '(the free Render instance sleeps after 15 minutes idle, so a cold fetch can take ~1 minute)',
);

// Render's free tier can take the better part of a minute to wake up, and the
// default fetch has no timeout at all, so this sets a generous explicit one
// rather than hanging forever on a URL that is simply wrong.
const response = await fetch(specUrl, {
  signal: AbortSignal.timeout(120_000),
  headers: { accept: 'application/json' },
});

if (!response.ok) {
  console.error(
    `${specUrl} returned ${response.status} ${response.statusText}.`,
  );
  console.error(
    'Is SWAGGER_ENABLED true on that backend, and is the base URL right?',
  );
  process.exit(1);
}

const schema = await response.json();
const ast = await openapiTS(schema, { alphabetize: false });
writeFileSync(outFile, `${header}${astToString(ast)}`, 'utf8');

const pathCount = Object.keys(schema.paths ?? {}).length;
console.log(`Wrote ${outFile} (${pathCount} paths).`);
console.log('Run `npm run format` and commit the result.');
