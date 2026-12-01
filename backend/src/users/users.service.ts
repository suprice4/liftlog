import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PasswordHasher } from '../auth/hashing/password-hasher';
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasher,
  ) {}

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

  /**
   * Erase an account and everything under it, after re-verifying the
   * password. Apple requires any app that offers sign-up to offer in-app
   * account deletion, so this is a store-review requirement, not a nicety.
   *
   * Wrong password (and a token whose account is already gone) is a 401. No
   * distinction is drawn between the two: both mean "this request is not
   * allowed to delete anything", and the caller cannot act on the difference.
   */
  async deleteAccount(userId: string, password: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      // The one other place a hash is read. Scoped to this method, and the
      // value never leaves it.
      select: { id: true, passwordHash: true },
    });

    // A valid token for an account that no longer exists - deleted in another
    // tab, or on another device. Same answer as a wrong password.
    if (!user) {
      throw new UnauthorizedException('Invalid or expired token');
    }

    const matches = await this.hasher.verify(user.passwordHash, password);
    if (!matches) {
      throw new UnauthorizedException('Password is incorrect');
    }

    /*
     * Order matters, and it is the reason this is a transaction rather than
     * one delete.
     *
     * Deleting a User cascades to Split, Exercise and WorkoutSession, and a
     * WorkoutSession cascades to its SetLogs. But `SetLog.exercise` is
     * onDelete: Restrict - history must never lose the name of the lift it
     * was logged against. So if Postgres happens to cascade the user's custom
     * Exercises before the SetLogs that reference them, the Restrict fires
     * and the whole delete is refused with a P2003. The order in which
     * Postgres applies sibling cascades is not something we get to specify.
     *
     * Removing the sessions first takes every one of this user's SetLogs with
     * them, so by the time the User row goes, nothing references the
     * exercises any more. (This is the same ordering the e2e suites already
     * use to tear their test users down - see sessions.e2e-spec.ts.)
     *
     * Another user's SetLog can never reference this user's custom exercise:
     * an exercise is only attachable if it is visible to the caller, which
     * means their own or a default-library one. So clearing this user's
     * sessions clears every SetLog that could block the cascade.
     *
     * Prisma's array form of $transaction runs the operations in the given
     * order inside one database transaction: either both happen or neither
     * does, so a failure halfway cannot leave an account with no history.
     */
    await this.prisma.$transaction([
      this.prisma.workoutSession.deleteMany({ where: { userId } }),
      this.prisma.user.delete({ where: { id: userId } }),
    ]);
  }
}
