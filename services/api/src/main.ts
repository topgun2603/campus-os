import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { createApp } from './app.factory';
import { buildOpenApiDocument } from './openapi';

/*
 * API_PORT first, then PORT, then 3000.
 *
 * PORT is what a deployment platform sets and is not ours to rename. API_PORT
 * is what a developer sets when something else on their machine has already
 * taken 3000 - which happens, and the console's dev proxy reads the same name
 * so the two cannot drift apart.
 */
const PORT = Number(process.env['API_PORT'] ?? process.env['PORT'] ?? 3000);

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

async function bootstrap(): Promise<void> {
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

  const app = await createApp();

  // The interactive docs page is a development affordance. In production the
  // contract is the committed contracts/openapi.json, and exposing a live
  // schema browser only widens the surface for no operational benefit.
  if (process.env['NODE_ENV'] !== 'production') {
    SwaggerModule.setup('docs', app, buildOpenApiDocument(app));
  }

  await app.listen(PORT, '0.0.0.0');
  new Logger('bootstrap').log(`AI School API listening on :${PORT}`);
}

void bootstrap();
