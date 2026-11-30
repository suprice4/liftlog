import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.useGlobalPipes(
    new ValidationPipe({
      // Strip properties with no decorator on the DTO.
      whitelist: true,
      // ...and reject the request outright if it sent any. Keeps clients
      // honest and stops mass-assignment (e.g. a smuggled userId).
      forbidNonWhitelisted: true,
      // Turn the plain JSON body into a real DTO instance, so "3" becomes 3
      // for a @IsInt() number field.
      transform: true,
    }),
  );

  // The Expo app runs from a different origin, so allow cross-origin calls.
  // Lock this down to known origins before this is public.
  app.enableCors();

  // Makes Nest listen for SIGTERM/SIGINT and run onModuleDestroy, so
  // PrismaService closes its pool cleanly on a Render redeploy.
  app.enableShutdownHooks();

  const swaggerConfig = new DocumentBuilder()
    .setTitle('LiftLog API')
    .setDescription(
      'Gym tracker API: splits, workout sessions, set logs and "last time" lookups.',
    )
    .setVersion('0.1.0')
    // Declares the Authorization: Bearer <token> scheme, so Swagger UI gets
    // an Authorize button. Endpoints opt in with @ApiBearerAuth() in Task 2.
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'bearer',
    )
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: { persistAuthorization: true },
  });

  // Read through ConfigService, not process.env: the value has been through
  // env.validation.ts, so it is a validated number with a default.
  const config = app.get(ConfigService);
  const port = config.get<number>('PORT', 3000);

  await app.listen(port);
}

void bootstrap();
