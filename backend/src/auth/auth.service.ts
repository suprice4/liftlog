import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { normalizeEmail, SafeUser } from '../users/user-select';
import { UsersService } from '../users/users.service';
import { AuthResponseDto } from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { PasswordHasher } from './hashing/password-hasher';
import { LoginAttemptStore } from './lockout/login-attempt-store';
import type { JwtPayload } from './types/jwt-payload';

/** Same text for every login failure, so it can only be written once. */
const INVALID_CREDENTIALS = 'Invalid email or password';

@Injectable()
export class AuthService {
  private dummyHash?: Promise<string>;

  constructor(
    private readonly users: UsersService,
    private readonly hasher: PasswordHasher,
    private readonly jwtService: JwtService,
    private readonly loginAttempts: LoginAttemptStore,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponseDto> {
    const existing = await this.users.findByEmailWithHash(dto.email);
    if (existing) {
      throw new ConflictException('An account with that email already exists');
    }

    // Hash before the plaintext goes anywhere near Prisma. The plaintext
    // only ever lives in this method's arguments.
    const passwordHash = await this.hasher.hash(dto.password);
    const user = await this.users.create({
      email: dto.email,
      passwordHash,
      name: dto.name,
    });

    return this.buildAuthResponse(user);
  }

  /**
   * LoginLockoutGuard has already rejected the request if this email is
   * locked, so by the time we get here the attempt is allowed. Our job is
   * to tell the store how it went.
   */
  async login(dto: LoginDto): Promise<AuthResponseDto> {
    // The same normalization the store key and the lookup use, so "A@b.com"
    // and "a@b.com " cannot be used to get five extra guesses each.
    const attemptKey = normalizeEmail(dto.email);
    const user = await this.users.findByEmailWithHash(dto.email);

    if (!user) {
      // Verify against a throwaway hash so an unknown email costs the same
      // time as a known one. Without this, response timing alone tells an
      // attacker which emails have accounts, which is the thing the shared
      // error message exists to hide.
      await this.hasher.verify(await this.getDummyHash(), dto.password);
      // Counted even though no account exists: if only real accounts were
      // locked, the 429 would reveal which emails are registered.
      await this.loginAttempts.recordFailure(attemptKey);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const passwordMatches = await this.hasher.verify(
      user.passwordHash,
      dto.password,
    );
    if (!passwordMatches) {
      await this.loginAttempts.recordFailure(attemptKey);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    // A correct password clears the counter, so an honest user who mistypes
    // four times and then gets it right is not one slip from a lockout.
    await this.loginAttempts.reset(attemptKey);

    return this.buildAuthResponse({
      id: user.id,
      email: user.email,
      name: user.name,
      createdAt: user.createdAt,
    });
  }

  /**
   * Re-reads the user instead of trusting the token's contents, so a token
   * for a deleted account stops working and an email change shows up at once.
   */
  async getCurrentUser(userId: string): Promise<SafeUser> {
    const user = await this.users.findById(userId);
    if (!user) {
      throw new UnauthorizedException('Invalid or expired token');
    }
    return user;
  }

  private async buildAuthResponse(user: SafeUser): Promise<AuthResponseDto> {
    const payload: JwtPayload = { sub: user.id, email: user.email };
    // The secret and expiresIn come from JwtModule's async config, so they
    // are read through ConfigService once at startup, not here.
    const accessToken = await this.jwtService.signAsync(payload);
    return { accessToken, user };
  }

  /** Computed on the first miss and cached, so startup pays nothing. */
  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.hasher.hash(randomUUID());
    return this.dummyHash;
  }
}
