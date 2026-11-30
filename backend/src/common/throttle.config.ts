import type { ThrottlerOptions } from '@nestjs/throttler';

/**
 * App-wide per-IP default. Generous on purpose: a lifter flicking between
 * screens mid-workout fires a burst of reads, and the mobile app retries.
 * This exists to blunt scraping and brute force, not to shape traffic.
 */
export const DEFAULT_THROTTLE: ThrottlerOptions = { ttl: 60_000, limit: 100 };

/**
 * Override applied to /auth/register and /auth/login with @Throttle. The
 * key is 'default' because it replaces the config of the throttler named
 * 'default' for those handlers, rather than adding a second bucket.
 */
export const AUTH_THROTTLE = { default: { ttl: 60_000, limit: 5 } };
