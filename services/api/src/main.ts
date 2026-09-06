import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { createApp } from './app.factory';
import { buildOpenApiDocument } from './openapi';

const PORT = Number(process.env['PORT'] ?? 3000);

async function bootstrap(): Promise<void> {
  const app = await createApp();

  // The interactive docs page is a development affordance. In production the
  // contract is the committed contracts/openapi.json, and exposing a live
  // schema browser only widens the surface for no operational benefit.
  if (process.env['NODE_ENV'] !== 'production') {
    SwaggerModule.setup('docs', app, buildOpenApiDocument(app));
  }

  await app.listen(PORT, '0.0.0.0');
  new Logger('bootstrap').log(`Vidyalay API listening on :${PORT}`);
}

void bootstrap();
