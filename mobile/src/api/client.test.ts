/**
 * Tests the real request path: openapi-fetch -> the timeout wrapper -> fetch.
 *
 * This file exists because of a bug the rest of the suite could not have
 * caught. `GET /health` works, because it is a bare `fetch` in health.ts that
 * never touches this path. A `POST` with a JSON body goes through all of it,
 * and the one thing no type can check is whether the Request that
 * openapi-fetch built survives being handed to `fetch(request, { signal })` -
 * which is what the wrapper does in order to attach a timeout.
 *
 * openapi-fetch calls `fetch(request, undefined)` with a Request built from
 * `globalThis.Request`, so these tests substitute the global `fetch` and
 * inspect exactly what arrives.
 */

interface SeenCall {
  input: unknown;
  init: RequestInit | undefined;
}

const seen: SeenCall[] = [];
let respondWith: () => Response;

/**
 * Stand-in for the platform fetch. It applies the one behaviour that matters:
 * a spec-compliant fetch merges its init over the Request it was given, the
 * way `new Request(request, init)` does. If the body or the headers cannot
 * survive that merge, this is where it shows.
 */
function installFetch(
  merge: (input: Request, init: RequestInit | undefined) => Request | null,
): void {
  globalThis.fetch = jest.fn(
    async (input: unknown, init?: RequestInit): Promise<Response> => {
      const merged = input instanceof Request ? merge(input, init) : null;
      seen.push({ input: merged ?? input, init });
      return respondWith();
    },
  ) as unknown as typeof fetch;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * Loaded fresh per test: client.ts holds the bearer token in a module
 * variable, and builds its openapi-fetch client at import time.
 *
 * `require` rather than a dynamic `import()`: Jest runs these as CommonJS
 * here, so `import()` needs --experimental-vm-modules, and `jest.resetModules`
 * only clears the CommonJS registry anyway.
 */
function loadClient(): typeof import('./client') & {
  ApiError: typeof import('./errors').ApiError;
} {
  jest.resetModules();
  // `ApiError` comes from the same freshly-loaded registry as the client.
  // Importing it at the top of the file instead gives a *different* class
  // object after resetModules, and `toBeInstanceOf` then fails with the
  // memorable "Expected constructor: ApiError, Received constructor:
  // ApiError".
  /* eslint-disable @typescript-eslint/no-require-imports */
  const client = require('./client') as typeof import('./client');
  const { ApiError } = require('./errors') as typeof import('./errors');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { ...client, ApiError };
}

const REGISTER_BODY = {
  email: 'lifter@example.com',
  password: 'correct horse battery staple',
  name: 'Prince',
};

/**
 * The client logs the raw failure to the Metro console in __DEV__, which
 * jest-expo sets to true. Silenced so a deliberately-failing test does not
 * print a scary stack into a passing run.
 */
let logSpy: jest.SpyInstance;

beforeEach(() => {
  logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  seen.length = 0;
  respondWith = () =>
    jsonResponse(201, {
      accessToken: 'token-123',
      user: {
        id: 'u1',
        email: 'lifter@example.com',
        name: 'Prince',
        createdAt: '2026-12-03T00:00:00.000Z',
      },
    });
});

afterEach(() => {
  logSpy.mockRestore();
});

describe('POST with a JSON body', () => {
  /**
   * The regression test. `fetch(request, { signal })` must not cost us the
   * body: a POST /auth/register that arrives with no body is a 400 from
   * class-validator, and one the platform refuses to send at all is reported
   * to the user as "could not reach the server".
   */
  it('reaches fetch with its method, headers and body intact', async () => {
    installFetch((input, init) => new Request(input, init));
    const { api, call } = loadClient();

    const result = await call(() =>
      api.POST('/auth/register', { body: REGISTER_BODY }),
    );

    expect(result.accessToken).toBe('token-123');
    expect(seen).toHaveLength(1);

    const request = seen[0]?.input as Request;
    expect(request.method).toBe('POST');
    expect(request.url).toContain('/auth/register');
    expect(request.headers.get('content-type')).toContain('application/json');

    // The whole point: the serialized body is still there after the merge.
    await expect(request.text()).resolves.toBe(JSON.stringify(REGISTER_BODY));
  });

  it('attaches an abort signal without discarding the init', async () => {
    installFetch((input, init) => new Request(input, init));
    const { api, call } = loadClient();

    await call(() => api.POST('/auth/register', { body: REGISTER_BODY }));

    const init = seen[0]?.init;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.signal?.aborted).toBe(false);
  });

  it('sends the bearer token on a POST that needs one', async () => {
    installFetch((input, init) => new Request(input, init));
    const { api, call, setAccessToken } = loadClient();

    setAccessToken('jwt-abc');
    respondWith = () => jsonResponse(201, { id: 's1' });

    await call(() => api.POST('/sessions', { body: {} }));

    const request = seen[0]?.input as Request;
    expect(request.headers.get('authorization')).toBe('Bearer jwt-abc');
  });

  /**
   * A fetch that ignores the init entirely still has to work, because the
   * timeout is a nicety and the request is not. This pins the wrapper's
   * contract rather than the platform's: the body comes from the Request, so
   * it survives even where the signal does not.
   */
  it('still sends the body when the platform ignores the init', async () => {
    installFetch((input) => input);
    const { api, call } = loadClient();

    await call(() => api.POST('/auth/register', { body: REGISTER_BODY }));

    const request = seen[0]?.input as Request;
    expect(request.method).toBe('POST');
    await expect(request.text()).resolves.toBe(JSON.stringify(REGISTER_BODY));
  });
});

describe('failures on the POST path', () => {
  it('turns a rejected fetch into a network ApiError, not a timeout', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    const { api, call, ApiError } = loadClient();

    const thrown = await call(() =>
      api.POST('/auth/register', { body: REGISTER_BODY }),
    ).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(ApiError);
    expect(
      (thrown as InstanceType<typeof import('./errors').ApiError>).kind,
    ).toBe('network');
    expect(
      (thrown as InstanceType<typeof import('./errors').ApiError>).statusCode,
    ).toBe(0);

    // The point of the diagnostic: the raw cause is printed before ApiError
    // replaces it with "could not reach the server".
    const logged = logSpy.mock.calls.map((args) => args.join(' ')).join(' ');
    expect(logged).toContain('/auth/register');
    expect(logged).toContain('Network request failed');
    expect(logged).toContain('TypeError');
  });

  it('surfaces the backend 409 message rather than a network error', async () => {
    installFetch((input, init) => new Request(input, init));
    respondWith = () =>
      jsonResponse(409, {
        statusCode: 409,
        error: 'Conflict',
        message: 'An account with that email already exists',
        requestId: 'req-409',
      });
    const { api, call, ApiError } = loadClient();

    const thrown = await call(() =>
      api.POST('/auth/register', { body: REGISTER_BODY }),
    ).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(ApiError);
    expect(
      (thrown as InstanceType<typeof import('./errors').ApiError>).statusCode,
    ).toBe(409);
    expect(
      (thrown as InstanceType<typeof import('./errors').ApiError>).kind,
    ).toBe('http');
    expect(
      (thrown as InstanceType<typeof import('./errors').ApiError>).message,
    ).toBe('An account with that email already exists');
  });

  /**
   * An empty 204 has no JSON to parse. DELETE /users/me is the real case, and
   * it must not be mistaken for a failure.
   */
  it('handles a 204 with no body', async () => {
    installFetch((input, init) => new Request(input, init));
    respondWith = () => new Response(null, { status: 204 });
    const { api, callEmpty, setAccessToken } = loadClient();

    setAccessToken('jwt-abc');
    await expect(
      callEmpty(() => api.DELETE('/users/me', { body: { password: 'pw' } })),
    ).resolves.toBeUndefined();
  });
});

/**
 * The bug this file was created to chase, finally reproduced.
 *
 * Since SDK 56 the global `fetch` is Expo's, and it resolves to a
 * `FetchResponse extends ConcreteNativeResponse` - which is emphatically not a
 * `globalThis.Response`. openapi-fetch validates anything a middleware returns
 * with `result instanceof Response`, so a middleware that returned the
 * response made it throw on *every* request on the device, reported to the
 * user as "could not reach the server".
 *
 * Jest's global `Response` is the real one, so the ordinary tests above could
 * never have caught this. This class is the point: it behaves like a Response
 * and fails `instanceof Response`, which is exactly the device's situation.
 */
class ForeignRealmResponse {
  constructor(private readonly inner: Response) {}
  get ok(): boolean {
    return this.inner.ok;
  }
  get status(): number {
    return this.inner.status;
  }
  get url(): string {
    return this.inner.url;
  }
  get headers(): Headers {
    return this.inner.headers;
  }
  json(): Promise<unknown> {
    return this.inner.json();
  }
  text(): Promise<string> {
    return this.inner.text();
  }
}

describe('a fetch whose Response is not globalThis.Response', () => {
  function installForeignFetch(status: number, body: unknown): void {
    globalThis.fetch = jest.fn(async (): Promise<Response> => {
      const real = jsonResponse(status, body);
      return new ForeignRealmResponse(real) as unknown as Response;
    }) as unknown as typeof fetch;
  }

  it('still succeeds, because the middleware returns nothing', async () => {
    installForeignFetch(201, { accessToken: 'token-123', user: { id: 'u1' } });
    const { api, call } = loadClient();

    const result = await call(() =>
      api.POST('/auth/register', { body: REGISTER_BODY }),
    );

    expect(result.accessToken).toBe('token-123');
  });

  it('reports a 409 as the backend 409, not as a network failure', async () => {
    // The exact reported symptom: the server answered 409 "email already
    // exists" in 3ms, and the app said it could not reach the server.
    installForeignFetch(409, {
      statusCode: 409,
      error: 'Conflict',
      message: 'An account with that email already exists',
    });
    const { api, call, ApiError } = loadClient();

    const thrown = await call(() =>
      api.POST('/auth/register', { body: REGISTER_BODY }),
    ).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(ApiError);
    const apiError = thrown as InstanceType<typeof import('./errors').ApiError>;
    expect(apiError.kind).toBe('http');
    expect(apiError.statusCode).toBe(409);
    expect(apiError.message).toBe('An account with that email already exists');
  });

  it('still fires the global 401 handler', async () => {
    // The 401 hook lives in the same middleware, so "return nothing" must not
    // have cost us the sign-out path.
    installForeignFetch(401, { statusCode: 401, message: 'Unauthorized' });
    const { api, call, setAccessToken, setUnauthorizedHandler } = loadClient();
    const onUnauthorized = jest.fn();

    setAccessToken('expired-jwt');
    setUnauthorizedHandler(onUnauthorized);

    await call(() => api.GET('/exercises', {})).catch(() => undefined);

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('attaches the bearer token, since onRequest returns nothing either', async () => {
    const calls: Request[] = [];
    globalThis.fetch = jest.fn(async (input: unknown): Promise<Response> => {
      calls.push(input as Request);
      return new ForeignRealmResponse(
        jsonResponse(200, { items: [] }),
      ) as unknown as Response;
    }) as unknown as typeof fetch;
    const { api, call, setAccessToken } = loadClient();

    setAccessToken('jwt-abc');
    await call(() => api.GET('/exercises', {}));

    expect(calls[0]?.headers.get('authorization')).toBe('Bearer jwt-abc');
  });
});
