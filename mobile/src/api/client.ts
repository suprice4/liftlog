import createClient, { type Middleware } from 'openapi-fetch';
import { API_BASE_URL, REQUEST_TIMEOUT_MS } from './config';
import { logRequestFailure, logResponseFailure } from './dev-log';
import { ApiError, TimeoutError } from './errors';
import type { paths } from './schema';

/**
 * The one way the app talks to the API.
 *
 * `openapi-fetch` is a thin typed wrapper over `fetch`: it takes the generated
 * `paths` type and makes the URL, the path params, the body and the response
 * all type-checked against the backend's OpenAPI document. Mistyping a route
 * or reading a field the server does not return is a compile error, not a
 * runtime surprise. There is no client to generate and no classes - it is
 * still just fetch underneath.
 */

/**
 * Routes that must not trigger the global "token is dead, sign out" path.
 *
 * - login and register legitimately 401 on bad credentials, and the user has
 *   no session to lose.
 * - DELETE /users/me 401s when the re-typed password is wrong. Signing someone
 *   out because they fat-fingered the confirmation would be absurd.
 *
 * These are OpenAPI schema paths, which is what the middleware receives, so
 * they stay correct even if a base path is added later.
 */
const PATHS_EXEMPT_FROM_GLOBAL_401: readonly string[] = [
  '/auth/login',
  '/auth/register',
  '/users/me',
];

let accessToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

/**
 * Set by the auth provider on sign-in, sign-out and launch. The token lives in
 * a module variable rather than in React state because the client is not a
 * component and must not re-render to pick up a new token.
 */
export function setAccessToken(token: string | null): void {
  accessToken = token;
}

/**
 * Registered by the auth provider. Keeping it a callback rather than importing
 * the context here is what stops a require cycle: the provider imports the
 * client, never the other way round.
 */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/**
 * fetch has no timeout of its own: a request to an IP that silently drops
 * packets - a laptop that went to sleep, say - hangs until the OS gives up,
 * which is far longer than anyone will wait staring at a spinner.
 *
 * Two details are deliberate.
 *
 * `fetch(request, { signal })` re-uses the Request openapi-fetch built and
 * attaches only the signal. Since SDK 56 this is Expo's fetch rather than
 * React Native's, and its implementation reads `init.signal` while taking the
 * url, method, headers and body from the Request when the init does not
 * provide them - so the bearer header and the JSON body survive. Checked
 * against `expo/build/winter/fetch/fetch.js`, not assumed.
 *
 * The `timedOut` flag is why `TimeoutError` exists: having aborted the request
 * ourselves, we know it was a timeout, instead of trying to recognise one from
 * an error whose shape depends on the fetch implementation.
 */
const fetchWithTimeout: typeof fetch = async (input, init) => {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (thrown) {
    // In development, print the real error before ApiError flattens it into
    // one sentence. This is the only place the platform's own failure is
    // still visible, and "could not reach the server" covers everything from
    // a DNS failure to a request the OS refused to send.
    logRequestFailure(describeRequest(input), thrown);
    throw timedOut ? new TimeoutError() : thrown;
  } finally {
    clearTimeout(timer);
  }
};

/** Method and URL for a log line, whatever form fetch was called in. */
function describeRequest(input: unknown): { method: string; url: string } {
  if (input instanceof Request) {
    return { method: input.method, url: input.url };
  }
  return { method: 'GET', url: String(input) };
}

/**
 * Neither hook returns anything, and that is load-bearing rather than tidy.
 *
 * openapi-fetch treats a returned value as "I am replacing this", and checks
 * it with `result instanceof Request` / `result instanceof Response`, throwing
 * if the check fails. Those checks hold only for the realm's own globals - and
 * since SDK 56 the global `fetch` is Expo's, which resolves to a
 * `FetchResponse extends ConcreteNativeResponse`, *not* a `globalThis.Response`.
 * Returning the response therefore made openapi-fetch throw
 * "onResponse: must return new Response()" on every single request on the
 * device, which `call()` could only report as a network failure.
 *
 * Both hooks only ever observe or mutate in place, so returning nothing is
 * also the honest description of what they do. Checked against
 * `openapi-fetch/dist/index.mjs`; see client.test.ts for the regression test.
 */
const authMiddleware: Middleware = {
  onRequest({ request }) {
    if (accessToken) {
      // Mutated in place: `request.headers` is live, so there is nothing to
      // hand back.
      request.headers.set('authorization', `Bearer ${accessToken}`);
    }
  },
  onResponse({ response, schemaPath }) {
    if (
      response.status === 401 &&
      !PATHS_EXEMPT_FROM_GLOBAL_401.includes(schemaPath)
    ) {
      // The token is expired, revoked, or signed with a rotated secret. There
      // is nothing to retry, so drop it and let the router send the user to
      // login. Fired without awaiting: this must not delay the response.
      unauthorizedHandler?.();
    }
  },
};

export const api = createClient<paths>({
  baseUrl: API_BASE_URL,
  fetch: fetchWithTimeout,
  headers: { accept: 'application/json' },
});

api.use(authMiddleware);

/** The shape every openapi-fetch call resolves to. */
interface ApiResult<TData> {
  data?: TData;
  error?: unknown;
  response: Response;
}

/**
 * Run a call and return its body, throwing `ApiError` on anything else.
 *
 * openapi-fetch never throws for an HTTP error - it returns `{ error }`, in
 * the Go style - and lets a network failure reject. Funnelling both through
 * here means every caller, and TanStack Query, sees exactly one failure type.
 */
export async function call<TData>(
  run: () => Promise<ApiResult<TData>>,
): Promise<TData> {
  let result: ApiResult<TData>;
  try {
    result = await run();
  } catch (thrown) {
    // Logged here too. This branch catches more than a dead connection: it
    // also catches anything openapi-fetch itself throws *after* a response has
    // arrived, and that distinction is invisible once ApiError has flattened
    // it to "could not reach the server". The absence of a log line here is
    // what made the middleware bug above take so long to find.
    logRequestFailure({ method: 'CALL', url: '(see schemaPath)' }, thrown);
    throw ApiError.fromThrown(thrown);
  }

  if (!result.response.ok) {
    logResponseFailure(
      { method: 'HTTP', url: result.response.url },
      result.response.status,
      result.error,
    );
    throw ApiError.fromResponse(result.response, result.error);
  }
  return result.data as TData;
}

/** The same, for a 204 endpoint with no body to return. */
export async function callEmpty(
  run: () => Promise<ApiResult<unknown>>,
): Promise<void> {
  await call(run);
}
