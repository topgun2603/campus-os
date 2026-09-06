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
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('AI School API')
    .setDescription(
      'Multi-tenant school ERP. Every request is scoped to one tenant and one branch; ' +
        'the server derives that scope from the access token and never from a body field.',
    )
    .setVersion('1.0.0')
    // Named security scheme: the generated clients key their auth off this name,
    // so renaming it is a breaking change to every client.
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'tenant-jwt',
    )
    .addServer('http://localhost:3000', 'Local development')
    .build();

  return SwaggerModule.createDocument(app, config, {
    // Operation ids become method names in the generated clients. Letting Nest
    // derive them from controller and method names keeps those names stable as
    // long as the code is stable, which is the property the clients need.
    operationIdFactory: (_controllerKey: string, methodKey: string) => methodKey,
  });
}
