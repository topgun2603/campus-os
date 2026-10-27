import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { io as connectSocket } from 'socket.io-client';
import { migrate } from '@ai-school/migrate';

/**
 * The chat socket without a usable Redis (S3-OPS-05).
 *
 * chat-realtime-api.test.mjs proves two API tasks share events through the
 * Redis adapter. This proves the other half of the contract: with no
 * REDIS_URL, or one nothing answers on, an API task still boots and still
 * serves the socket (in-memory delivery on this task), instead of refusing
 * to start. A deployment whose Redis is down must degrade, not go dark.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_sock_fb_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const apps = [];

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
});

test.after(async () => {
  for (const app of apps) await app.close();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function boot(redisUrl) {
  if (redisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = redisUrl;
  const { createApp } = await import('../dist/app.factory.js');
  const app = await createApp();
  await app.listen(0, '127.0.0.1');
  apps.push(app);
  return app.getUrl();
}

/** The socket is up when it answers a tokenless handshake with a reason. */
async function refusesWithAReason(base) {
  const socket = connectSocket(base, {
    path: '/v1/chat/socket',
    transports: ['websocket'],
    reconnection: false,
    auth: {},
  });
  try {
    const error = await new Promise((resolve, reject) => {
      socket.once('connect_error', resolve);
      socket.once('connect', () => reject(new Error('connected without a token')));
    });
    assert.equal(error.message, 'unauthorized');
  } finally {
    socket.disconnect();
  }
}

test('no REDIS_URL: the task boots and the socket answers, in memory', async () => {
  await refusesWithAReason(await boot(undefined));
});

test('a REDIS_URL nothing answers on: the task still boots and the socket answers', async () => {
  // Port 1 refuses at once; the gateway logs the failure and carries on.
  await refusesWithAReason(await boot('redis://127.0.0.1:1/0'));
});
