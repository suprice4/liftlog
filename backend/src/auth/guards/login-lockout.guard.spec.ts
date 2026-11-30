import { ExecutionContext, HttpException } from '@nestjs/common';
import { LoginAttemptStore } from '../lockout/login-attempt-store';
import { LoginLockoutGuard } from './login-lockout.guard';

function createContext(body: unknown) {
  const setHeader = jest.fn();
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({ body }),
      getResponse: () => ({ setHeader }),
    }),
  } as unknown as ExecutionContext;
  return { context, setHeader };
}

describe('LoginLockoutGuard', () => {
  let store: { isLocked: jest.Mock } & Partial<LoginAttemptStore>;
  let guard: LoginLockoutGuard;

  beforeEach(() => {
    store = { isLocked: jest.fn().mockResolvedValue(null) };
    guard = new LoginLockoutGuard(store as unknown as LoginAttemptStore);
  });

  it('lets an unlocked attempt through', async () => {
    const { context } = createContext({ email: 'lifter@example.com' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(store.isLocked).toHaveBeenCalledWith('lifter@example.com');
  });

  it('normalizes the email before looking it up', async () => {
    const { context } = createContext({ email: '  LIFTER@Example.COM ' });

    await guard.canActivate(context);

    expect(store.isLocked).toHaveBeenCalledWith('lifter@example.com');
  });

  it('throws 429 and sets Retry-After when locked', async () => {
    store.isLocked.mockResolvedValue({
      lockedUntil: new Date('2026-11-30T12:15:00.000Z'),
      retryAfterSeconds: 742,
    });
    const { context, setHeader } = createContext({
      email: 'lifter@example.com',
    });

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      status: 429,
    });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      HttpException,
    );
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '742');
  });

  it('ignores a request with no usable email and lets the pipe reject it', async () => {
    // Guards run before the ValidationPipe, so the guard must not assume
    // the body is well formed - and must not 429 or crash on junk.
    for (const body of [undefined, {}, { email: 42 }, { email: null }, []]) {
      const { context } = createContext(body);

      await expect(guard.canActivate(context)).resolves.toBe(true);
    }
    expect(store.isLocked).not.toHaveBeenCalled();
  });
});
