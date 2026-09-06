import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';

/**
 * Builds the application without listening.
 *
 * Separate from main.ts so that the OpenAPI emitter and the tests can construct
 * the real application - the same pipes, the same versioning, the same routes -
 * rather than a lookalike that could drift from what ships.
 */
export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  app.use(helmet());

  // URI versioning. The version is visible in the path, which matters when the
  // three mobile apps are updated by users on their own schedule and old
  // clients keep calling old endpoints for months.
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      // Reject unknown properties rather than dropping them. Silently ignoring
      // a field a client believed it sent is how a fee adjustment goes missing.
      forbidNonWhitelisted: true,
    }),
  );

  app.enableShutdownHooks();

  return app;
}

export function apiLogger(context: string): Logger {
  return new Logger(context);
}
