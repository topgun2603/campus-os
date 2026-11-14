import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import type { DynamicModule, INestApplication, LoggerService, Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ErrorReportingFilter } from './observability/error.filter';
import { createLogger } from './observability/logger';
import { requestIdMiddleware } from './observability/request-id.middleware';
import { hopsAreValid, TRUST_PROXY_HOPS } from './observability/trust-proxy';
import { recordRequest } from './common/request-vitals';
import { importBodyParser } from './common/import-body';

/**
 * Builds the application without listening.
 *
 * Separate from main.ts so that the OpenAPI emitter and the tests can construct
 * the real application - the same pipes, the same versioning, the same routes -
 * rather than a lookalike that could drift from what ships.
 *
 * `root` picks the service: the school api's AppModule by default, or
 * learn-api's LearnAppModule (S4-API-30). Everything below - the proxy trust,
 * helmet, versioning, validation, error reporting - is the same for both, so
 * an LMS route behaves identically whichever service answers it.
 */
export async function createApp(
  logger: LoggerService = createLogger(),
  root: Type<unknown> | DynamicModule = AppModule,
): Promise<INestApplication> {
  /*
   * Typed as the Express application it actually is.
   *
   * `INestApplication` has no `set`, because Nest does not assume an
   * Express adapter. This one is Express - helmet is mounted below and
   * `req.ip` is Express's - so the type says so rather than the code
   * reaching through `getHttpAdapter().getInstance()` and losing every
   * check on the way.
   */
  /*
   * `rawBody` keeps the bytes as they arrived, alongside the parsed body.
   *
   * The Razorpay webhook's signature is an HMAC over the body exactly as
   * sent. Verifying it against a re-serialised copy of the parsed JSON
   * compares different bytes - key order, whitespace and unicode
   * escaping all differ - so every genuine webhook would fail, and the
   * usual response to that is to stop checking the signature at all.
   *
   * It costs one retained Buffer per request and is the only way to
   * verify a webhook honestly.
   */
  const app = await NestFactory.create<NestExpressApplication>(root, {
    logger,
    rawBody: true,
  });

  /*
   * How far to believe X-Forwarded-For.
   *
   * Before anything reads `req.ip`, which is the audit trail's `ip`
   * column and the enquiry throttle's key. Without this, `req.ip` is the
   * socket peer - which behind the ALB is the load balancer, so every
   * audit row in every deployment recorded the same private address and
   * the five-per-hour enquiry limit applied to the whole platform at
   * once rather than to one family.
   *
   * A count rather than `true`. Express's `true` trusts the leftmost
   * entry in a header the client writes, so any caller could claim any
   * address - and the trail would then record whatever an attacker
   * typed, which is worse than recording a load balancer because it
   * looks right.
   */
  if (!hopsAreValid(process.env)) {
    new Logger('bootstrap').warn(
      `TRUST_PROXY_HOPS=${process.env['TRUST_PROXY_HOPS']} is not a hop count between 0 and 8. ` +
        'Trusting no proxy, so req.ip is the socket peer.',
    );
  }
  app.set('trust proxy', TRUST_PROXY_HOPS);

  /*
   * The request id goes on before anything else, including helmet.
   *
   * If a later middleware throws - and helmet's CSP builder can, on a bad
   * configuration - the response still carries an id, and the log line saying
   * what happened is still findable. An error that happened before
   * correlation started is the one nobody can chase.
   */
  app.use(requestIdMiddleware(logger));

  // The API's vital signs for system health (S4-PLT-24): every response, its
  // status and how long it took, kept in this process for fifteen minutes.
  app.use((_req: unknown, res: { statusCode: number; on: (event: 'finish', fn: () => void) => void }, next: () => void) => {
    const started = process.hrtime.bigint();
    res.on('finish', () => recordRequest(res.statusCode, Number(process.hrtime.bigint() - started) / 1e6));
    next();
  });

  app.use(helmet());

  // A roster is bigger than Express's 100 KB; only the imports may be (S4-API-93).
  app.use(importBodyParser());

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
