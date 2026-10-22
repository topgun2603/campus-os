import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The API's keep-alive outlasts the load balancer's (S3-OPS-03).
 *
 * Node closes an idle keep-alive connection after 5 seconds; the production
 * ALB keeps one for 120 and reuses it. When the API closes first, the ALB can
 * send a request down a socket that has just been closed, and the caller sees
 * an intermittent 502 under load. These tests pin the order of the three
 * numbers, read the ALB's from the Terraform rather than trusting a copy of
 * it, and check that the server main.ts actually starts carries them.
 */
const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..', '..', '..');
const MAIN = join(here, '..', 'dist', 'main.js');

const { LOAD_BALANCER_IDLE_TIMEOUT_MS, KEEP_ALIVE_TIMEOUT_MS, HEADERS_TIMEOUT_MS, applyServerTimeouts } =
  await import('../dist/server-timeouts.js');

/** `idle_timeout` on `resource "aws_lb" "api"`, in seconds. */
function albIdleTimeoutSeconds() {
  const tf = readFileSync(join(ROOT, 'infra', 'production', 'load-balancer.tf'), 'utf8');
  const block = tf.match(/resource\s+"aws_lb"\s+"api"\s*\{([\s\S]*?)\n\}/);
  assert.ok(block, 'resource "aws_lb" "api" not found in infra/production/load-balancer.tf');
  const idle = block[1].match(/^\s*idle_timeout\s*=\s*(\d+)\s*$/m);
  // Unset, the ALB's own default applies, which is 60 seconds.
  return idle ? Number(idle[1]) : 60;
}

// ------------------------------------------------------------- the numbers

test('the load balancer idle timeout here is the one in the Terraform', () => {
  // If someone changes idle_timeout without changing this constant, the
  // ordering below is checked against a number that is no longer true.
  assert.equal(LOAD_BALANCER_IDLE_TIMEOUT_MS, albIdleTimeoutSeconds() * 1000);
});

test('keep-alive outlasts the load balancer, and the headers timeout outlasts that', () => {
  assert.ok(
    KEEP_ALIVE_TIMEOUT_MS > albIdleTimeoutSeconds() * 1000,
    `keepAliveTimeout ${KEEP_ALIVE_TIMEOUT_MS} must exceed the ALB's ${albIdleTimeoutSeconds()} s`,
  );
  assert.ok(HEADERS_TIMEOUT_MS > KEEP_ALIVE_TIMEOUT_MS);
});

test('the values are applied to a server, and stay inside the request timeout', () => {
  const server = createServer();
  applyServerTimeouts(server);
  assert.equal(server.keepAliveTimeout, KEEP_ALIVE_TIMEOUT_MS);
  assert.equal(server.headersTimeout, HEADERS_TIMEOUT_MS);
  // Node rejects headersTimeout > requestTimeout only at construction, so
  // setting the property afterwards is not checked for us.
  assert.ok(server.requestTimeout === 0 || server.headersTimeout <= server.requestTimeout);
});

// ---------------------------------------------------- the server that ships

/** A port nothing is listening on, as of now. */
async function freePort() {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Starts dist/main.js and resolves once it says it is listening. */
async function startMain(port) {
  const child = spawn(process.execPath, [MAIN], {
    env: {
      ...process.env,
      API_PORT: String(port),
      NODE_ENV: 'test',
      // Nothing here touches the database; it only has to be set.
      DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://unused@127.0.0.1:1/unused',
      OTEL_EXPORTER_OTLP_ENDPOINT: '',
      SENTRY_DSN: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`main.js did not start:\n${output}`)), 60_000);
    const read = (chunk) => {
      output += chunk;
      if (output.includes('listening on')) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`main.js exited with ${code}:\n${output}`));
    });
  });
  child.removeAllListeners('exit');
  return child;
}

/** Sends one request on an open socket and waits for the whole response. */
function request(socket) {
  return new Promise((resolve, reject) => {
    let response = '';
    const onData = (chunk) => {
      response += chunk;
      // /healthz is small and sent with a content-length; the body follows
      // the blank line.
      const [head, body = ''] = response.split('\r\n\r\n');
      const length = Number(/content-length:\s*(\d+)/i.exec(head)?.[1] ?? NaN);
      if (Number.isFinite(length) && Buffer.byteLength(body) >= length) {
        socket.off('data', onData);
        socket.off('close', onClose);
        resolve(head.split('\r\n')[0]);
      }
    };
    const onClose = () => reject(new Error('the API closed the connection'));
    socket.on('data', onData);
    socket.once('close', onClose);
    socket.write('GET /healthz HTTP/1.1\r\nHost: api\r\nConnection: keep-alive\r\n\r\n');
  });
}

test('the API that main.ts starts keeps an idle connection past Node\'s 5 seconds', async () => {
  const port = await freePort();
  const child = await startMain(port);
  const socket = connect(port, '127.0.0.1');
  socket.setEncoding('utf8');
  try {
    await new Promise((resolve) => socket.once('connect', resolve));
    assert.match(await request(socket), /^HTTP\/1\.1 200/);

    // Longer than Node's default keep-alive. A server still on the default
    // has closed this socket by now; that is the connection the ALB reuses.
    let closedAt = null;
    socket.once('close', () => (closedAt = Date.now()));
    await new Promise((resolve) => setTimeout(resolve, 6_500));
    assert.equal(closedAt, null, 'the API closed an idle keep-alive connection after ~5 s');

    assert.match(await request(socket), /^HTTP\/1\.1 200/);
  } finally {
    socket.destroy();
    child.kill();
  }
});
