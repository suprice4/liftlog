import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { normalizeEmail } from '../../users/user-select';
import { LoginAttemptStore } from '../lockout/login-attempt-store';

export const LOGIN_LOCKED_MESSAGE =
  'Too many failed login attempts for this account. Try again later.';

/**
 * Per-account complement to the per-IP throttler: the IP limit stops one
 * machine hammering the API, this stops a distributed attack grinding
 * through passwords for one known email.
 *
 * It is a guard rather than logic inside AuthService for two reasons:
 *  1. A guard has the Response, so it can set Retry-After itself instead of
 *     threading a header out through an exception.
 *  2. It runs before the handler, so a locked account never pays for an
 *     argon2 verification - which is the expensive thing an attacker would
 *     otherwise be able to make us do for free.
 *
 * Recording failures and clearing the counter stay in AuthService, because
 * only the service knows whether the password was right.
 */
@Injectable()
export class LoginLockoutGuard implements CanActivate {
  constructor(private readonly store: LoginAttemptStore) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();

    // Guards run before the ValidationPipe, so this is the raw parsed JSON.
    // Anything that is not a string is left for the pipe to reject with a
    // 400; we must not throw on it or index into it.
    const email = (request.body as { email?: unknown } | undefined)?.email;
    if (typeof email !== 'string') {
      return true;
    }

    const lock = await this.store.isLocked(normalizeEmail(email));
    if (!lock) {
      return true;
    }

    http
      .getResponse<Response>()
      .setHeader('Retry-After', String(lock.retryAfterSeconds));
    // 429 and not 401: the credentials were not even checked. The body
    // still goes through AllExceptionsFilter, so it has the standard shape.
    throw new HttpException(LOGIN_LOCKED_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
  }
}
