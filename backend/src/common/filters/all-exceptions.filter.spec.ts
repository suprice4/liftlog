import {
  BadRequestException,
  ConflictException,
  HttpStatus,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import {
  AllExceptionsFilter,
  ErrorResponseBody,
} from './all-exceptions.filter';

/**
 * The filter is driven directly with a fake ArgumentsHost. That is enough to
 * assert the two things that matter: the response shape is always the same,
 * and a server-side error never carries implementation detail to the client.
 */
function createHost(url = '/exercises', requestId = 'req-abc-123') {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ originalUrl: url, url, id: requestId }),
      getResponse: () => ({ status }),
    }),
  } as unknown as ArgumentsHost;
  return {
    host,
    status,
    body: () => json.mock.calls[0][0] as ErrorResponseBody,
  };
}

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;
  let logger: { error: jest.Mock; warn: jest.Mock };

  beforeEach(() => {
    logger = { error: jest.fn(), warn: jest.fn() };
    filter = new AllExceptionsFilter(logger as never);
  });

  it('gives every error the same six fields', () => {
    const { host, status, body } = createHost('/auth/login');

    filter.catch(new ConflictException('Already taken'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(body()).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Already taken',
      path: '/auth/login',
      timestamp: expect.any(String),
      requestId: 'req-abc-123',
    });
  });

  describe('Prisma known errors', () => {
    it('maps P2002 (unique constraint) to 409', () => {
      const { host, status, body } = createHost();

      filter.catch({ code: 'P2002', meta: { target: ['email'] } }, host);

      expect(status).toHaveBeenCalledWith(409);
      expect(body().message).toBe('That value is already taken');
      // The constraint target would tell a client about our schema.
      expect(JSON.stringify(body())).not.toContain('email');
    });

    it('maps P2025 (record not found) to 404', () => {
      const { host, status } = createHost();

      filter.catch({ code: 'P2025' }, host);

      expect(status).toHaveBeenCalledWith(404);
    });

    it('maps P2003 (foreign key constraint) to 409', () => {
      const { host, status } = createHost();

      filter.catch({ code: 'P2003' }, host);

      expect(status).toHaveBeenCalledWith(409);
    });

    it('treats an unmapped Prisma code as a 500 with no detail', () => {
      const { host, status, body } = createHost();

      filter.catch({ code: 'P1001', message: 'Cannot reach database' }, host);

      expect(status).toHaveBeenCalledWith(500);
      expect(body().message).toBe('Internal server error');
      expect(JSON.stringify(body())).not.toContain('Cannot reach database');
    });
  });

  describe('unknown errors', () => {
    it('hides the message and the stack behind a generic 500', () => {
      const { host, status, body } = createHost();

      filter.catch(
        new Error('connection string postgres://user:hunter2@db/liftlog'),
        host,
      );

      expect(status).toHaveBeenCalledWith(500);
      expect(body().message).toBe('Internal server error');
      expect(JSON.stringify(body())).not.toContain('hunter2');
    });

    it('logs the real error so it is not lost', () => {
      const { host } = createHost();
      const error = new Error('boom');

      filter.catch(error, host);

      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ err: error, requestId: 'req-abc-123' }),
        'Unhandled exception',
      );
    });

    it('does not leak the message of a thrown 5xx HttpException either', () => {
      const { host, body } = createHost();

      filter.catch(
        new InternalServerErrorException('Prisma pool exhausted'),
        host,
      );

      expect(body().message).toBe('Internal server error');
    });

    it('turns a non-Error throw into a 500', () => {
      const { host, status, body } = createHost();

      filter.catch('a string was thrown', host);

      expect(status).toHaveBeenCalledWith(500);
      expect(body().message).toBe('Internal server error');
    });
  });

  it('passes validation field messages through on a 400', () => {
    const { host, body } = createHost('/auth/register');

    filter.catch(
      new BadRequestException([
        'email must be an email',
        'password must be longer than or equal to 8 characters',
      ]),
      host,
    );

    expect(body().message).toEqual([
      'email must be an email',
      'password must be longer than or equal to 8 characters',
    ]);
  });

  describe('the optional details field', () => {
    it('passes an explicit details object through on a client error', () => {
      const { host, body } = createHost('/sessions');

      filter.catch(
        new ConflictException({
          message: 'You already have a session in progress.',
          details: { activeSessionId: 'abc', startedAt: '2026-11-30T17:00Z' },
        }),
        host,
      );

      expect(body()).toMatchObject({
        statusCode: 409,
        message: 'You already have a session in progress.',
        details: { activeSessionId: 'abc', startedAt: '2026-11-30T17:00Z' },
      });
    });

    it('omits the key entirely when a service did not opt in', () => {
      const { host, body } = createHost('/sessions');

      filter.catch(new NotFoundException('Session not found'), host);

      expect(body()).not.toHaveProperty('details');
    });

    it('never carries details out of a 5xx', () => {
      const { host, body } = createHost('/sessions');

      filter.catch(
        new InternalServerErrorException({
          message: 'connection string: postgres://user:pw@host',
          details: { query: 'SELECT * FROM "User"' },
        }),
        host,
      );

      expect(body().message).toBe('Internal server error');
      expect(body()).not.toHaveProperty('details');
    });

    it('ignores a details value that is not a plain object', () => {
      const { host, body } = createHost('/sessions');

      filter.catch(
        new ConflictException({ message: 'nope', details: ['a', 'b'] }),
        host,
      );

      expect(body()).not.toHaveProperty('details');
    });
  });

  it('logs a client error at warn, not error', () => {
    const { host } = createHost();

    filter.catch(new NotFoundException('Nope'), host);

    expect(logger.warn).toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });
});
