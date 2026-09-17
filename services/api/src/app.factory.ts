import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import type { INestApplication, LoggerService } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ErrorReportingFilter } from './observability/error.filter';
import { createLogger } from './observability/logger';
import { requestIdMiddleware } from './observability/request-id.middleware';

/**
 * Builds the application without listening.
 *
 * Separate from main.ts so that the OpenAPI emitter and the tests can construct
 * the real application - the same pipes, the same versioning, the same routes -
 * rather than a lookalike that could drift from what ships.
 */
export async function createApp(logger: LoggerService = createLogger()): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger });

  /*
   * The request id goes on before anything else, including helmet.
   *
   * If a later middleware throws - and helmet's CSP builder can, on a bad
   * configuration - the response still carries an id, and the log line saying
   * what happened is still findable. An error that happened before
   * correlation started is the one nobody can chase.
   */
  app.use(requestIdMiddleware(logger));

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

  // Registered last, and with the adapter, because BaseExceptionFilter needs
  // it to write the response it would have written anyway.
  app.useGlobalFilters(new ErrorReportingFilter(app.getHttpAdapter()));

  app.enableShutdownHooks();

  return app;
}

export function apiLogger(context: string): Logger {
  return new Logger(context);
}
