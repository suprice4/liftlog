import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { validate } from './config/env.validation';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    // isGlobal: ConfigService is injectable anywhere without re-importing.
    // validate: the app refuses to boot on a bad or missing env var.
    ConfigModule.forRoot({ isGlobal: true, validate }),
    // Default bucket for the endpoints that opt in with @UseGuards(
    // ThrottlerGuard). The guard is NOT registered globally, so only the
    // auth routes are limited. Storage is in-memory, which means the limit
    // is per instance: fine on one Render dyno, worth moving to Redis if we
    // ever scale out.
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 5 }] }),
    PrismaModule,
    AuthModule,
    HealthModule,
  ],
})
export class AppModule {}
