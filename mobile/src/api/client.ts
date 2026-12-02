import createClient, { type Middleware } from 'openapi-fetch';
import { API_BASE_URL, REQUEST_TIMEOUT_MS } from './config';
import { ApiError } from './errors';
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
 * React Native's fetch has no timeout: a request to an IP that silently drops
 * packets - a laptop that went to sleep, say - hangs forever. AbortController
 * is used directly rather than `AbortSignal.timeout` because the former is
 * supported on every React Native version this app targets.
 */
const fetchWithTimeout: typeof fetch = async (input, init) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const authMiddleware: Middleware = {
  onRequest({ request }) {
    if (accessToken) {
      request.headers.set('authorization', `Bearer ${accessToken}`);
    }
    return request;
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
    return response;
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
    throw ApiError.fromThrown(thrown);
  }

  if (!result.response.ok) {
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
