import { Injectable } from '@nestjs/common';
import {
  LOCKOUT_WINDOW_MS,
  LockoutState,
  LoginAttemptStore,
  MAX_FAILED_ATTEMPTS,
} from './login-attempt-store';

/**
 * Hard cap on tracked keys. Without it, spraying random addresses at
 * /auth/login would grow this map without bound: the lockout would become
 * its own memory-exhaustion bug. When full we evict the entry whose latest
 * failure is oldest, which is also the one closest to expiring anyway.
 */
const MAX_TRACKED_KEYS = 10_000;

interface Attempts {
  /** Failure timestamps inside the window, oldest first. */
  timestamps: number[];
}

/**
 * In-memory implementation. Known limitations, accepted for now:
 *
 *  - Per instance. Two Render instances means two independent counters, so
 *    the effective allowance doubles. Needs Redis to be correct when we
 *    scale out (the same caveat as the throttler's in-memory storage).
 *  - Lost on restart or redeploy, which hands an attacker a clean slate.
 *  - No persistence means no audit trail of failed logins.
 */
@Injectable()
export class MemoryLoginAttemptStore extends LoginAttemptStore {
  private readonly attempts = new Map<string, Attempts>();

  async isLocked(key: string): Promise<LockoutState | null> {
    const recent = this.recentFailures(key);
    if (recent.length < MAX_FAILED_ATTEMPTS) {
      return null;
    }

    // The lock runs for a full window from the most recent failure, so
    // hammering the endpoint while locked keeps extending it.
    const lockedUntilMs = recent[recent.length - 1] + LOCKOUT_WINDOW_MS;
    return {
      lockedUntil: new Date(lockedUntilMs),
      // Rounded up: Retry-After must not tell the client to come back a
      // fraction of a second early and get another 429.
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((lockedUntilMs - Date.now()) / 1000),
      ),
    };
  }

  async recordFailure(key: string): Promise<void> {
    const timestamps = this.recentFailures(key);
    timestamps.push(Date.now());
    this.attempts.set(key, { timestamps });
    this.evictIfFull(key);
  }

  async reset(key: string): Promise<void> {
    this.attempts.delete(key);
  }

  /**
   * Returns this key's failures that are still inside the window, pruning
   * the expired ones as a side effect. Pruning on read is what makes the
   * lock expire on its own without a timer or a sweep job.
   */
  private recentFailures(key: string): number[] {
    const cutoff = Date.now() - LOCKOUT_WINDOW_MS;
    const existing = this.attempts.get(key);
    if (!existing) {
      return [];
    }

    const recent = existing.timestamps.filter(
      (timestamp) => timestamp > cutoff,
    );
    if (recent.length === 0) {
      this.attempts.delete(key);
      return [];
    }
    existing.timestamps = recent;
    return recent;
  }

  private evictIfFull(justAdded: string): void {
    if (this.attempts.size <= MAX_TRACKED_KEYS) {
      return;
    }

    let oldestKey: string | undefined;
    let oldestAt = Infinity;
    for (const [key, { timestamps }] of this.attempts) {
      if (key === justAdded) continue;
      const latest = timestamps[timestamps.length - 1] ?? 0;
      if (latest < oldestAt) {
        oldestAt = latest;
        oldestKey = key;
      }
    }
    if (oldestKey !== undefined) {
      this.attempts.delete(oldestKey);
    }
  }
}
