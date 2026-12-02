/**
 * Development-only diagnostics for the API client.
 *
 * `ApiError` deliberately replaces every failure with a calm sentence the user
 * can act on, which means it also throws away the only information that can
 * identify a bug: the name, message and cause of whatever actually went wrong.
 * "Could not reach the server" covers a DNS failure, a TLS failure, a refused
 * connection, a malformed request the platform would not send, and a fetch
 * implementation rejecting for its own reasons.
 *
 * So the raw error is printed to the Metro console before it is flattened.
 * `__DEV__` is a React Native global: true under `expo start`, and compiled to
 * `false` in a production bundle, so dead-code elimination strips every one of
 * these calls - including the string literals - from a release build.
 *
 * `console.log` rather than `console.warn` on purpose: a warning opens LogBox
 * over the screen on the device, which gets in the way of the very flow being
 * debugged. This goes to the `npx expo start` terminal either way.
 */

const PREFIX = '[liftlog:api]';

/** How deep to follow `cause`. Three is plenty and cannot loop forever. */
const MAX_CAUSE_DEPTH = 3;

/**
 * Flatten an unknown thrown value into something JSON can print.
 *
 * Errors serialize to `{}` through JSON.stringify - `name`, `message` and
 * `stack` are not enumerable - which is exactly why a naive log of a failure
 * says nothing. Each field is read explicitly here, and `constructor.name` is
 * included because it is often the only thing that identifies which fetch
 * implementation rejected (`TypeError` vs `FetchError` vs `DOMException`).
 */
export function describeThrown(thrown: unknown, depth = 0): unknown {
  if (thrown === null || thrown === undefined) return String(thrown);

  if (typeof thrown !== 'object') {
    return { type: typeof thrown, value: String(thrown) };
  }

  const error = thrown as {
    name?: unknown;
    message?: unknown;
    code?: unknown;
    cause?: unknown;
    stack?: unknown;
    constructor?: { name?: string };
  };

  const described: Record<string, unknown> = {
    constructor: error.constructor?.name ?? '(none)',
    name: error.name,
    message: error.message,
  };

  if (error.code !== undefined) described.code = error.code;

  if (error.cause !== undefined && depth < MAX_CAUSE_DEPTH) {
    described.cause = describeThrown(error.cause, depth + 1);
  }

  if (typeof error.stack === 'string') {
    // The first few frames locate it; the rest is Metro's module wrapper.
    described.stack = error.stack.split('\n').slice(0, 4).join('\n');
  }

  return described;
}

/** One line per API call that failed before the server answered. */
export function logRequestFailure(
  context: { method: string; url: string },
  thrown: unknown,
): void {
  if (!__DEV__) return;
  console.log(
    `${PREFIX} ${context.method} ${context.url} threw before any response:`,
    JSON.stringify(describeThrown(thrown), null, 2),
  );
}

/** One line per API call the server rejected, so the status is visible too. */
export function logResponseFailure(
  context: { method: string; url: string },
  status: number,
  body: unknown,
): void {
  if (!__DEV__) return;
  console.log(
    `${PREFIX} ${context.method} ${context.url} -> ${status}`,
    JSON.stringify(body ?? null),
  );
}

/**
 * Printed once at startup. Nearly every "it works on my machine" report about
 * this app comes down to which host the bundle was built against, and
 * EXPO_PUBLIC_* values are inlined at bundle time, so the running app is the
 * only authority on what it actually used.
 */
export function logApiTarget(baseUrl: string, fromEnv: boolean): void {
  if (!__DEV__) return;
  console.log(
    `${PREFIX} base URL ${baseUrl} (${
      fromEnv ? 'from EXPO_PUBLIC_API_URL' : 'built-in fallback, no .env'
    })`,
  );
}
