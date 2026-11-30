import type { Request } from 'express';
import type { CurrentUserData } from './jwt-payload';

/**
 * JwtAuthGuard attaches `user` after verifying the token, and
 * @CurrentUser() reads it back off. Optional because the property is absent
 * on a @Public() route, which never runs the verification.
 */
export interface AuthenticatedRequest extends Request {
  user?: CurrentUserData;
}
