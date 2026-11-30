import { ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { userSafeSelect } from './user-select';
import { UsersService } from './users.service';

type PrismaMock = {
  user: {
    findUnique: jest.Mock;
    create: jest.Mock;
    delete: jest.Mock;
  };
};

describe('UsersService', () => {
  let service: UsersService;
  let prisma: PrismaMock;

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [UsersService, { provide: PrismaService, useValue: prisma }],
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
});
