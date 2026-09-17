import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * What this file is actually checking.
 *
 * The item is "observability baseline", and the temptation with observability
 * work is to assert that the library was configured - that an SDK object
 * exists, that init() was called. None of that says whether anybody can find
 * out what happened during a request.
 *
 * So these tests take the three claims the feature makes and check each one
 * end to end: every response carries an id, that id reaches the audit trail,
 * and nothing that identifies a child leaves the process. The third is the
 * one with teeth, because the failure mode is silent - Sentry accepting a
 * student's name is indistinguishable from Sentry working.
 */
const { createApp } = await import('../dist/app.factory.js');
const { JsonLogger, createLogger } = await import('../dist/observability/logger.js');
const { runWithRequestTrace, currentRequestId } = await import(
  '../dist/observability/request-context.js'
);
const { scrub } = await import('../dist/observability/sentry.js');
const { runInTenantContext, currentContext } = await import('../dist/database/tenant-context.js');
const { TenantContextMiddleware } = await import('../dist/auth/tenant-context.middleware.js');

async function withApp(fn) {
  const app = await createApp();
  await app.listen(0, '127.0.0.1');
  try {
    return await fn(await app.getUrl());
  } finally {
    await app.close();
  }
}

/** Collects the JSON lines a logger writes, without letting them reach the reporter. */
function capture(fn) {
  const lines = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk) => {
    lines.push(String(chunk));
    return true;
  };
  try {
    fn();
  } finally {
    process.stdout.write = original;
  }
  return lines.join('').trim().split('\n').filter(Boolean).map(JSON.parse);
}

// ------------------------------------------------------------ the id exists

test('every response carries a request id, including ones nobody authenticated', async () => {
  await withApp(async (base) => {
    for (const path of ['/healthz', '/v1/no-such-thing']) {
      const res = await fetch(`${base}${path}`);
      const id = res.headers.get('x-request-id');

      // A 404 with no id is the request somebody will ask about and nobody can
      // find. Before this item the id came from the auth middleware, which
      // returns early without a token - so neither of these had one.
      assert.ok(id, `${path} answered ${res.status} with no x-request-id`);
      assert.match(id, /^[A-Za-z0-9._:-]{8,128}$/);
    }
  });
});

test('a caller who brings their own id gets it back', async () => {
  await withApp(async (base) => {
    const mine = 'console-7f3a9c1e';
    const res = await fetch(`${base}/healthz`, { headers: { 'x-request-id': mine } });
    assert.equal(res.headers.get('x-request-id'), mine);
  });
});

test('an id we would not want in a log line is replaced rather than echoed', async () => {
  await withApp(async (base) => {
    // Two shapes that matter. The first has characters that do not belong in
    // an identifier; the second is long enough to be a payload. Neither is
    // rejected - the request succeeds - but neither is trusted either.
    const rejected = ['pwned" level="fatal', 'x'.repeat(200)];

    for (const attempt of rejected) {
      const res = await fetch(`${base}/healthz`, { headers: { 'x-request-id': attempt } });
      assert.equal(res.status, 200, 'a malformed correlation header must not fail the request');
      assert.notEqual(res.headers.get('x-request-id'), attempt);
      assert.match(res.headers.get('x-request-id'), /^[A-Za-z0-9._:-]{8,128}$/);
    }
  });
});

test('outside a request there is no id, and that is not an error', () => {
  assert.equal(currentRequestId(), undefined);
});

// -------------------------------------------------- the id reaches the audit

test('the audit trail records the request id the response advertised', async () => {
  /*
   * The point of the whole item, at the one seam where it could break.
   *
   * audit_event.request_id is documented as correlating with logs and traces.
   * It used to be read from an inbound header inside the auth middleware,
   * which meant it was populated only if a caller volunteered one - so never.
   * This asserts the middleware now takes it from the request-id middleware
   * instead, which always has one.
   */
  const auth = { verifyAccessToken: async () => ({ tid: 't-1', sub: 'u-1', name: 'Priya Sharma' }) };
  const middleware = new TenantContextMiddleware(auth);

  const request = {
    headers: { authorization: 'Bearer anything' },
    ip: '203.0.113.9',
    header: () => undefined,
  };

  const seen = await new Promise((resolve) => {
    runWithRequestTrace(
      { requestId: 'req-abc123', method: 'POST', path: '/v1/attendance', startedAt: Date.now() },
      () => {
        middleware.use(request, {}, () => resolve(currentContext()));
      },
    );
  });

  assert.equal(seen.requestId, 'req-abc123');
  assert.equal(seen.tenantId, 't-1');
});

// ------------------------------------------------------------------ the logs

test('a log line is one JSON object carrying the correlation set', () => {
  const logger = new JsonLogger(['log', 'warn', 'error']);

  const [line] = capture(() => {
    runWithRequestTrace(
      { requestId: 'req-1', traceId: 'trace-1', method: 'GET', path: '/v1/students', startedAt: 0 },
      () => {
        runInTenantContext({ tenantId: 't-1', userId: 'u-1' }, () => {
          logger.log('register saved', 'AttendanceService');
        });
      },
    );
  });

  assert.equal(line.level, 'info');
  assert.equal(line.msg, 'register saved');
  assert.equal(line.context, 'AttendanceService');
  assert.equal(line.requestId, 'req-1');
  assert.equal(line.traceId, 'trace-1');
  assert.equal(line.tenantId, 't-1');
  assert.equal(line.userId, 'u-1');
});

test('a log line never carries the actor by name', () => {
  const logger = new JsonLogger(['log']);

  const [line] = capture(() => {
    runInTenantContext({ tenantId: 't-1', userId: 'u-1', actorLabel: 'Priya Sharma' }, () => {
      logger.log('marked present');
    });
  });

  /*
   * actorLabel is right there in the context and is deliberately not read.
   * Names belong in audit_event - inside the database, under RLS, with a
   * retention policy. A log line is a plaintext copy in a third system with
   * none of those, and it is the copy nobody accounts for.
   */
  assert.ok(!JSON.stringify(line).includes('Priya'), `a name reached the log: ${JSON.stringify(line)}`);
  assert.equal(line.userId, 'u-1');
});

test('a level below the threshold writes nothing at all', () => {
  const logger = new JsonLogger(['warn', 'error']);
  assert.deepEqual(
    capture(() => logger.log('chatter')),
    [],
  );
});

test('an error keeps its stack and still finds its context', () => {
  const logger = new JsonLogger(['error']);
  const stack = 'Error: boom\n    at somewhere (file.js:1:1)';

  const [line] = capture(() => logger.error('boom', stack, 'ExportService'));

  assert.equal(line.level, 'error');
  assert.equal(line.stack, stack);
  // The stack and the context arrive as two unlabelled strings; telling them
  // apart by shape is the only option Nest leaves.
  assert.equal(line.context, 'ExportService');
});

test('development gets readable logs and production gets parseable ones', () => {
  const previous = { format: process.env.LOG_FORMAT, node: process.env.NODE_ENV };
  try {
    delete process.env.LOG_FORMAT;

    process.env.NODE_ENV = 'development';
    assert.ok(!(createLogger() instanceof JsonLogger));

    process.env.NODE_ENV = 'production';
    assert.ok(createLogger() instanceof JsonLogger);

    // And the override works in both directions, which is how a production
    // log format gets reproduced locally.
    process.env.NODE_ENV = 'development';
    process.env.LOG_FORMAT = 'json';
    assert.ok(createLogger() instanceof JsonLogger);
  } finally {
    if (previous.format === undefined) delete process.env.LOG_FORMAT;
    else process.env.LOG_FORMAT = previous.format;
    if (previous.node === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.node;
  }
});

// ------------------------------------------------------------------- Sentry

test('nothing that identifies a person survives the trip to Sentry', () => {
  // Deliberately an event of the shape Sentry's own defaults would build: the
  // body, the cookies, every header, the query string and a user object with
  // an email in it.
  const event = {
    request: {
      method: 'POST',
      url: 'https://api.example/v1/students?q=Priya%20Sharma',
      query_string: 'q=Priya%20Sharma',
      data: { fullName: 'Priya Sharma', guardianPhone: '+919876543210' },
      cookies: { session: 'abc' },
      headers: {
        'x-request-id': 'req-1',
        'user-agent': 'console/1.0',
        cookie: 'session=abc',
        authorization: 'Bearer a.real.token',
      },
    },
    user: { id: 'u-1', email: 'parent@example.com', ip_address: '203.0.113.9' },
    extra: { row: { fullName: 'Priya Sharma' } },
  };

  const out = scrub(event);
  const wire = JSON.stringify(out);

  assert.ok(!wire.includes('Priya'), 'a student name reached Sentry');
  assert.ok(!wire.includes('9876543210'), 'a phone number reached Sentry');
  assert.ok(!wire.includes('parent@example.com'), 'an email address reached Sentry');
  assert.ok(!wire.includes('a.real.token'), 'a bearer token reached Sentry');
  assert.ok(!wire.includes('203.0.113.9'), 'an IP address reached Sentry');
  assert.ok(!wire.includes('session=abc'), 'a session cookie reached Sentry');

  // And what is left is still enough to act on.
  assert.equal(out.request.method, 'POST');
  assert.equal(out.request.url, 'https://api.example/v1/students');
  assert.deepEqual(Object.keys(out.request.headers).sort(), ['user-agent', 'x-request-id']);
});

test('a scrubbed event still says which request and which tenant', () => {
  const out = runWithRequestTrace(
    { requestId: 'req-9', traceId: 'trace-9', method: 'GET', path: '/v1/fees', startedAt: 0 },
    () =>
      runInTenantContext({ tenantId: 't-2', userId: 'u-2', actorLabel: 'Priya Sharma' }, () =>
        scrub({ exception: { values: [{ type: 'Error', value: 'boom' }] } }),
      ),
  );

  assert.equal(out.tags.request_id, 'req-9');
  assert.equal(out.tags.trace_id, 'trace-9');
  assert.equal(out.tags.tenant_id, 't-2');
  assert.equal(out.tags.route, '/v1/fees');

  // The user is an id and only an id - enough to look up in a system that
  // records that you did.
  assert.deepEqual(out.user, { id: 'u-2' });
  assert.ok(!JSON.stringify(out).includes('Priya'));
});
