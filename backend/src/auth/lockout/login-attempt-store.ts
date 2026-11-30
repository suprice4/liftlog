/** Failures allowed inside the window before the key is locked. */
export const MAX_FAILED_ATTEMPTS = 5;

/**
 * Doubles as the window failures are counted in and the length of the lock,
 * which keeps the rule describable in one sentence: "5 failures in 15
 * minutes locks you out for 15 minutes".
 */
export const LOCKOUT_WINDOW_MS = 15 * 60_000;

export interface LockoutState {
  lockedUntil: Date;
  retryAfterSeconds: number;
}

/**
 * Per-account login throttling, separate from the per-IP throttler.
 *
 * Abstract class rather than an interface for the same reason as
 * PasswordHasher: in NestJS an abstract class is usable as a DI token, so
 * the module binds this token to an implementation and a future
 * RedisLoginAttemptStore is a one-line change with nothing else touched.
 * (Spring Boot equivalent: an interface plus one @Primary @Bean.)
 *
 * The key is the normalized email *as attempted*, whether or not an account
 * exists. Locking only real accounts would turn the 429 into an oracle for
 * which emails are registered.
 */
export abstract class LoginAttemptStore {
  /** Non-null while the key is locked. */
  abstract isLocked(key: string): Promise<LockoutState | null>;

  /** Called after a failed password check, or a failure for an unknown email. */
  abstract recordFailure(key: string): Promise<void>;

  /** Called after a successful login, clearing the counter. */
  abstract reset(key: string): Promise<void>;
}
