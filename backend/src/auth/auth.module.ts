import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { LoginLockoutGuard } from './guards/login-lockout.guard';
import { Argon2Hasher } from './hashing/argon2-hasher';
import { PasswordHasher } from './hashing/password-hasher';
import { JWT_ALGORITHM, JWT_AUDIENCE, JWT_ISSUER } from './jwt.constants';
import { LoginAttemptStore } from './lockout/login-attempt-store';
import { MemoryLoginAttemptStore } from './lockout/memory-login-attempt-store';

@Module({
  imports: [
    UsersModule,
    // registerAsync so the secret arrives through ConfigService (already
    // validated at boot) instead of process.env being read at import time.
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          // jsonwebtoken types expiresIn as a template-literal union ("7d",
          // "15m", ...), which a value read at runtime cannot satisfy. The
          // assertion is safe because env.validation.ts has already checked
          // the variable, and an unparseable value throws on the first sign.
          expiresIn: config.get<string>(
            'JWT_EXPIRES_IN',
            '7d',
          ) as JwtSignOptions['expiresIn'],
          algorithm: JWT_ALGORITHM,
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
        },
        // Applied by JwtService.verifyAsync, which is what JwtAuthGuard
        // calls. A token with a different iss/aud, or signed with any other
        // algorithm, fails verification and becomes a 401.
        verifyOptions: {
          algorithms: [JWT_ALGORITHM],
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    // Bind the abstract class (which is the DI token) to the argon2
    // implementation. Swapping in a BcryptHasher means changing this line
    // and nothing else.
    { provide: PasswordHasher, useClass: Argon2Hasher },
    // Same seam as PasswordHasher: the abstract class is the token, so
    // swapping to a Redis-backed store later touches only this line.
    { provide: LoginAttemptStore, useClass: MemoryLoginAttemptStore },
    LoginLockoutGuard,
    // APP_GUARD makes JwtAuthGuard apply to every route in the app, so a new
    // endpoint is protected by default and has to opt out with @Public().
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
