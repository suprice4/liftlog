import { LOCKOUT_WINDOW_MS, MAX_FAILED_ATTEMPTS } from './login-attempt-store';
import { MemoryLoginAttemptStore } from './memory-login-attempt-store';

const KEY = 'lifter@example.com';

/**
 * Fake timers rather than real waits: the behaviour under test is entirely
 * about a 15-minute window, and a test suite that actually waited 15
 * minutes would never be run.
 */
describe('MemoryLoginAttemptStore', () => {
  let store: MemoryLoginAttemptStore;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-11-30T12:00:00.000Z') });
    store = new MemoryLoginAttemptStore();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function fail(times: number, key = KEY) {
    for (let i = 0; i < times; i += 1) {
      await store.recordFailure(key);
    }
  }

  it('does not lock before the threshold', async () => {
    await fail(MAX_FAILED_ATTEMPTS - 1);

    await expect(store.isLocked(KEY)).resolves.toBeNull();
  });

  it('locks on exactly the fifth failure', async () => {
    await fail(MAX_FAILED_ATTEMPTS);

    const lock = await store.isLocked(KEY);
    expect(lock).not.toBeNull();
    expect(lock?.retryAfterSeconds).toBe(LOCKOUT_WINDOW_MS / 1000);
    expect(lock?.lockedUntil.toISOString()).toBe('2026-11-30T12:15:00.000Z');
  });

  it('reports a shrinking Retry-After as the lock runs down', async () => {
    await fail(MAX_FAILED_ATTEMPTS);
    jest.advanceTimersByTime(10 * 60_000);

    await expect(store.isLocked(KEY)).resolves.toMatchObject({
      retryAfterSeconds: 5 * 60,
    });
  });

  it('expires the lock once the window has passed', async () => {
    await fail(MAX_FAILED_ATTEMPTS);
    jest.advanceTimersByTime(LOCKOUT_WINDOW_MS + 1);

    await expect(store.isLocked(KEY)).resolves.toBeNull();
  });

  it('forgets failures that drop out of the window, so slow guessing never accumulates', async () => {
    await fail(MAX_FAILED_ATTEMPTS - 1);
    // Four failures age out...
    jest.advanceTimersByTime(LOCKOUT_WINDOW_MS + 1);
    // ...so a fifth, much later, is really the first.
    await fail(1);

    await expect(store.isLocked(KEY)).resolves.toBeNull();
  });

  it('clears the counter on reset, so a correct password un-arms the lockout', async () => {
    await fail(MAX_FAILED_ATTEMPTS - 1);
    await store.reset(KEY);
    await fail(MAX_FAILED_ATTEMPTS - 1);

    await expect(store.isLocked(KEY)).resolves.toBeNull();
  });

  it('tracks each key independently', async () => {
    await fail(MAX_FAILED_ATTEMPTS);

    await expect(store.isLocked(KEY)).resolves.not.toBeNull();
    await expect(
      store.isLocked('someone-else@example.com'),
    ).resolves.toBeNull();
  });

  it('extends the lock while a locked key keeps being hammered', async () => {
    await fail(MAX_FAILED_ATTEMPTS);
    jest.advanceTimersByTime(14 * 60_000);
    await fail(1);

    // Measured from the newest failure, not the fifth one.
    await expect(store.isLocked(KEY)).resolves.toMatchObject({
      retryAfterSeconds: LOCKOUT_WINDOW_MS / 1000,
    });
  });
});
