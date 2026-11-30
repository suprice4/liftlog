/**
 * What we put in the token, and what we expect back out of it.
 *
 * `sub` ("subject") is the registered JWT claim for the user's identity, so
 * we use it for the user id rather than inventing a field. `iat` and `exp`
 * are added by @nestjs/jwt when signing.
 */
export interface JwtPayload {
  sub: string;
  email: string;
  iat?: number;
  exp?: number;
}

/** What @CurrentUser() hands to a controller: identity only, from the token. */
export interface CurrentUserData {
  id: string;
  email: string;
}
