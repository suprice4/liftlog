/**
 * Pinned claims for every token we mint and every token we accept.
 *
 * `iss`/`aud` mean a token is only valid for this API and this app. If the
 * same JWT_SECRET ever ends up reused by another service (a worker, a
 * staging deploy, a future admin tool), its tokens still will not open
 * this API, because the audience will not match.
 */
export const JWT_ISSUER = 'liftlog-api';
export const JWT_AUDIENCE = 'liftlog-app';

/**
 * HS256 explicitly, both when signing and as a verification allowlist.
 * Without `algorithms` on verify, a library will accept whatever the
 * token's own header asks for - which is how the classic "alg: none" and
 * RS256-public-key-as-HMAC-secret confusion attacks work. Naming the one
 * algorithm we use removes that whole class of bug.
 */
export const JWT_ALGORITHM = 'HS256' as const;
