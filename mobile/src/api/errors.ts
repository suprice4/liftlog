/**
 * One error type for every failed API call.
 *
 * The backend's AllExceptionsFilter returns exactly one shape for every error,
 * 400 through 500:
 *
 *   { statusCode, error, message, path, timestamp, requestId, details? }
 *
 * `message` is a string, or an array of field messages for a validation 400.
 * This module turns that - plus the two cases that have no body at all, a
 * dropped connection and a timeout - into a single `ApiError` the screens can
 * render without knowing which of the three happened.
 */

export type ApiErrorKind =
  /** The server answered, with a 4xx or 5xx. */
  | 'http'
  /** The request never reached the server, or the answer never came back. */
  | 'network'
  /** The request was given up on before the server answered. */
  | 'timeout';

/** The backend's standard error body. */
interface ErrorBody {
  statusCode?: unknown;
  error?: unknown;
  message?: unknown;
  requestId?: unknown;
  details?: unknown;
}

/**
 * Thrown by the client's own fetch wrapper when *it* gave up on a request.
 *
 * This exists because the abort cannot be reliably recognised from the error.
 * Since SDK 56, `globalThis.fetch` is Expo's implementation, and it wraps an
 * abort in a `FetchError` - a plain `Error` subclass that never sets `name`,
 * so `name === 'AbortError'` is false. Which of the two paths an abort takes
 * depends on whether it lands while the request is in flight (a DOMException
 * named AbortError, reading the body) or before it starts (a FetchError), so
 * sniffing the error is guesswork. The wrapper owns the AbortController and
 * therefore simply knows, and says so.
 */
export class TimeoutError extends Error {
  constructor(message = 'Request timed out') {
    super(message);
    this.name = 'TimeoutError';
    Object.setPrototypeOf(this, TimeoutError.prototype);
  }
}

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';
const NETWORK_MESSAGE =
  'Could not reach the server. Check your connection and try again.';
const TIMEOUT_MESSAGE = 'The server took too long to answer. Try again.';

export class ApiError extends Error {
  /** The HTTP status, or 0 when the request never got an answer. */
  readonly statusCode: number;
  readonly kind: ApiErrorKind;
  /**
   * The backend's request id, also returned as the X-Request-Id header. Worth
   * surfacing on a 5xx: it is the one string that finds the request in the
   * server logs.
   */
  readonly requestId: string | null;
  /**
   * The individual field messages from a validation 400. Empty for every
   * other error. `message` already holds them joined, for the simple case.
   */
  readonly fieldMessages: readonly string[];
  /**
   * Seconds to wait, from a 429's Retry-After header. Null when the header is
   * absent or unparseable.
   */
  readonly retryAfterSeconds: number | null;
  /**
   * The opt-in `details` object the backend attaches to the few conflicts the
   * client has to act on rather than just display - today, the 409 from
   * starting a session while another is running.
   */
  readonly details: Record<string, unknown> | null;

  constructor(init: {
    message: string;
    statusCode: number;
    kind: ApiErrorKind;
    requestId?: string | null;
    fieldMessages?: readonly string[];
    retryAfterSeconds?: number | null;
    details?: Record<string, unknown> | null;
  }) {
    super(init.message);
    this.name = 'ApiError';
    this.statusCode = init.statusCode;
    this.kind = init.kind;
    this.requestId = init.requestId ?? null;
    this.fieldMessages = init.fieldMessages ?? [];
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
    this.details = init.details ?? null;
    // Subclassing a built-in survives native classes fine, but not every
    // transpile target, and `instanceof ApiError` is load-bearing here.
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  /** True for the statuses that mean "the token is no good any more". */
  get isUnauthorized(): boolean {
    return this.statusCode === 401;
  }

  /** True when retrying the same request could plausibly work. */
  get isRetryable(): boolean {
    return (
      this.kind !== 'http' || this.statusCode === 429 || this.statusCode >= 500
    );
  }

  /** Build from a response the server actually sent. */
  static fromResponse(response: Response, body: unknown): ApiError {
    const parsed = parseErrorBody(body);
    return new ApiError({
      message: parsed.message ?? fallbackMessageForStatus(response.status),
      statusCode: response.status,
      kind: 'http',
      requestId: parsed.requestId,
      fieldMessages: parsed.fieldMessages,
      retryAfterSeconds: parseRetryAfter(response.headers.get('retry-after')),
      details: parsed.details,
    });
  }

  /**
   * Build from whatever `fetch` threw: a dropped connection, or a timeout.
   * Neither carries a status.
   *
   * `TimeoutError` is the reliable signal, raised by this app's own wrapper.
   * The `name === 'AbortError'` check stays as a second route, because an
   * abort that lands while the response body is being read surfaces as a
   * DOMException from the stream rather than through the wrapper's catch.
   */
  static fromThrown(thrown: unknown): ApiError {
    if (thrown instanceof ApiError) return thrown;

    const aborted =
      thrown instanceof TimeoutError ||
      (typeof thrown === 'object' &&
        thrown !== null &&
        'name' in thrown &&
        (thrown as { name?: unknown }).name === 'AbortError');

    return new ApiError({
      message: aborted ? TIMEOUT_MESSAGE : NETWORK_MESSAGE,
      statusCode: 0,
      kind: aborted ? 'timeout' : 'network',
    });
  }
}

/**
 * Pull the human-readable parts out of an error body. Deliberately total: a
 * 502 from Render's load balancer is an HTML page, not this shape, and a
 * crashed server might send nothing at all.
 */
export function parseErrorBody(body: unknown): {
  message: string | null;
  requestId: string | null;
  fieldMessages: readonly string[];
  details: Record<string, unknown> | null;
} {
  if (typeof body !== 'object' || body === null) {
    return {
      message: typeof body === 'string' && body.trim() ? body.trim() : null,
      requestId: null,
      fieldMessages: [],
      details: null,
    };
  }

  const { message, requestId, details } = body as ErrorBody;

  const fieldMessages = Array.isArray(message)
    ? message.filter((m): m is string => typeof m === 'string')
    : [];

  return {
    message:
      fieldMessages.length > 0
        ? fieldMessages.join('\n')
        : typeof message === 'string' && message.trim()
          ? message
          : null,
    requestId: typeof requestId === 'string' ? requestId : null,
    fieldMessages,
    details:
      typeof details === 'object' && details !== null && !Array.isArray(details)
        ? (details as Record<string, unknown>)
        : null,
  };
}

/**
 * Retry-After is allowed to be either a number of seconds or an HTTP date
 * (RFC 9110). The backend's lockout sends seconds, but a proxy in front of it
 * is free to send a date, so both are handled.
 *
 * `now` is injectable so the date branch is testable without faking the clock.
 */
export function parseRetryAfter(
  header: string | null | undefined,
  now: number = Date.now(),
): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? seconds : null;
  }

  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) return null;
  return Math.max(0, Math.ceil((timestamp - now) / 1000));
}

/**
 * "try again in N minutes", for the login lockout. Rounds up, because telling
 * someone to wait 14 minutes when it is really 14m40s invites a second
 * failure and a second 15-minute lockout.
 */
export function formatRetryAfter(seconds: number | null): string | null {
  if (seconds === null || seconds <= 0) return null;
  if (seconds < 60) {
    return `Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
}

/**
 * The single string to put in front of the user: the server's own message,
 * plus the wait hint when there is one.
 */
export function describeApiError(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return error instanceof Error && error.message
      ? error.message
      : GENERIC_MESSAGE;
  }
  const wait = formatRetryAfter(error.retryAfterSeconds);
  return wait ? `${error.message} ${wait}` : error.message;
}

function fallbackMessageForStatus(status: number): string {
  if (status === 401) return 'Your session has expired. Please log in again.';
  if (status === 403) return 'You are not allowed to do that.';
  if (status === 404) return 'Not found.';
  if (status === 429) return 'Too many attempts.';
  if (status >= 500) return 'The server had a problem. Please try again.';
  return GENERIC_MESSAGE;
}
