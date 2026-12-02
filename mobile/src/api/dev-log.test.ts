import { describeThrown } from './dev-log';

/**
 * The diagnostic has to work on the day it is needed, which is a day nobody
 * is writing tests. The failure it guards against is specific: `Error` fields
 * are not enumerable, so `JSON.stringify(new Error('x'))` is `"{}"` - a log
 * line that proves only that something happened.
 */
describe('describeThrown', () => {
  it('survives JSON.stringify, unlike a bare Error', () => {
    expect(JSON.stringify(new TypeError('Network request failed'))).toBe('{}');

    const described = describeThrown(new TypeError('Network request failed'));
    expect(JSON.parse(JSON.stringify(described))).toMatchObject({
      constructor: 'TypeError',
      name: 'TypeError',
      message: 'Network request failed',
    });
  });

  it("names the constructor, which identifies Expo's FetchError", () => {
    // The whole reason this exists: a FetchError's `name` is the useless
    // 'Error', so the constructor is the only thing that says which fetch
    // implementation rejected.
    class FetchError extends Error {}
    const described = describeThrown(
      new FetchError('fetch failed: The operation was aborted.'),
    ) as Record<string, unknown>;

    expect(described.constructor).toBe('FetchError');
    expect(described.name).toBe('Error');
  });

  it('follows the cause chain, which is where the real reason hides', () => {
    const root = new Error('ECONNREFUSED');
    const wrapper = new Error('fetch failed', { cause: root });

    const described = describeThrown(wrapper) as Record<string, unknown>;
    expect((described.cause as Record<string, unknown>).message).toBe(
      'ECONNREFUSED',
    );
  });

  it('stops following causes rather than looping forever', () => {
    // A cycle is not hypothetical: wrapping an error in itself is an easy
    // mistake, and a logger that hangs is worse than no logger.
    const looped: { cause?: unknown; message: string } = { message: 'loop' };
    looped.cause = looped;

    expect(() => JSON.stringify(describeThrown(looped))).not.toThrow();
  });

  it('handles values that are not Errors at all', () => {
    expect(describeThrown(null)).toBe('null');
    expect(describeThrown(undefined)).toBe('undefined');
    expect(describeThrown('a string')).toEqual({
      type: 'string',
      value: 'a string',
    });
    expect(describeThrown(42)).toEqual({ type: 'number', value: '42' });
  });

  it('includes a code when the platform supplies one', () => {
    const withCode = Object.assign(new Error('getaddrinfo failed'), {
      code: 'ENOTFOUND',
    });
    expect((describeThrown(withCode) as Record<string, unknown>).code).toBe(
      'ENOTFOUND',
    );
  });
});
