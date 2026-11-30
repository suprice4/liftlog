import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeEmail, SafeUser, userSafeSelect } from './user-select';

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  name?: string;
}

/**
 * Prisma throws a P2002 when a unique constraint is violated. We detect it
 * by shape instead of importing Prisma's error class, so this stays easy to
 * mock in unit tests and does not couple us to Prisma runtime internals.
 *
 * Task 4 added a central P2002 -> 409 mapping in AllExceptionsFilter, which
 * means this local handling is no longer *needed*. It stays on purpose:
 * the filter can only produce a generic "That value is already taken",
 * because it has no idea which constraint fired, and for the one case a
 * user actually hits we want the specific wording the register path already
 * uses. Everywhere else, constraint errors are left to bubble to the filter
 * - this is the documented exception, not the pattern to copy.
 */
function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Safe shape, for responses. */
  async findById(id: string): Promise<SafeUser | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: userSafeSelect,
    });
  }

  /**
   * Includes passwordHash, because login has to compare against it. This is
   * the only method that returns one, and nothing outside AuthService calls it.
   */
  async findByEmailWithHash(email: string) {
    return this.prisma.user.findUnique({
      where: { email: normalizeEmail(email) },
    });
  }

  async create(input: CreateUserInput): Promise<SafeUser> {
    try {
      return await this.prisma.user.create({
        data: {
          email: normalizeEmail(input.email),
          passwordHash: input.passwordHash,
          name: input.name,
        },
        select: userSafeSelect,
      });
    } catch (error: unknown) {
      // AuthService already checks for an existing email, but two requests
      // can pass that check at the same time. The unique index in Postgres
      // is what actually guarantees uniqueness, so translate its error.
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(
          'An account with that email already exists',
        );
      }
      throw error;
    }
  }

  async deleteById(id: string): Promise<void> {
    await this.prisma.user.delete({ where: { id } });
  }
}
