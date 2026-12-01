import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '../auth/hashing/password-hasher';
import { PrismaService } from '../prisma/prisma.service';
import { userSafeSelect } from './user-select';
import { UsersService } from './users.service';

type PrismaMock = {
  user: {
    findUnique: jest.Mock;
    create: jest.Mock;
    delete: jest.Mock;
  };
  workoutSession: {
    deleteMany: jest.Mock;
  };
  $transaction: jest.Mock;
};

type HasherMock = {
  hash: jest.Mock;
  verify: jest.Mock;
};

describe('UsersService', () => {
  let service: UsersService;
  let prisma: PrismaMock;
  let hasher: HasherMock;

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
      },
      workoutSession: {
        deleteMany: jest.fn(),
      },
      // The array form returns the resolved results in order. Returning the
      // operations themselves is enough: what the tests care about is which
      // operations were handed over, and in what order.
      $transaction: jest.fn((operations: unknown[]) =>
        Promise.resolve(operations),
      ),
    };

    hasher = { hash: jest.fn(), verify: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prisma },
        { provide: PasswordHasher, useValue: hasher },
      ],
    }).compile();

    service = module.get(UsersService);
  });

  describe('email normalization', () => {
    it('lowercases and trims the email on create', async () => {
      prisma.user.create.mockResolvedValue({});

      await service.create({
        email: '  Lifter@Example.COM  ',
        passwordHash: 'hash',
      });

      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ email: 'lifter@example.com' }),
        }),
      );
    });

    it('lowercases and trims the email on lookup', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await service.findByEmailWithHash(' LIFTER@example.com ');

      expect(prisma.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'lifter@example.com' } }),
      );
    });
  });

  describe('passwordHash containment', () => {
    it('selects only the safe fields in findById', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await service.findById('user-1');

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: userSafeSelect,
      });
      expect(Object.keys(userSafeSelect)).not.toContain('passwordHash');
    });

    it('selects only the safe fields when creating', async () => {
      prisma.user.create.mockResolvedValue({});

      await service.create({ email: 'a@b.test', passwordHash: 'hash' });

      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({ select: userSafeSelect }),
      );
    });
  });

  describe('create', () => {
    it('turns a Prisma P2002 unique violation into a 409', async () => {
      // What Prisma throws when two registrations race past the existence
      // check and both reach the unique index.
      prisma.user.create.mockRejectedValue(
        Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
      );

      await expect(
        service.create({ email: 'a@b.test', passwordHash: 'hash' }),
      ).rejects.toThrow(ConflictException);
    });

    it('lets any other database error through untouched', async () => {
      prisma.user.create.mockRejectedValue(
        Object.assign(new Error('connection lost'), { code: 'P1001' }),
      );

      await expect(
        service.create({ email: 'a@b.test', passwordHash: 'hash' }),
      ).rejects.toThrow('connection lost');
    });
  });

  describe('deleteAccount', () => {
    const userId = 'user-1';

    it('verifies the password against the stored hash', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: userId,
        passwordHash: 'stored-hash',
      });
      hasher.verify.mockResolvedValue(true);

      await service.deleteAccount(userId, 'my password');

      expect(hasher.verify).toHaveBeenCalledWith('stored-hash', 'my password');
    });

    it('throws a 401 and deletes nothing when the password is wrong', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: userId,
        passwordHash: 'stored-hash',
      });
      hasher.verify.mockResolvedValue(false);

      await expect(
        service.deleteAccount(userId, 'wrong password'),
      ).rejects.toThrow(UnauthorizedException);

      // The important half of the assertion: a failed confirmation must not
      // reach the database at all.
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.user.delete).not.toHaveBeenCalled();
      expect(prisma.workoutSession.deleteMany).not.toHaveBeenCalled();
    });

    it('throws a 401 for a valid token whose account is already gone', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.deleteAccount(userId, 'whatever')).rejects.toThrow(
        UnauthorizedException,
      );

      // No hash to compare against, so the hasher is never reached either.
      expect(hasher.verify).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('deletes the sessions before the user, in one transaction', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: userId,
        passwordHash: 'stored-hash',
      });
      hasher.verify.mockResolvedValue(true);
      prisma.workoutSession.deleteMany.mockReturnValue('delete-sessions');
      prisma.user.delete.mockReturnValue('delete-user');

      await service.deleteAccount(userId, 'my password');

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      // Order is the point: SetLog.exercise is onDelete: Restrict, so the
      // user's sessions (and with them their SetLogs) have to go before the
      // User row cascades their custom exercises away.
      expect(prisma.$transaction).toHaveBeenCalledWith([
        'delete-sessions',
        'delete-user',
      ]);
      expect(prisma.workoutSession.deleteMany).toHaveBeenCalledWith({
        where: { userId },
      });
      expect(prisma.user.delete).toHaveBeenCalledWith({
        where: { id: userId },
      });
    });

    it('never selects the hash into a shape that could be returned', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: userId,
        passwordHash: 'stored-hash',
      });
      hasher.verify.mockResolvedValue(true);

      const result = await service.deleteAccount(userId, 'my password');

      // deleteAccount resolves to void: the hash it read cannot leak through
      // the return value.
      expect(result).toBeUndefined();
    });
  });
});
