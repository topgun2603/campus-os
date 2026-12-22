import type { Server } from 'node:http';
import { Logger } from '@nestjs/common';
import type { DynamicModule, Type } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { createApp } from './app.factory';
import { createLogger } from './observability/logger';
import { sentryEnabled } from './observability/sentry';
import { buildOpenApiDocument } from './openapi';
import type { ApiService } from './openapi';
import { applyServerTimeouts } from './server-timeouts';
import { readDevFixedOtp } from './auth/dev-fixed-otp';
import { PII_KEYS_ENV, piiKeyRing } from './common/pii-cipher';

/**
 * Checked here rather than in the classes that need it, so that a
 * misconfigured deployment fails immediately and visibly instead of on the
 * first request that happens to touch the database.
 */
const REQUIRED_ENV = ['DATABASE_URL'] as const;

/**
 * Only in production. Unset in development, the API generates an ephemeral
 * signing key, which is convenient there and catastrophic across replicas -
 * each one would issue tokens the others reject, and every deploy would sign
 * out every user.
 */
const REQUIRED_IN_PRODUCTION = ['AUTH_JWT_PRIVATE_KEY', 'AUTH_JWT_PUBLIC_KEY'] as const;

/** What differs between the school api and learn-api when they start. */
export interface ServiceStart {
  service: ApiService;
  /** The name in the startup line, e.g. "Realtime Schools API". */
  title: string;
  root: Type<unknown> | DynamicModule;
  port: number;
}

/**
 * Starts one of the two API services (S4-API-30).
 *
 * Both run the same checks in the same order - the fixed-OTP refusal, the
 * required environment, the docs page in development, the keep-alive - so
 * this is one function with the differences passed in, not two copies that
 * drift.
 */
export async function serve({ service, title, root, port }: ServiceStart): Promise<void> {
  /*
   * One logger, installed before the first line is written.
   *
   * The environment check below logs and exits, and that line is as worth
   * shipping as any other - a container that refuses to start is precisely
   * what someone will be reading CloudWatch to understand. Nest's static
   * Logger routes through whatever was last given to overrideLogger, so this
   * covers the lines written before the application exists; the same instance
   * is handed to createApp so there is only ever one.
   */
  const logger = createLogger();
  Logger.overrideLogger(logger);

  // First, so a production deployment with a predictable login code never
  // gets as far as reporting anything else.
  try {
    const fixedOtp = readDevFixedOtp();
    if (fixedOtp) {
      // Phones are listed, the code never is.
      new Logger('bootstrap').warn(
        `DEV FIXED OTP IS ACTIVE for ${fixedOtp.phones.size} number(s): ${[...fixedOtp.phones].join(', ')}. ` +
          'Their sign-in code is predictable. Local testing only - never enable this on a shared or real deployment.',
      );
    }
  } catch (err) {
    new Logger('bootstrap').error((err as Error).message);
    process.exit(1);
  }

  const required: readonly string[] =
    process.env['NODE_ENV'] === 'production'
      ? [...REQUIRED_ENV, ...REQUIRED_IN_PRODUCTION]
      : REQUIRED_ENV;
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) {
    new Logger('bootstrap').error(
      `Refusing to start: ${missing.join(', ')} not set. Copy .env.example to .env.`,
    );
    process.exit(1);
  }

  /*
   * The key that seals a pupil's Aadhaar (S4-API-100). The school API refuses
   * to start in production without a usable one - a pupil's record would
   * otherwise fail on first read - and anywhere refuses a key that is set but
   * malformed, rather than failing at the first child admitted. learn-api
   * holds no student record and does not need it.
   */
  if (service === 'api' && (process.env['NODE_ENV'] === 'production' || process.env[PII_KEYS_ENV]?.trim())) {
    try {
      piiKeyRing();
    } catch (err) {
      new Logger('bootstrap').error(`Refusing to start: ${(err as Error).message}`);
      process.exit(1);
    }
  }

  const app = await createApp(logger, root);

  // The interactive docs page is a development affordance. In production the
  // contract is the committed contracts/openapi.json, and exposing a live
  // schema browser only widens the surface for no operational benefit.
  if (process.env['NODE_ENV'] !== 'production') {
    SwaggerModule.setup('docs', app, buildOpenApiDocument(app, service));
  }

  // The keep-alive outlasts the load balancer's, or the balancer reuses a
  // connection the API has just closed and the caller sees a 502. See
  // server-timeouts.ts.
  applyServerTimeouts(app.getHttpServer() as Server);

  await app.listen(port, '0.0.0.0');

  /*
   * Say what observability is actually doing.
   *
   * Both halves of it are conditional on an environment variable, so "is
   * tracing on?" has a real answer that differs between deployments. Printing
   * it at startup is the difference between knowing and assuming - and
   * assuming is how a team discovers, during an incident, that the collector
   * endpoint was never set.
   */
  const traces = process.env['OTEL_EXPORTER_OTLP_ENDPOINT'];
  new Logger('bootstrap').log(
    `${title} listening on :${port} ` +
      `(traces: ${traces ? `exporting to ${traces}` : 'local only, no exporter'}; ` +
      `errors: ${sentryEnabled() ? 'Sentry' : 'logs only, no SENTRY_DSN'})`,
  );
}
