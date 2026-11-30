import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Nest's own startup logs are buffered until the pino logger below is
    // installed, so boot messages come out in the same format as the rest.
    bufferLogs: true,
  });

  // Replaces Nest's default console logger with pino, so framework logs,
  // our logger.log() calls and the per-request line all share one format,
  // one redaction list and one request id.
  app.useLogger(app.get(Logger));

  // Read through ConfigService, not process.env: the values have been
  // through env.validation.ts, so they are validated and defaulted.
  const config = app.get(ConfigService);

  // The ValidationPipe, exception filter and timeout interceptor are
  // registered in AppModule (APP_PIPE / APP_FILTER / APP_INTERCEPTOR) so
  // they apply in tests too. Only Express-level setup happens here.
  configureApp(app, config);

  // Makes Nest listen for SIGTERM/SIGINT and run onModuleDestroy, so
  // PrismaService closes its pool cleanly on a Render redeploy.
  app.enableShutdownHooks();

  installProcessHandlers(app);

  await app.listen(config.get<number>('PORT', 3000));
}

/**
 * Node's default for an unhandled rejection is to print a warning (or, since
 * Node 15, to crash) with no structured log line, which means the one event
 * we would most want in the log drain is the one that is missing. Logging it
 * through the app's logger first keeps the request id and the redaction
 * rules, and then we let the process die: a Node process whose state we no
 * longer understand should be replaced by Render, not kept limping.
 */
function installProcessHandlers(app: NestExpressApplication): void {
  const logger = app.get(Logger);

  process.on('unhandledRejection', (reason: unknown) => {
    logger.error({ err: reason }, 'Unhandled promise rejection');
    process.exitCode = 1;
    void app.close().finally(() => process.exit(1));
  });

  process.on('uncaughtException', (error: Error) => {
    logger.error({ err: error }, 'Uncaught exception');
    process.exitCode = 1;
    void app.close().finally(() => process.exit(1));
  });
}

void bootstrap();
