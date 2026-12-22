import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { INestApplication } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';

/**
 * One description of the contract, used by both the served /docs page and the
 * emit script that writes contracts/openapi.json.
 *
 * These must not be two definitions. The committed contract is what the TypeScript
 * and Dart clients are generated from, so a docs page that described something
 * else would be a lie that no test could catch.
 */
export type ApiService = 'api' | 'learn-api';

/**
 * What each service calls itself in its document (S4-API-30).
 *
 * learn-api's document is its own file, contracts/learn-openapi.json. The
 * clients are still generated from contracts/openapi.json, which describes
 * every route the school api has ever served - the LMS routes included, since
 * the school api serves them until LMS_ON_LEARN_API is set.
 */
const SERVICES: Record<ApiService, { title: string; description: string; port: number }> = {
  api: {
    title: 'Realtime Schools API',
    description:
      'Multi-tenant school ERP. Every request is scoped to one tenant and one branch; ' +
      'the server derives that scope from the access token and never from a body field.',
    port: 3000,
  },
  'learn-api': {
    title: 'Realtime Schools learn-api',
    description:
      'The LMS: marketplace, open learning, creators, shorts and the network store (ADR-0025). ' +
      'The same database, identity and payments as the school ERP, served on its own. ' +
      'Every request is scoped to the tenant in the access token, never to a body field.',
    port: 3001,
  },
};

export function buildOpenApiDocument(app: INestApplication, service: ApiService = 'api'): OpenAPIObject {
  const described = SERVICES[service];
  const config = new DocumentBuilder()
    .setTitle(described.title)
    .setDescription(described.description)
    .setVersion('1.0.0')
    // Named security scheme: the generated clients key their auth off this name,
    // so renaming it is a breaking change to every client.
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'tenant-jwt',
    )
    .addServer(`http://localhost:${described.port}`, 'Local development')
    .build();

  return SwaggerModule.createDocument(app, config, {
    // Operation ids become method names in the generated clients. Letting Nest
    // derive them from controller and method names keeps those names stable as
    // long as the code is stable, which is the property the clients need.
    operationIdFactory: (_controllerKey: string, methodKey: string) => methodKey,
  });
}
