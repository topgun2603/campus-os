import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Tests run against dist/, not src/. `turbo run test` builds first, so this
 * exercises the JavaScript that actually ships rather than a parallel
 * TypeScript compilation with different settings.
 */
const { createApp } = await import('../dist/app.factory.js');
const { buildOpenApiDocument } = await import('../dist/openapi.js');

/** Boots the real application on an ephemeral port and tears it down after. */
async function withApp(fn) {
  const app = await createApp();
  await app.listen(0, '127.0.0.1');
  try {
    return await fn(await app.getUrl());
  } finally {
    await app.close();
  }
}

test('liveness answers, and does so outside the version prefix', async () => {
  await withApp(async (base) => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(typeof body.version, 'string');
    assert.equal(typeof body.uptimeSeconds, 'number');

    // Version-neutral means the probe URL survives the move to v2. If this
    // starts 404ing, every load balancer health check breaks on deploy.
    const versioned = await fetch(`${base}/v1/healthz`);
    assert.equal(versioned.status, 404);
  });
});

test('unknown routes 404 rather than falling through to something', async () => {
  await withApp(async (base) => {
    const res = await fetch(`${base}/v1/no-such-thing`);
    assert.equal(res.status, 404);
  });
});

test('the emitted contract keeps the names the clients are generated from', async () => {
  const app = await createApp();
  const doc = buildOpenApiDocument(app);
  await app.close();

  // Operation ids become method names in the TypeScript and Dart clients.
  assert.equal(doc.paths['/healthz'].get.operationId, 'getHealth');

  // The security scheme name is referenced by generated client auth code.
  // Renaming it is a breaking change to every consumer, so it is asserted here.
  assert.ok(doc.components.securitySchemes['tenant-jwt']);
  assert.equal(doc.components.securitySchemes['tenant-jwt'].scheme, 'bearer');

  // A response schema the generator can name. An inline anonymous schema
  // produces an unusable generated type in Dart.
  assert.ok(doc.components.schemas.HealthResponse);
});

test('the emitted document is stable across two builds of the same code', async () => {
  const once = await createApp().then(async (a) => {
    const d = JSON.stringify(buildOpenApiDocument(a));
    await a.close();
    return d;
  });
  const twice = await createApp().then(async (a) => {
    const d = JSON.stringify(buildOpenApiDocument(a));
    await a.close();
    return d;
  });

  // CI fails the build when contracts/openapi.json differs from a fresh
  // generation. That check is only meaningful if generation is deterministic.
  assert.equal(once, twice);
});
