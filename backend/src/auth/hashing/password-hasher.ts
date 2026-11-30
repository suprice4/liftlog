/**
 * The one seam between "we hash passwords" and "we use argon2".
 *
 * This is an abstract class rather than an interface because Nest's DI
 * resolves providers by runtime token, and interfaces do not exist at
 * runtime. An abstract class is both the type and the token, so swapping
 * argon2 for bcryptjs is a one-line change in auth.module.ts and nothing
 * else needs to know.
 */
export abstract class PasswordHasher {
  abstract hash(plain: string): Promise<string>;
  abstract verify(hash: string, plain: string): Promise<boolean>;
}
