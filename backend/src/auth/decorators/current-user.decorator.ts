import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../types/authenticated-request';
import type { CurrentUserData } from '../types/jwt-payload';

/**
 * Injects the authenticated user's id and email, taken from the verified
 * token rather than from anything the client sent in a body or query. Every
 * later feature scopes its queries with this.
 *
 * The throw is a guard against misuse: reaching this on a @Public() route
 * means there is no verified user, and silently returning undefined would
 * turn that mistake into an unscoped query.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CurrentUserData => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      throw new UnauthorizedException();
    }
    return request.user;
  },
);
