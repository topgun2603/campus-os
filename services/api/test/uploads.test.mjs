import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { mockClient } from 'aws-sdk-client-mock';
import { migrate } from '@campus-os/migrate';

/**
 * Uploads that outlive the server they were sent to (S1-API-20).
 *
 * A Fargate task's disk is thrown away whenever the task is replaced, which is
 * every deploy. So the question these tests ask is not "can a file be stored"
 * but "is it still there when the process that stored it is gone".
 *
 * S3 here is a Map in this process (see fakeBucket), reached through the real
 * SDK with only `send` replaced. Nothing is dialled and no credentials are
 * looked for, so this runs with no AWS account, locally and in CI. The Map
 * outlives every client and every application built over it, which is the
 * property that matters: the bucket survives, the process does not.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_uploads_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const BUCKET = 'ai-school-test-uploads';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 4, 2]);

let owner;
let bucket;
let storageDir;
let storage;
let school;
let rival;
const saved = {};

// ------------------------------------------------------------ the fake bucket

/**
 * mockClient replaces S3Client.prototype.send, so every client - including
 * the one S3FileStore builds for itself inside the application - talks to the
 * Map below instead of AWS.
 */
function fakeBucket(name) {
  const objects = new Map();
  // `pulled` is every byte any GetObject body has handed to a reader.
  const state = { failPuts: false, failGets: false, pulled: 0 };
  const s3 = mockClient(S3Client);

  const refuse = (code, status) =>
    new S3ServiceException({
      name: code,
      $fault: 'client',
      $metadata: { httpStatusCode: status },
      message: code,
    });

  const sameBucket = (input) => {
    if (input.Bucket !== name) throw refuse('NoSuchBucket', 404);
  };

  s3.on(PutObjectCommand).callsFake(async (input) => {
    sameBucket(input);
    if (state.failPuts) throw refuse('ServiceUnavailable', 503);
    objects.set(input.Key, { body: Buffer.from(input.Body), contentType: input.ContentType });
    return { ETag: '"fake"' };
  });

  s3.on(GetObjectCommand).callsFake(async (input) => {
    sameBucket(input);
    if (state.failGets) throw refuse('AccessDenied', 403);
    const object = objects.get(input.Key);
    if (!object) {
      throw new NoSuchKey({
        message: 'The specified key does not exist.',
        $metadata: { httpStatusCode: 404 },
      });
    }
    const size = object.body.byteLength;
    const range = input.Range ? s3Range(input.Range, size) : null;
    if (range === 'invalid') throw refuse('InvalidRange', 416);

    const bytes = range ? object.body.subarray(range.start, range.end + 1) : object.body;
    return {
      ContentType: object.contentType,
      ContentLength: bytes.byteLength,
      ETag: '"fake-etag"',
      ...(range ? { ContentRange: `bytes ${range.start}-${range.end}/${size}` } : {}),
      // A stream, as the SDK's is on Node, that counts what its reader takes.
      Body: countedStream(bytes, state),
    };
  });

  s3.on(HeadObjectCommand).callsFake(async (input) => {
    sameBucket(input);
    const object = objects.get(input.Key);
    if (!object) throw refuse('NotFound', 404);
    return { ContentType: object.contentType, ContentLength: object.body.byteLength };
  });

  s3.on(DeleteObjectCommand).callsFake(async (input) => {
    sameBucket(input);
    objects.delete(input.Key);
    return {};
  });

  return {
    objects,
    state,
    /** The keys S3 was asked about by one command, in order. */
    asked: (command) => s3.commandCalls(command).map((call) => call.args[0].input.Key),
    /** The whole input of every call of one command, in order. */
    calls: (command) => s3.commandCalls(command).map((call) => call.args[0].input),
    restore: () => s3.restore(),
  };
}

/**
 * S3's reading of a Range header, as far as these tests need it: one range,
 * an end past the object clamped, a suffix longer than the object served
 * whole, a start past the end refused with InvalidRange, and anything it
 * does not understand - a backwards range included - ignored.
 */
function s3Range(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (suffix === 0 || size === 0) return 'invalid';
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(match[1]);
  if (match[2] && Number(match[2]) < start) return null;
  if (start >= size) return 'invalid';
  const end = match[2] ? Number(match[2]) : size - 1;
  return { start, end: Math.min(end, size - 1) };
}

/** A body that hands its bytes out a kilobyte at a time, and counts them. */
function countedStream(bytes, state) {
  let offset = 0;
  return new Readable({
    read() {
      if (offset >= bytes.byteLength) {
        this.push(null);
        return;
      }
      const chunk = bytes.subarray(offset, offset + 1024);
      offset += chunk.byteLength;
      state.pulled += chunk.byteLength;
      this.push(chunk);
    },
  });
}

/** All of a stream, for an assertion. */
const drain = async (stream) => Buffer.concat(await stream.toArray());

/** What a store's open came back with, read: bytes and all, or null. */
async function opened(promise) {
  const object = await promise;
  if (!object || object.unsatisfiable) return object;
  return { ...object, body: await drain(object.body) };
}

// A 10 KB "lesson": big enough that reading all of it to serve a hundred
// bytes would be obvious, and every byte different from its neighbour.
const LESSON = Buffer.from(Array.from({ length: 10 * 1024 }, (_, i) => (i * 7 + 3) % 251));

// --------------------------------------------------------------------- setup

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  // A disk of its own. In S3 mode nothing should land here at all, and the
  // test that proves survival deletes it outright, as a deploy would.
  storageDir = await mkdtemp(join(tmpdir(), 'ai-school-uploads-'));

  for (const name of ['DATABASE_URL', 'NODE_ENV', 'STORAGE_DIR', 'UPLOADS_BUCKET', 'AWS_REGION']) {
    saved[name] = process.env[name];
  }
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.STORAGE_DIR = storageDir;
  delete process.env.AWS_REGION;

  bucket = fakeBucket(BUCKET);
  storage = await import('../dist/storage/index.js');

  school = await buildSchool('uploads-school', 'uploads.example');
  rival = await buildSchool('uploads-rival', 'rival.example');
});

test.after(async () => {
  bucket?.restore();
  await owner?.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

/** One school: a principal with W on student_records, and two students. */
async function buildSchool(slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const u = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Principal', $2, 'active') RETURNING id",
    [tenantId, `principal@${domain}`],
  );
  const principal = u.rows[0].id;
  await auth.setPassword(tenantId, principal, PASSWORD);

  const r = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'Principal') RETURNING id",
    [tenantId],
  );
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'student_records', 'W')",
    [tenantId, r.rows[0].id],
  );
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    tenantId,
    principal,
    r.rows[0].id,
  ]);

  const student = async (name, admissionNo) => {
    const { rows } = await owner.query(
      'INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, branchId, admissionNo, name],
    );
    return rows[0].id;
  };

  return {
    slug,
    email: `principal@${domain}`,
    tenantId,
    students: { first: await student('First Child', 'ADM-1'), second: await student('Second Child', 'ADM-2') },
  };
}

/** An API process. Each call is a fresh one: new Nest app, new S3 client. */
async function startApi() {
  const { createApp } = await import('../dist/app.factory.js');
  const app = await createApp();
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();

  // Signed in per process: in development the signing key is generated at
  // boot, so the last process's tokens mean nothing to this one.
  const signIn = async (who) => {
    const response = await fetch(`${base}/v1/auth/password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenantSlug: who.slug, email: who.email, password: PASSWORD }),
    });
    const body = await response.text();
    assert.equal(response.status, 200, body);
    return JSON.parse(body).accessToken;
  };
  const tokens = new Map([
    [school, await signIn(school)],
    [rival, await signIn(rival)],
  ]);

  return {
    close: () => app.close(),
    async putPhoto(who, id, bytes, type) {
      const form = new FormData();
      form.append('photo', new Blob([bytes], { type }), 'face');
      const response = await fetch(`${base}/v1/students/${id}/photo`, {
        method: 'POST',
        headers: { authorization: `Bearer ${tokens.get(who)}` },
        body: form,
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    },
    async getPhoto(who, id) {
      const response = await fetch(`${base}/v1/students/${id}/photo`, {
        headers: { authorization: `Bearer ${tokens.get(who)}` },
      });
      return {
        status: response.status,
        type: response.headers.get('content-type'),
        bytes: Buffer.from(await response.arrayBuffer()),
      };
    },
  };
}

async function withBucket(fn) {
  process.env.UPLOADS_BUCKET = BUCKET;
  try {
    return await fn();
  } finally {
    delete process.env.UPLOADS_BUCKET;
  }
}

const photoRow = async (id) =>
  (
    await owner.query(
      'SELECT photo_key, photo_content_type, photo_updated_at FROM student WHERE id = $1',
      [id],
    )
  ).rows[0];

const photoAudits = async (id) =>
  (
    await owner.query(
      "SELECT count(*)::int AS n FROM audit_event WHERE entity_id = $1 AND action LIKE 'student.photo%'",
      [id],
    )
  ).rows[0].n;

// ------------------------------------------------------ choosing a driver

test('UPLOADS_BUCKET means the bucket, and no UPLOADS_BUCKET means the disk', () => {
  const { chooseFileStore, S3FileStore, LocalFileStore } = storage;
  assert.ok(chooseFileStore({ UPLOADS_BUCKET: BUCKET }) instanceof S3FileStore);
  assert.ok(chooseFileStore({}) instanceof LocalFileStore, 'a laptop needs no AWS');
  assert.ok(
    chooseFileStore({ UPLOADS_BUCKET: '  ' }) instanceof LocalFileStore,
    'a blank variable is not a bucket name',
  );
});

test('the bucket is in ap-south-1 unless AWS_REGION says otherwise', async () => {
  const { S3FileStore } = storage;
  // `client` is TypeScript-private, which is a compile-time fiction.
  assert.equal(await new S3FileStore(BUCKET).client.config.region(), 'ap-south-1');

  process.env.AWS_REGION = 'ap-south-2';
  try {
    assert.equal(await new S3FileStore(BUCKET).client.config.region(), 'ap-south-2');
  } finally {
    delete process.env.AWS_REGION;
  }
});

// ------------------------------------------------------ the S3 driver alone

test('a write survives the store that made it: put through one, read through a fresh one', async () => {
  const { S3FileStore, objectKey } = storage;
  const key = objectKey(school.tenantId, 'student-photo', school.students.first);

  // Its own S3Client, discarded after the write.
  await new S3FileStore(BUCKET, new S3Client({ region: 'ap-south-1' })).put(key, PNG, 'image/png');

  const fresh = new S3FileStore(BUCKET, new S3Client({ region: 'ap-south-1' }));
  const back = await opened(fresh.open(key));
  assert.ok(back, 'the object is in the bucket, not in the instance that wrote it');
  assert.deepEqual(back.body, PNG);
  assert.equal(back.contentType, 'image/png');
  assert.equal(back.size, PNG.byteLength);
  assert.equal(back.range, null, 'no range asked, the whole object');
  assert.ok(back.etag);
  assert.deepEqual(await readdir(storageDir), [], 'and nothing was written to the local disk');

  await fresh.remove(key);
  assert.equal(await fresh.open(key), null, 'remove removes it');
});

test('a range from the bucket is asked of S3 as a range, and only those bytes are pulled', async () => {
  const { S3FileStore, objectKey } = storage;
  const store = new S3FileStore(BUCKET);
  const key = objectKey(school.tenantId, 'content-media', randomUUID());
  await store.put(key, LESSON, 'video/mp4');

  const cases = [
    [{ start: 100, end: 199 }, 'bytes=100-199', 100, 199],
    [{ start: 10_000 }, 'bytes=10000-', 10_000, LESSON.byteLength - 1],
    [{ suffix: 50 }, 'bytes=-50', LESSON.byteLength - 50, LESSON.byteLength - 1],
    [{ start: 10_200, end: 99_999 }, 'bytes=10200-99999', 10_200, LESSON.byteLength - 1],
  ];
  for (const [request, header, start, end] of cases) {
    const calls = bucket.calls(GetObjectCommand).length;
    const pulled = bucket.state.pulled;

    const back = await opened(store.open(key, request));

    const [input] = bucket.calls(GetObjectCommand).slice(calls);
    assert.equal(input.Range, header, 'S3 is asked for the range, not the object');
    assert.deepEqual(back.range, { start, end });
    assert.equal(back.size, LESSON.byteLength, 'and still knows how long the whole thing is');
    assert.deepEqual(back.body, LESSON.subarray(start, end + 1), `the bytes of ${header}`);
    assert.equal(
      bucket.state.pulled - pulled,
      end - start + 1,
      `${header}: not one byte more was read from the bucket than is served`,
    );
  }
});

test('a range the bucket cannot satisfy is a 416 with the length, and no bytes are pulled', async () => {
  const { S3FileStore, objectKey } = storage;
  const store = new S3FileStore(BUCKET);
  const key = objectKey(school.tenantId, 'content-media', randomUUID());
  await store.put(key, LESSON, 'video/mp4');
  const pulled = bucket.state.pulled;

  // Past the end: S3 says InvalidRange, and the driver asks the length.
  assert.deepEqual(await store.open(key, { start: LESSON.byteLength }), {
    unsatisfiable: true,
    size: LESSON.byteLength,
    contentType: 'video/mp4',
  });

  // Backwards, and empty: S3 would serve these whole, so S3 is not asked.
  const gets = bucket.calls(GetObjectCommand).length;
  for (const request of [{ start: 500, end: 400 }, { suffix: 0 }]) {
    const back = await store.open(key, request);
    assert.equal(back.unsatisfiable, true);
    assert.equal(back.size, LESSON.byteLength);
  }
  assert.equal(bucket.calls(GetObjectCommand).length, gets, 'GetObject was never sent');
  assert.equal(bucket.state.pulled, pulled, 'not a byte read');

  // And a range of an object that is not there is still a quiet miss.
  const missing = objectKey(school.tenantId, 'content-media', randomUUID());
  assert.equal(await store.open(missing, { start: 0, end: 9 }), null);
  assert.equal(await store.open(missing, { start: 500, end: 400 }), null);
});

test('every key the bucket is given begins with the tenant', async () => {
  const { S3FileStore, objectKey } = storage;
  const store = new S3FileStore(BUCKET);
  const key = objectKey(school.tenantId, 'student-photo', school.students.first);
  assert.ok(key.startsWith(`${school.tenantId}/student-photo/${school.students.first}/`), key);

  const before = bucket.asked(PutObjectCommand).length;
  await assert.rejects(store.put('student-photo/no-tenant', PNG, 'image/png'), /tenant/);
  await assert.rejects(store.put('../../etc/passwd', PNG, 'image/png'), /tenant/);
  assert.equal(bucket.asked(PutObjectCommand).length, before, 'S3 was never asked to write them');
});

test('a key that names no tenant is a miss, and the bucket is never asked', async () => {
  const { S3FileStore } = storage;
  const store = new S3FileStore(BUCKET);
  const before = bucket.asked(GetObjectCommand).length;
  const heads = bucket.asked(HeadObjectCommand).length;
  assert.equal(await store.open('../../etc/passwd'), null);
  assert.equal(await store.open('not-a-tenant/student-photo/x/y'), null);
  // A range changes nothing about that, unsatisfiable or not.
  assert.equal(await store.open('not-a-tenant/student-photo/x/y', { start: 0, end: 9 }), null);
  assert.equal(await store.open('not-a-tenant/student-photo/x/y', { suffix: 0 }), null);
  assert.equal(bucket.asked(GetObjectCommand).length, before);
  assert.equal(bucket.asked(HeadObjectCommand).length, heads);
});

test('a missing object is a miss, but a bucket that will not answer is an error', async () => {
  const { S3FileStore, objectKey } = storage;
  const store = new S3FileStore(BUCKET);
  const key = objectKey(school.tenantId, 'student-photo', randomUUID());

  assert.equal(await store.open(key), null, 'NoSuchKey is "no photograph", as on disk');

  // NoSuchBucket is a 404 as well, and must not read as a missing face: a
  // misspelt bucket would otherwise blank every roster without a sound.
  await assert.rejects(
    new S3FileStore('a-misspelt-bucket').open(key),
    (error) => error.getStatus?.() === 503,
  );

  bucket.state.failGets = true;
  try {
    await assert.rejects(store.open(key), (error) => error.getStatus?.() === 503);
  } finally {
    bucket.state.failGets = false;
  }
});

test('a put the bucket refuses is an error, not a quiet success', async () => {
  const { S3FileStore, objectKey } = storage;
  const store = new S3FileStore(BUCKET);
  const key = objectKey(school.tenantId, 'student-photo', randomUUID());

  bucket.state.failPuts = true;
  try {
    await assert.rejects(store.put(key, PNG, 'image/png'), (error) => error.getStatus?.() === 503);
  } finally {
    bucket.state.failPuts = false;
  }
  assert.equal(bucket.objects.has(key), false);
});

// ------------------------------------------------------ the disk driver alone

test('the disk driver: round trip, no escaping its root, quiet misses', async () => {
  const { LocalFileStore, objectKey } = storage;
  const store = new LocalFileStore();
  const key = objectKey(school.tenantId, 'student-photo', randomUUID());

  await store.put(key, JPEG, 'image/jpeg');
  const back = await opened(store.open(key));
  assert.deepEqual(back.body, JPEG);
  assert.equal(back.contentType, 'image/jpeg');
  assert.equal(back.size, JPEG.byteLength);
  assert.equal(back.range, null);
  assert.ok(back.etag);
  assert.ok((await readdir(storageDir)).includes(school.tenantId), 'on disk, under the tenant');

  await assert.rejects(store.put('../../outside', JPEG, 'image/jpeg'), /leaves the store/);
  assert.equal(await store.open('../../outside'), null);
  assert.equal(await store.open('../../outside', { start: 0, end: 1 }), null);
  assert.equal(await store.open(objectKey(school.tenantId, 'student-photo', randomUUID())), null);
  assert.equal(
    await store.open(objectKey(school.tenantId, 'student-photo', randomUUID()), { start: 0 }),
    null,
    'a range of nothing is still nothing',
  );

  await store.remove(key);
  assert.equal(await store.open(key), null);
  await rm(join(storageDir, school.tenantId), { recursive: true, force: true });
});

test('a range from disk opens the file at that range, and reads no more than it serves', async () => {
  const { LocalFileStore, objectKey } = storage;
  const store = new LocalFileStore();
  const key = objectKey(school.tenantId, 'content-media', randomUUID());
  await store.put(key, LESSON, 'video/mp4');

  // Every byte the driver's file streams hand out, and what they were opened with.
  let read = 0;
  const opens = [];
  const real = fs.createReadStream;
  const spy = mock.method(fs, 'createReadStream', (path, options) => {
    opens.push(options);
    const stream = real(path, options);
    // Counted at push, where the file's bytes enter the stream - a 'data'
    // listener would start it flowing before the driver's reader is attached.
    const push = stream.push.bind(stream);
    stream.push = (chunk, encoding) => {
      if (chunk) read += chunk.length;
      return push(chunk, encoding);
    };
    return stream;
  });

  try {
    for (const [request, start, end] of [
      [{ start: 100, end: 199 }, 100, 199],
      [{ suffix: 50 }, LESSON.byteLength - 50, LESSON.byteLength - 1],
      [{ start: 10_200, end: 99_999 }, 10_200, LESSON.byteLength - 1],
    ]) {
      read = 0;
      const back = await opened(store.open(key, request));
      assert.deepEqual(back.range, { start, end });
      assert.equal(back.size, LESSON.byteLength);
      assert.deepEqual(back.body, LESSON.subarray(start, end + 1));
      assert.deepEqual(opens.at(-1), { start, end }, 'the file is opened at the range');
      assert.equal(read, end - start + 1, 'and not one byte more is read than is served');
    }

    // Past the end, and backwards: no file stream opened at all.
    const before = spy.mock.callCount();
    for (const request of [{ start: LESSON.byteLength }, { start: 500, end: 400 }, { suffix: 0 }]) {
      assert.deepEqual(await store.open(key, request), {
        unsatisfiable: true,
        size: LESSON.byteLength,
        contentType: 'video/mp4',
      });
    }
    assert.equal(spy.mock.callCount(), before, 'nothing was read to say no');

    // No range is the whole file.
    read = 0;
    assert.deepEqual((await opened(store.open(key))).body, LESSON);
    assert.equal(read, LESSON.byteLength);
  } finally {
    spy.mock.restore();
    await store.remove(key);
    await rm(join(storageDir, school.tenantId), { recursive: true, force: true });
  }
});

// ------------------------------------------------------- through the API

test('a photograph uploaded to one API process is served by the next one', async () => {
  await withBucket(async () => {
    const first = await startApi();
    const up = await first.putPhoto(school, school.students.first, PNG, 'image/png');
    assert.equal(up.status, 201, JSON.stringify(up.body));
    await first.close();

    const row = await photoRow(school.students.first);
    assert.ok(
      row.photo_key.startsWith(`${school.tenantId}/student-photo/${school.students.first}/`),
      `the key is partitioned by school: ${row.photo_key}`,
    );
    assert.ok(bucket.objects.has(row.photo_key), 'the object is in the bucket');
    assert.deepEqual(await readdir(storageDir), [], 'and not on the task disk');

    // The deploy: the old task's disk is gone, and a new process starts.
    await rm(storageDir, { recursive: true, force: true });

    const second = await startApi();
    try {
      const down = await second.getPhoto(school, school.students.first);
      assert.equal(down.status, 200);
      assert.equal(down.type, 'image/png');
      assert.deepEqual(down.bytes, PNG, 'the same bytes, through the API, from a process that never saw them');
    } finally {
      await second.close();
    }
  });
});

test('another school is never served the photograph, even with its key in hand', async () => {
  await withBucket(async () => {
    const api = await startApi();
    try {
      // Through the API by id: row level security hides the row, so the child
      // is outside every grant the rival holds and the guard's reach check
      // refuses it - the same 403 an id naming nobody gets (S1-API-24).
      const byId = await api.getPhoto(rival, school.students.first);
      assert.equal(byId.status, 403);
      assert.notDeepEqual(byId.bytes, PNG);

      /*
       * Worse: a row of the rival's that names the first school's object -
       * a bug, a bad restore, a hand-edited column. The object exists, and
       * the answer is still nothing, and the bucket is not even asked.
       */
      const { photo_key: theirs } = await photoRow(school.students.first);
      assert.ok(bucket.objects.has(theirs));
      await owner.query(
        "UPDATE student SET photo_key = $2, photo_content_type = 'image/png', photo_updated_at = now() WHERE id = $1",
        [rival.students.first, theirs],
      );

      const asked = bucket.asked(GetObjectCommand).length;
      const down = await api.getPhoto(rival, rival.students.first);
      assert.equal(down.status, 404, 'a key naming another tenant is a miss');
      assert.notDeepEqual(down.bytes, PNG);
      assert.equal(bucket.asked(GetObjectCommand).length, asked, 'S3 was never asked for it');
    } finally {
      await owner.query(
        'UPDATE student SET photo_key = NULL, photo_content_type = NULL, photo_updated_at = NULL WHERE id = $1',
        [rival.students.first],
      );
      await api.close();
    }
  });
});

test('a put the bucket refuses is a 503, and no row claims a photograph exists', async () => {
  await withBucket(async () => {
    const api = await startApi();
    bucket.state.failPuts = true;
    try {
      // A student with no photograph: still none, and no audit row saying one was added.
      const none = school.students.second;
      const objects = bucket.objects.size;
      const up = await api.putPhoto(school, none, PNG, 'image/png');
      assert.equal(up.status, 503, JSON.stringify(up.body));
      assert.deepEqual(await photoRow(none), {
        photo_key: null,
        photo_content_type: null,
        photo_updated_at: null,
      });
      assert.equal(await photoAudits(none), 0, 'nothing audited, because nothing happened');
      assert.equal(bucket.objects.size, objects);

      // A student with one: the old photograph stands, untouched, and is still served.
      const had = school.students.first;
      const before = await photoRow(had);
      const audits = await photoAudits(had);
      assert.equal((await api.putPhoto(school, had, JPEG, 'image/jpeg')).status, 503);
      assert.deepEqual(await photoRow(had), before);
      assert.equal(await photoAudits(had), audits);

      bucket.state.failPuts = false;
      const down = await api.getPhoto(school, had);
      assert.equal(down.status, 200);
      assert.deepEqual(down.bytes, PNG);
    } finally {
      bucket.state.failPuts = false;
      await api.close();
    }
  });
});
