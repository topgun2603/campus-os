import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { createApp } from './app.factory';
import { buildOpenApiDocument } from './openapi';

const PORT = Number(process.env['PORT'] ?? 3000);

/**
 * Checked here rather than in the classes that need it, so that a
 * misconfigured deployment fails immediately and visibly instead of on the
 * first request that happens to touch the database.
 */
const REQUIRED_ENV = ['DATABASE_URL'] as const;

async function bootstrap(): Promise<void> {
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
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
