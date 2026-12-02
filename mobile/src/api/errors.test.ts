import {
  ApiError,
  describeApiError,
  formatRetryAfter,
  parseErrorBody,
  parseRetryAfter,
  TimeoutError,
} from './errors';

/**
 * These are the tests that matter most in the whole app: every failure the
 * user ever sees is funnelled through ApiError, including the two shapes that
 * are not the backend's standard body at all (a proxy's HTML 502, and a
 * rejected fetch with no response).
 */

function makeResponse(
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(null, { status, headers });
}

describe('parseErrorBody', () => {
  it('reads the backend standard error shape', () => {
    const parsed = parseErrorBody({
      statusCode: 409,
      error: 'Conflict',
      message: 'An account with that email already exists',
      path: '/auth/register',
      timestamp: '2026-12-02T10:00:00.000Z',
      requestId: 'req-123',
    });

    expect(parsed.message).toBe('An account with that email already exists');
    expect(parsed.requestId).toBe('req-123');
    expect(parsed.fieldMessages).toEqual([]);
    expect(parsed.details).toBeNull();
  });

  it('joins the array of field messages from a validation 400', () => {
    const parsed = parseErrorBody({
      statusCode: 400,
      message: ['email must be an email', 'password is too short'],
      requestId: 'req-400',
    });

    expect(parsed.fieldMessages).toEqual([
      'email must be an email',
      'password is too short',
    ]);
    expect(parsed.message).toBe(
      'email must be an email\npassword is too short',
    );
  });

  it('passes through the opt-in details object', () => {
    const parsed = parseErrorBody({
      message: 'A session is already in progress',
      details: { activeSessionId: 'abc', startedAt: '2026-12-02T09:00:00Z' },
    });

    expect(parsed.details).toEqual({
      activeSessionId: 'abc',
      startedAt: '2026-12-02T09:00:00Z',
    });
  });

  it('survives a body that is not the standard shape', () => {
    // Render's load balancer answers with HTML when the instance is down.
    expect(parseErrorBody('<html>502 Bad Gateway</html>').message).toBe(
      '<html>502 Bad Gateway</html>',
    );
    expect(parseErrorBody(null).message).toBeNull();
    expect(parseErrorBody(undefined).message).toBeNull();
    expect(parseErrorBody({ message: 42 }).message).toBeNull();
    // An array is not a details object, and must not be treated as one.
    expect(parseErrorBody({ details: ['a'] }).details).toBeNull();
  });
});

describe('parseRetryAfter', () => {
  it('reads a plain number of seconds', () => {
    expect(parseRetryAfter('900')).toBe(900);
    expect(parseRetryAfter('  42 ')).toBe(42);
    expect(parseRetryAfter('0')).toBe(0);
  });

  it('reads an HTTP date, relative to now', () => {
    const now = Date.parse('2026-12-02T12:00:00.000Z');
    expect(parseRetryAfter('Wed, 02 Dec 2026 12:05:00 GMT', now)).toBe(300);
  });

  it('never returns a negative wait for a date in the past', () => {
    const now = Date.parse('2026-12-02T12:00:00.000Z');
    expect(parseRetryAfter('Wed, 02 Dec 2026 11:00:00 GMT', now)).toBe(0);
  });

  it('returns null when the header is missing or unparseable', () => {
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter(undefined)).toBeNull();
    expect(parseRetryAfter('')).toBeNull();
    expect(parseRetryAfter('   ')).toBeNull();
    expect(parseRetryAfter('soon')).toBeNull();
  });
});

describe('formatRetryAfter', () => {
  it('rounds minutes up, so the advice is never too optimistic', () => {
    expect(formatRetryAfter(880)).toBe('Try again in 15 minutes.');
    expect(formatRetryAfter(60)).toBe('Try again in 1 minute.');
    expect(formatRetryAfter(61)).toBe('Try again in 2 minutes.');
  });

  it('uses seconds under a minute', () => {
    expect(formatRetryAfter(30)).toBe('Try again in 30 seconds.');
    expect(formatRetryAfter(1)).toBe('Try again in 1 second.');
  });

  it('says nothing when there is nothing to say', () => {
    expect(formatRetryAfter(null)).toBeNull();
    expect(formatRetryAfter(0)).toBeNull();
  });
});

describe('ApiError.fromResponse', () => {
  it('builds a 409 from the standard shape', () => {
    const error = ApiError.fromResponse(makeResponse(409), {
      statusCode: 409,
      message: 'An account with that email already exists',
      requestId: 'req-409',
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.statusCode).toBe(409);
    expect(error.kind).toBe('http');
    expect(error.message).toBe('An account with that email already exists');
    expect(error.requestId).toBe('req-409');
    expect(error.isUnauthorized).toBe(false);
    expect(error.isRetryable).toBe(false);
  });

  it('carries Retry-After from the login lockout 429', () => {
    const error = ApiError.fromResponse(
      makeResponse(429, { 'retry-after': '900' }),
      { statusCode: 429, message: 'Too many failed attempts' },
    );

    expect(error.statusCode).toBe(429);
    expect(error.retryAfterSeconds).toBe(900);
    expect(error.isRetryable).toBe(true);
    expect(describeApiError(error)).toBe(
      'Too many failed attempts Try again in 15 minutes.',
    );
  });

  it('falls back to a per-status message when the body has none', () => {
    expect(ApiError.fromResponse(makeResponse(401), null).message).toBe(
      'Your session has expired. Please log in again.',
    );
    expect(ApiError.fromResponse(makeResponse(503), null).message).toBe(
      'The server had a problem. Please try again.',
    );
  });

  it('treats 401 as unauthorized and 5xx as retryable', () => {
    expect(ApiError.fromResponse(makeResponse(401), null).isUnauthorized).toBe(
      true,
    );
    expect(ApiError.fromResponse(makeResponse(500), null).isRetryable).toBe(
      true,
    );
    expect(ApiError.fromResponse(makeResponse(404), null).isRetryable).toBe(
      false,
    );
  });
});

describe('ApiError.fromThrown', () => {
  it('turns a rejected fetch into a network error', () => {
    // This is exactly what React Native rejects with when the phone cannot
    // reach the host: a TypeError with no status and no body.
    const error = ApiError.fromThrown(new TypeError('Network request failed'));

    expect(error.kind).toBe('network');
    expect(error.statusCode).toBe(0);
    expect(error.isRetryable).toBe(true);
    expect(error.message).toBe(
      'Could not reach the server. Check your connection and try again.',
    );
  });

  it('distinguishes an abort from a dropped connection', () => {
    const aborted = Object.assign(new Error('Aborted'), {
      name: 'AbortError',
    });
    const error = ApiError.fromThrown(aborted);

    expect(error.kind).toBe('timeout');
    expect(error.message).toBe(
      'The server took too long to answer. Try again.',
    );
  });

  it('recognises our own TimeoutError', () => {
    const error = ApiError.fromThrown(new TimeoutError());

    expect(error.kind).toBe('timeout');
    expect(error.statusCode).toBe(0);
    expect(error.isRetryable).toBe(true);
  });

  it("does not mistake Expo's FetchError wrapper for a dropped connection", () => {
    // Since SDK 56 the global fetch is Expo's. It wraps an abort in a
    // FetchError, which is a plain Error subclass that never sets `name`, so
    // `name === 'AbortError'` is false and sniffing the error would classify
    // every timeout as a network failure. This is the shape it produces.
    const expoFetchError = new Error(
      'fetch failed: The operation was aborted.',
    );
    expect(expoFetchError.name).toBe('Error');

    // Sniffed on its own, it reads as a network failure - which is exactly why
    // the client tells us instead, by throwing TimeoutError.
    expect(ApiError.fromThrown(expoFetchError).kind).toBe('network');
    expect(ApiError.fromThrown(new TimeoutError()).kind).toBe('timeout');
  });

  it('still recognises a DOMException-style abort from the body stream', () => {
    // The other abort path: a request aborted mid-flight surfaces while the
    // response body is read, as a DOMException named AbortError, which never
    // passes through the client's own catch.
    const streamAbort = Object.assign(new Error('The operation was aborted.'), {
      name: 'AbortError',
    });
    expect(ApiError.fromThrown(streamAbort).kind).toBe('timeout');
  });

  it('passes an ApiError straight through', () => {
    const original = ApiError.fromResponse(makeResponse(404), null);
    expect(ApiError.fromThrown(original)).toBe(original);
  });
});

describe('describeApiError', () => {
  it('handles something that is not an ApiError at all', () => {
    expect(describeApiError(new Error('boom'))).toBe('boom');
    expect(describeApiError('nope')).toBe(
      'Something went wrong. Please try again.',
    );
  });
});
