import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { AuthModule } from './auth/auth.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { TimeoutInterceptor } from './common/interceptors/timeout.interceptor';
import { buildLoggerOptions } from './common/logging/logger.config';
import { DEFAULT_THROTTLE } from './common/throttle.config';
import { validate } from './config/env.validation';
import { ExercisesModule } from './exercises/exercises.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { SessionsModule } from './sessions/sessions.module';
import { SplitsModule } from './splits/splits.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    // isGlobal: ConfigService is injectable anywhere without re-importing.
    // validate: the app refuses to boot on a bad or missing env var.
    ConfigModule.forRoot({ isGlobal: true, validate }),
    // nestjs-pino wraps pino-http as Nest middleware, which is what gives
    // every log line inside a request its requestId automatically.
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        buildLoggerOptions(
          config.get<string>('NODE_ENV') === 'production',
          config.get<string>('NODE_ENV') === 'test',
        ),
    }),
    // One bucket, 100/min per IP, applied everywhere by the global guard
    // below. Routes tighten it with @Throttle and opt out with
    // @SkipThrottle. Storage is in-memory, so the limit is per instance:
    // fine on one Render dyno, worth moving to Redis if we ever scale out.
    ThrottlerModule.forRoot({ throttlers: [DEFAULT_THROTTLE] }),
    PrismaModule,
    AuthModule,
    // Also reachable through AuthModule, but listed explicitly: UsersModule
    // owns a controller of its own now (DELETE /users/me), and a route should
    // not depend on another module happening to import it.
    UsersModule,
    ExercisesModule,
    SplitsModule,
    SessionsModule,
    HealthModule,
  ],
  providers: [
    // Registered here rather than in main.ts so that a TestingModule-built
    // app behaves identically: the e2e tests exercise the real pipe,
    // filter and interceptor instead of approximations of them.
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        // Strip properties with no decorator on the DTO.
        whitelist: true,
        // ...and reject the request outright if it sent any. Keeps clients
        // honest and stops mass-assignment (e.g. a smuggled userId).
        forbidNonWhitelisted: true,
        // Turn the plain JSON body into a real DTO instance, so "3" becomes
        // 3 for an @IsInt() number field.
        transform: true,
      }),
    },
    // Catches everything, including errors thrown by guards, so no response
    // can escape without the standard error shape and a request id.
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: TimeoutInterceptor },
    // Global per-IP rate limit. Registered as useExisting rather than
    // useClass on purpose: that keeps ThrottlerGuard itself a provider with
    // its own token, which is the only way an e2e test can swap it out
    // (overrideProvider matches on the token, and APP_GUARD is shared by
    // every global guard). security.e2e-spec.ts relies on that to test the
    // per-account lockout without the per-IP limit answering first.
    ThrottlerGuard,
    { provide: APP_GUARD, useExisting: ThrottlerGuard },
  ],
})
export class AppModule {}
