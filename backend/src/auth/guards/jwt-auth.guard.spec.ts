import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { JWT_ALGORITHM, JWT_AUDIENCE, JWT_ISSUER } from '../jwt.constants';
import type { AuthenticatedRequest } from '../types/authenticated-request';
import { JwtAuthGuard } from './jwt-auth.guard';

const TEST_SECRET = 'test-secret-that-is-at-least-32-characters-long';

/**
 * A real JwtService here rather than a mock, because the behaviour under
 * test *is* the verification: signature checking and expiry are what we
 * want to prove, and mocking them away would test nothing.
 *
 * Only the Express/Nest plumbing is faked: a minimal ExecutionContext
 * carrying the headers, so the guard can be driven without an HTTP server.
 */
function createContext(headers: Record<string, string> = {}): {
  context: ExecutionContext;
  request: AuthenticatedRequest;
} {
  const request = { headers } as unknown as AuthenticatedRequest;
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
  } as unknown as ExecutionContext;
  return { context, request };
}

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let jwtService: JwtService;
  let reflector: Reflector;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        // Mirrors auth.module.ts: the iss/aud/alg pinning is the thing
        // several of the tests below are about, so it must not be dropped
        // here or they would pass against a guard that checks nothing.
        JwtModule.register({
          secret: TEST_SECRET,
          signOptions: {
            expiresIn: '7d',
            algorithm: JWT_ALGORITHM,
            issuer: JWT_ISSUER,
            audience: JWT_AUDIENCE,
          },
          verifyOptions: {
            algorithms: [JWT_ALGORITHM],
            issuer: JWT_ISSUER,
            audience: JWT_AUDIENCE,
          },
        }),
      ],
      providers: [JwtAuthGuard],
    }).compile();

    guard = module.get(JwtAuthGuard);
    jwtService = module.get(JwtService);
    reflector = module.get(Reflector);
  });

  /** Makes every route look @Public(), or none of them. */
  function setPublic(isPublic: boolean) {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key: unknown) =>
        key === IS_PUBLIC_KEY ? isPublic : undefined,
      );
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('a @Public() route', () => {
    it('passes with no token at all', async () => {
      setPublic(true);
      const { context } = createContext();

      await expect(guard.canActivate(context)).resolves.toBe(true);
    });

    it('passes even with a garbage token, without attaching a user', async () => {
      setPublic(true);
      const { context, request } = createContext({
        authorization: 'Bearer total.nonsense',
      });

      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(request.user).toBeUndefined();
    });
  });

  describe('a protected route', () => {
    beforeEach(() => setPublic(false));

    it('accepts a valid token and attaches the user from its payload', async () => {
      const token = await jwtService.signAsync({
        sub: 'user-1',
        email: 'lifter@example.com',
      });
      const { context, request } = createContext({
        authorization: `Bearer ${token}`,
      });

      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(request.user).toEqual({
        id: 'user-1',
        email: 'lifter@example.com',
      });
    });

    it('rejects a missing Authorization header', async () => {
      const { context } = createContext();

      await expect(guard.canActivate(context)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rejects a non-bearer scheme', async () => {
      const { context } = createContext({ authorization: 'Basic abc123' });

      await expect(guard.canActivate(context)).rejects.toThrow(
        'Missing bearer token',
      );
    });

    it('rejects a malformed token', async () => {
      const { context } = createContext({
        authorization: 'Bearer not.a.jwt',
      });

      await expect(guard.canActivate(context)).rejects.toThrow(
        'Invalid or expired token',
      );
    });

    it('rejects a token signed with the wrong secret', async () => {
      const forged = new JwtService({
        secret: 'a-completely-different-secret-32-chars',
      });
      const token = await forged.signAsync({
        sub: 'user-1',
        email: 'attacker@example.com',
      });
      const { context } = createContext({
        authorization: `Bearer ${token}`,
      });

      await expect(guard.canActivate(context)).rejects.toThrow(
        'Invalid or expired token',
      );
    });

    it('rejects an expired token', async () => {
      // Signed as having expired an hour ago, so this exercises the real
      // exp check rather than waiting out a timer.
      const token = await jwtService.signAsync(
        { sub: 'user-1', email: 'lifter@example.com' },
        { expiresIn: '-1h' },
      );
      const { context } = createContext({
        authorization: `Bearer ${token}`,
      });

      await expect(guard.canActivate(context)).rejects.toThrow(
        'Invalid or expired token',
      );
    });

    it('does not attach a user when verification fails', async () => {
      const { context, request } = createContext({
        authorization: 'Bearer not.a.jwt',
      });

      await expect(guard.canActivate(context)).rejects.toThrow();
      expect(request.user).toBeUndefined();
    });
  });

  describe('issuer, audience and algorithm pinning', () => {
    beforeEach(() => setPublic(false));

    /** Signs with the right secret but whatever claims we hand it. */
    async function signWith(options: {
      issuer?: string;
      audience?: string;
    }): Promise<string> {
      const signer = new JwtService({ secret: TEST_SECRET });
      return signer.signAsync(
        { sub: 'user-1', email: 'lifter@example.com' },
        { algorithm: JWT_ALGORITHM, ...options },
      );
    }

    it('rejects a correctly signed token issued by something else', async () => {
      const token = await signWith({
        issuer: 'some-other-service',
        audience: JWT_AUDIENCE,
      });
      const { context } = createContext({ authorization: `Bearer ${token}` });

      await expect(guard.canActivate(context)).rejects.toThrow(
        'Invalid or expired token',
      );
    });

    it('rejects a correctly signed token meant for a different audience', async () => {
      const token = await signWith({
        issuer: JWT_ISSUER,
        audience: 'liftlog-admin',
      });
      const { context } = createContext({ authorization: `Bearer ${token}` });

      await expect(guard.canActivate(context)).rejects.toThrow(
        'Invalid or expired token',
      );
    });

    it('rejects a token with no iss/aud claims at all', async () => {
      const token = await signWith({});
      const { context } = createContext({ authorization: `Bearer ${token}` });

      await expect(guard.canActivate(context)).rejects.toThrow(
        'Invalid or expired token',
      );
    });

    it('accepts a token with both claims correct', async () => {
      const token = await signWith({
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
      const { context, request } = createContext({
        authorization: `Bearer ${token}`,
      });

      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(request.user).toEqual({
        id: 'user-1',
        email: 'lifter@example.com',
      });
    });

    it('rejects an unsigned "alg: none" token', async () => {
      // Hand-built, because no sane library will sign one for you: the
      // header claims no algorithm and the signature is empty. Verifying
      // without an algorithms allowlist is what makes this work elsewhere.
      const header = Buffer.from(
        JSON.stringify({ alg: 'none', typ: 'JWT' }),
      ).toString('base64url');
      const payload = Buffer.from(
        JSON.stringify({
          sub: 'attacker',
          email: 'attacker@example.com',
          iss: JWT_ISSUER,
          aud: JWT_AUDIENCE,
        }),
      ).toString('base64url');
      const { context } = createContext({
        authorization: `Bearer ${header}.${payload}.`,
      });

      await expect(guard.canActivate(context)).rejects.toThrow(
        'Invalid or expired token',
      );
    });
  });
});
