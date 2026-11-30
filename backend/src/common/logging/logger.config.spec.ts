import pino from 'pino';
import { Writable } from 'node:stream';
import { buildLoggerOptions, REDACTED_PATHS } from './logger.config';
import { isSaneRequestId, resolveRequestId } from './request-id';

/**
 * Redaction is the kind of control that is easy to configure wrongly and
 * never notice, because the proof of failure is a secret sitting in a log
 * file nobody reads. So this test runs a real pino instance with the real
 * redact list, writes a record that contains every sensitive field we know
 * of, and asserts on the bytes that came out.
 */
function captureLog(record: Record<string, unknown>): string {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(String(chunk));
      callback();
    },
  });
  const logger = pino({ redact: { paths: REDACTED_PATHS } }, sink);
  logger.info(record, 'test');
  return lines.join('');
}

describe('logger redaction', () => {
  it('redacts the Authorization header, so a bearer token never lands in a log', () => {
    const output = captureLog({
      req: {
        method: 'GET',
        url: '/auth/me',
        headers: {
          authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.super-secret-token',
          'user-agent': 'LiftLog/1.0',
        },
      },
    });

    expect(output).not.toContain('super-secret-token');
    expect(output).toContain('[Redacted]');
    // Harmless headers still come through, or the logs would be useless.
    expect(output).toContain('LiftLog/1.0');
  });

  it('redacts cookies in both directions', () => {
    const output = captureLog({
      req: { headers: { cookie: 'session=abc123' } },
      res: { headers: { 'set-cookie': 'session=def456' } },
    });

    expect(output).not.toContain('abc123');
    expect(output).not.toContain('def456');
  });

  it('redacts password, passwordHash, token and accessToken wherever they appear', () => {
    const output = captureLog({
      password: 'correct horse battery staple',
      body: { password: 'nested-plaintext' },
      user: {
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$salt$hash',
        accessToken: 'leaked.access.token',
      },
      token: 'leaked.bare.token',
    });

    expect(output).not.toContain('correct horse battery staple');
    expect(output).not.toContain('nested-plaintext');
    expect(output).not.toContain('argon2id');
    expect(output).not.toContain('leaked.access.token');
    expect(output).not.toContain('leaked.bare.token');
  });
});

describe('buildLoggerOptions', () => {
  it('uses pretty output in development and raw JSON in production', () => {
    expect(buildLoggerOptions(false).pinoHttp).toMatchObject({
      transport: { target: 'pino-pretty' },
    });
    expect(buildLoggerOptions(true).pinoHttp).toMatchObject({
      transport: undefined,
      level: 'info',
    });
  });
});

describe('resolveRequestId', () => {
  it('reuses a sane incoming id, so a trace survives a proxy hop', () => {
    expect(resolveRequestId('abc-123-def-456')).toBe('abc-123-def-456');
  });

  it.each([
    ['too short', 'abc'],
    ['too long', 'a'.repeat(129)],
    ['a newline, which would forge a log line', 'abcdefgh\ninjected'],
    ['HTML, which would be reflected in the error body', '<script>abcdefgh'],
    ['a repeated header collapsed by Express', 'abcdefgh,ijklmnop'],
    ['not a string', 42],
    ['absent', undefined],
  ])('generates a fresh UUID when the incoming id is %s', (_label, value) => {
    const id = resolveRequestId(value);

    expect(id).not.toBe(value);
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it('accepts its own generated ids, so an echoed id round-trips', () => {
    expect(isSaneRequestId(resolveRequestId(undefined))).toBe(true);
  });
});
