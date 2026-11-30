import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { PasswordHasher } from './hashing/password-hasher';
import { LoginAttemptStore } from './lockout/login-attempt-store';

/**
 * Everything the service talks to is mocked: no database, no argon2, no
 * real signing. That keeps these tests fast and offline, and it lets us
 * assert on exactly what the service *passes* to its collaborators, which
 * is where the security-relevant behaviour lives.
 */
type UsersMock = {
  findByEmailWithHash: jest.Mock;
  findById: jest.Mock;
  create: jest.Mock;
};
type HasherMock = { hash: jest.Mock; verify: jest.Mock };
type JwtMock = { signAsync: jest.Mock };
type AttemptsMock = {
  isLocked: jest.Mock;
  recordFailure: jest.Mock;
  reset: jest.Mock;
};

const PLAINTEXT = 'correct horse battery staple';
const STORED_HASH = '$argon2id$v=19$m=65536,t=3,p=4$fake$hash';

const existingUserRow = {
  id: 'user-1',
  email: 'lifter@example.com',
  passwordHash: STORED_HASH,
  name: 'Prince',
  createdAt: new Date('2026-11-30T00:00:00.000Z'),
  updatedAt: new Date('2026-11-30T00:00:00.000Z'),
};

const safeUser = {
  id: 'user-1',
  email: 'lifter@example.com',
  name: 'Prince',
  createdAt: existingUserRow.createdAt,
};

describe('AuthService', () => {
  let service: AuthService;
  let users: UsersMock;
  let hasher: HasherMock;
  let jwt: JwtMock;
  let attempts: AttemptsMock;

  beforeEach(async () => {
    users = {
      findByEmailWithHash: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
    };
    hasher = { hash: jest.fn(), verify: jest.fn() };
    jwt = { signAsync: jest.fn().mockResolvedValue('signed.jwt.token') };
    attempts = {
      isLocked: jest.fn().mockResolvedValue(null),
      recordFailure: jest.fn().mockResolvedValue(undefined),
      reset: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: users },
        { provide: PasswordHasher, useValue: hasher },
        { provide: JwtService, useValue: jwt },
        { provide: LoginAttemptStore, useValue: attempts },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  describe('register', () => {
    it('hashes the password and never passes the plaintext to the database', async () => {
      users.findByEmailWithHash.mockResolvedValue(null);
      hasher.hash.mockResolvedValue(STORED_HASH);
      users.create.mockResolvedValue(safeUser);

      await service.register({
        email: 'lifter@example.com',
        password: PLAINTEXT,
      });

      expect(hasher.hash).toHaveBeenCalledWith(PLAINTEXT);

      const createArg = users.create.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(createArg.passwordHash).toBe(STORED_HASH);
      // The plaintext must not reach Prisma under any key.
      expect(Object.values(createArg)).not.toContain(PLAINTEXT);
      expect(JSON.stringify(createArg)).not.toContain(PLAINTEXT);
    });

    it('returns a token and the user, with no passwordHash in the response', async () => {
      users.findByEmailWithHash.mockResolvedValue(null);
      hasher.hash.mockResolvedValue(STORED_HASH);
      users.create.mockResolvedValue(safeUser);

      const result = await service.register({
        email: 'lifter@example.com',
        password: PLAINTEXT,
      });

      expect(result).toEqual({
        accessToken: 'signed.jwt.token',
        user: safeUser,
      });
      expect(JSON.stringify(result)).not.toContain('passwordHash');
    });

    it('rejects a duplicate email with a 409 and never hashes or writes', async () => {
      users.findByEmailWithHash.mockResolvedValue(existingUserRow);

      await expect(
        service.register({ email: 'lifter@example.com', password: PLAINTEXT }),
      ).rejects.toThrow(ConflictException);

      expect(hasher.hash).not.toHaveBeenCalled();
      expect(users.create).not.toHaveBeenCalled();
    });

    it('looks the email up as given and lets the users layer normalize it', async () => {
      users.findByEmailWithHash.mockResolvedValue(null);
      hasher.hash.mockResolvedValue(STORED_HASH);
      users.create.mockResolvedValue(safeUser);

      await service.register({
        email: 'lifter@example.com',
        password: PLAINTEXT,
        name: 'Prince',
      });

      // Both calls receive the same email, so a user can never be created
      // under one spelling and looked up under another.
      expect(users.findByEmailWithHash).toHaveBeenCalledWith(
        'lifter@example.com',
      );
      expect(users.create).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'lifter@example.com' }),
      );
    });
  });

  describe('login', () => {
    it('returns a token whose payload carries sub and email', async () => {
      users.findByEmailWithHash.mockResolvedValue(existingUserRow);
      hasher.verify.mockResolvedValue(true);

      const result = await service.login({
        email: 'lifter@example.com',
        password: PLAINTEXT,
      });

      expect(result.accessToken).toBe('signed.jwt.token');
      expect(jwt.signAsync).toHaveBeenCalledWith({
        sub: 'user-1',
        email: 'lifter@example.com',
      });
    });

    it('verifies the candidate password against the stored hash', async () => {
      users.findByEmailWithHash.mockResolvedValue(existingUserRow);
      hasher.verify.mockResolvedValue(true);

      await service.login({ email: 'lifter@example.com', password: PLAINTEXT });

      expect(hasher.verify).toHaveBeenCalledWith(STORED_HASH, PLAINTEXT);
    });

    it('never leaks the password hash in the response', async () => {
      users.findByEmailWithHash.mockResolvedValue(existingUserRow);
      hasher.verify.mockResolvedValue(true);

      const result = await service.login({
        email: 'lifter@example.com',
        password: PLAINTEXT,
      });

      expect(result.user).toEqual(safeUser);
      expect(JSON.stringify(result)).not.toContain(STORED_HASH);
    });

    it('rejects an unknown email with 401', async () => {
      users.findByEmailWithHash.mockResolvedValue(null);
      hasher.hash.mockResolvedValue(STORED_HASH);
      hasher.verify.mockResolvedValue(false);

      await expect(
        service.login({ email: 'nobody@example.com', password: PLAINTEXT }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects a wrong password with 401', async () => {
      users.findByEmailWithHash.mockResolvedValue(existingUserRow);
      hasher.verify.mockResolvedValue(false);

      await expect(
        service.login({ email: 'lifter@example.com', password: 'wrong pass' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('gives an unknown email and a wrong password the identical message', async () => {
      hasher.hash.mockResolvedValue(STORED_HASH);
      hasher.verify.mockResolvedValue(false);

      users.findByEmailWithHash.mockResolvedValue(null);
      const unknownEmail = await service
        .login({ email: 'nobody@example.com', password: PLAINTEXT })
        .catch((error: UnauthorizedException) => error.message);

      users.findByEmailWithHash.mockResolvedValue(existingUserRow);
      const wrongPassword = await service
        .login({ email: 'lifter@example.com', password: 'wrong pass' })
        .catch((error: UnauthorizedException) => error.message);

      expect(unknownEmail).toBe('Invalid email or password');
      expect(wrongPassword).toBe(unknownEmail);
    });

    it('still runs a verify on an unknown email, so timing does not reveal it', async () => {
      users.findByEmailWithHash.mockResolvedValue(null);
      hasher.hash.mockResolvedValue(STORED_HASH);
      hasher.verify.mockResolvedValue(false);

      await expect(
        service.login({ email: 'nobody@example.com', password: PLAINTEXT }),
      ).rejects.toThrow(UnauthorizedException);

      expect(hasher.verify).toHaveBeenCalledTimes(1);
    });
  });

  describe('getCurrentUser', () => {
    it('returns the freshly read user', async () => {
      users.findById.mockResolvedValue(safeUser);

      await expect(service.getCurrentUser('user-1')).resolves.toEqual(safeUser);
      expect(users.findById).toHaveBeenCalledWith('user-1');
    });

    it('rejects a valid token for a user that no longer exists', async () => {
      users.findById.mockResolvedValue(null);

      await expect(service.getCurrentUser('deleted-user')).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('login attempt accounting', () => {
    it('records a failure for an unknown email, so the lockout cannot be used to probe for accounts', async () => {
      users.findByEmailWithHash.mockResolvedValue(null);
      hasher.hash.mockResolvedValue(STORED_HASH);
      hasher.verify.mockResolvedValue(false);

      await expect(
        service.login({ email: 'nobody@example.com', password: PLAINTEXT }),
      ).rejects.toThrow(UnauthorizedException);

      expect(attempts.recordFailure).toHaveBeenCalledWith('nobody@example.com');
      expect(attempts.reset).not.toHaveBeenCalled();
    });

    it('records a failure for a wrong password on a real account', async () => {
      users.findByEmailWithHash.mockResolvedValue(existingUserRow);
      hasher.verify.mockResolvedValue(false);

      await expect(
        service.login({ email: 'lifter@example.com', password: 'wrong' }),
      ).rejects.toThrow(UnauthorizedException);

      expect(attempts.recordFailure).toHaveBeenCalledWith('lifter@example.com');
    });

    it('clears the counter after a successful login', async () => {
      users.findByEmailWithHash.mockResolvedValue(existingUserRow);
      hasher.verify.mockResolvedValue(true);

      await service.login({
        email: 'lifter@example.com',
        password: PLAINTEXT,
      });

      expect(attempts.reset).toHaveBeenCalledWith('lifter@example.com');
      expect(attempts.recordFailure).not.toHaveBeenCalled();
    });

    it('keys the counter on the normalized email, so casing and padding do not buy extra guesses', async () => {
      users.findByEmailWithHash.mockResolvedValue(null);
      hasher.hash.mockResolvedValue(STORED_HASH);
      hasher.verify.mockResolvedValue(false);

      await expect(
        service.login({
          email: '  LIFTER@Example.COM ',
          password: PLAINTEXT,
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(attempts.recordFailure).toHaveBeenCalledWith('lifter@example.com');
    });
  });
});
