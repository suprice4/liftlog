import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
// TEMPORARY, remove with the controller itself.
import { ProxyDebugController } from './proxy-debug.controller';

/**
 * Nest's DI is per-module: a provider is only injectable in a module that
 * imports the module exporting it. AppModule importing PrismaModule does
 * not reach in here, so HealthModule imports it itself.
 * (Spring Boot has one application context, so any @Service is visible
 * everywhere; Nest scopes by module instead.)
 */
@Module({
  imports: [PrismaModule],
  controllers: [HealthController, ProxyDebugController],
  providers: [HealthService],
})
export class HealthModule {}
