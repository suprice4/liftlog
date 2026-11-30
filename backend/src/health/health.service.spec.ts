import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { HealthService } from './health.service';

/**
 * Prisma is mocked, so these tests never touch Supabase: they run offline
 * and in CI. We only need the one method HealthService calls.
 */
type PrismaMock = { $queryRaw: jest.Mock };

describe('HealthService', () => {
  let service: HealthService;
  let prisma: PrismaMock;

  beforeEach(async () => {
    prisma = { $queryRaw: jest.fn() };

    // The service logs the failure on purpose; keep the test output readable.
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [HealthService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get(HealthService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reports ok when the database answers', async () => {
    prisma.$queryRaw.mockResolvedValue([{ '1': 1 }]);

    await expect(service.check()).resolves.toEqual({
      status: 'ok',
      db: 'up',
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('throws 503 when the database is unreachable', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('connection refused'));

    await expect(service.check()).rejects.toThrow(ServiceUnavailableException);
  });

  it('includes db: down in the 503 body', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('connection refused'));

    await expect(service.check()).rejects.toMatchObject({
      response: { status: 'error', db: 'down' },
    });
  });
});
