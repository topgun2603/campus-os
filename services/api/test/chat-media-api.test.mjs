import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { migrate } from '@ai-school/migrate';

/**
 * S3-API-26 over HTTP: photos, documents and voice notes in chat.
 *
 * db/test/chat-media.test.mjs holds the database to who may upload, what a
 * message may carry and who may read a file. This file holds the API to what
 * only it does: reading the bytes rather than the label, stripping a photo's
 * metadata before it is stored, streaming a file back only to a reader the
 * seat rule allows - never an ended seat's later files, never another
 * school's - and a withdrawal and a report covering the files as they cover
 * the words.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_media_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let school;
let rival;
let storageDir;
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  storageDir = await mkdtemp(join(tmpdir(), 'ai-school-chat-media-'));
  process.env.STORAGE_DIR = storageDir;
  delete process.env.UPLOADS_BUCKET;
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  school = await buildSchool(auth, 'media-school');
  rival = await buildSchool(auth, 'media-rival');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'pupil', 'classmate', 'parent', 'stranger']) {
    token[who] = await signIn(school.slug, `${who}@${school.slug}.example`);
  }
  token.rivalPrincipal = await signIn(rival.slug, `principal@${rival.slug}.example`);
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

// ------------------------------------------------------------------ plumbing

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, body) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (path, who) => call('GET', path, who);
const post = (path, who, body) => call('POST', path, who, body);
const patch = (path, who, body) => call('PATCH', path, who, body);

/** A multipart upload, as a phone sends one. */
async function upload(ch, who, bytes, { kind, type = 'application/octet-stream', name = 'file', durationMs } = {}) {
  const form = new FormData();
  form.append('kind', kind);
  if (durationMs !== undefined) form.append('durationMs', String(durationMs));
  form.append('file', new Blob([bytes], { type }), name);
  const response = await fetch(`${base}/v1/chat/channels/${ch}/attachments`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token[who]}` },
    body: form,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** The bytes of a file, as a reader fetches them. */
async function fetchFile(id, who, headers = {}) {
  const response = await fetch(`${base}/v1/chat/attachments/${id}`, {
    headers: { authorization: `Bearer ${token[who]}`, ...headers },
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  return { status: response.status, headers: response.headers, bytes };
}

const send = (ch, who, attachments, text = '') =>
  post(`/v1/chat/channels/${ch}/messages`, who, {
    body: text,
    attachments,
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
  });

/** A phone photo: taken sideways, with a name and a place in its EXIF. */
const phonePhoto = () =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: '#3a7' } })
    .jpeg()
    .withExif({ IFD0: { Copyright: 'Home: 14 Lake Road', Artist: 'Aarav' } })
    .withMetadata({ orientation: 6 })
    .toBuffer();

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << >>\n%%EOF\n');
const M4A = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypM4A \u0000\u0000\u0000\u0000M4A isom', 'latin1'),
  Buffer.alloc(4096, 7),
]);

/**
 * A school: a principal at A who may read withdrawn bodies, a class teacher at
 * W, two pupils with logins and a parent at R (all three masked from
 * withdrawn bodies), and a stranger at R who is in no conversation.
 */
async function buildSchool(auth, slug) {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const branchId = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 4', 4) RETURNING id`,
    [tenantId, branchId],
  );
  const people = {};
  for (const key of ['principal', 'teacher', 'pupil', 'classmate', 'parent', 'stranger']) {
    people[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key}@${slug}.example`],
    );
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }
  for (const key of ['principal', 'teacher']) {
    await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $3, $4, '2024-06-01')`,
      [tenantId, branchId, key, people[key]],
    );
  }
  const sectionId = await one(
    `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
     VALUES ($1, $2, 'C', $3) RETURNING id`,
    [tenantId, classId, people.teacher],
  );
  const students = {};
  for (const [key, login, no] of [
    ['aarav', people.pupil, 'ADM-1'],
    ['diya', people.classmate, 'ADM-2'],
  ]) {
    students[key] = await one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, no, key, sectionId, login],
    );
  }
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenantId, students.aarav, people.parent],
  );

  const role = async (key, level, mask) => {
    const id = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      key,
    ]);
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       VALUES ($1, $2, 'smart_lms', $3, $4)`,
      [tenantId, id, level, mask ?? null],
    );
    return id;
  };
  const MASK = { deny: ['withdrawn_body'] };
  const roles = {
    principal: await role('principal', 'A'),
    teacher: await role('class_teacher', 'W', MASK),
    family: await role('family', 'R', MASK),
  };
  const grant = (userId, roleId, branch) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
      [tenantId, userId, roleId, branch],
    );
  await grant(people.principal, roles.principal, null);
  await grant(people.teacher, roles.teacher, branchId);
  for (const key of ['pupil', 'classmate', 'parent', 'stranger']) {
    await grant(people[key], roles.family, branchId);
  }
  return { slug, tenantId, branchId, people, students };
}

/** A group: the teacher moderating, both pupils, and Aarav's mother observing. */
async function group() {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: `Nature club ${randomUUID().slice(0, 6)}`,
    moderatorUserId: school.people.teacher,
    members: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
      { userId: school.people.classmate, partyKind: 'student', onBehalfOfStudentId: school.students.diya },
      {
        userId: school.people.parent,
        partyKind: 'guardian',
        memberRole: 'observer',
        onBehalfOfStudentId: school.students.aarav,
      },
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}

async function sentPhoto(ch, who = 'pupil') {
  const up = await upload(ch, who, await phonePhoto(), { kind: 'image', type: 'image/jpeg', name: 'leaf.jpg' });
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const sent = await send(ch, who, [{ id: up.body.id }]);
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  return { file: up.body, message: sent.body.message };
}

// --------------------------------------------------------------------- tests

test('a photo is stored upright and without its EXIF - the place it was taken included', async () => {
  const ch = await group();
  const original = await phonePhoto();
  assert.ok((await sharp(original).metadata()).exif, 'the phone wrote EXIF');
  assert.ok(original.includes('14 Lake Road'));

  const up = await upload(ch, 'pupil', original, { kind: 'image', type: 'image/jpeg', name: 'IMG_0001.jpeg' });
  assert.equal(up.status, 201, JSON.stringify(up.body));
  assert.equal(up.body.kind, 'image');
  assert.equal(up.body.contentType, 'image/jpeg');
  assert.equal(up.body.fileName, 'IMG_0001.jpg');
  // Orientation 6 applied: the 64x48 sensor image stands up as 48x64.
  assert.deepEqual([up.body.width, up.body.height], [48, 64]);

  const mine = await fetchFile(up.body.id, 'pupil');
  assert.equal(mine.status, 200, 'the uploader previews it before sending');
  const stored = await sharp(mine.bytes).metadata();
  assert.equal(stored.exif, undefined, 'no EXIF block at all');
  assert.equal(stored.orientation, undefined);
  assert.ok(!mine.bytes.includes('14 Lake Road'));
  assert.equal(mine.headers.get('cache-control'), 'private, no-store');
  assert.equal(mine.headers.get('x-content-type-options'), 'nosniff');

  // Nobody else sees an upload that was never sent.
  assert.equal((await fetchFile(up.body.id, 'classmate')).status, 404);
});

test('once sent, the file is the message’s: its readers fetch it, and nobody else does', async () => {
  const ch = await group();
  const { file, message } = await sentPhoto(ch);
  assert.deepEqual(message.attachments, [
    {
      id: file.id,
      kind: 'image',
      contentType: 'image/jpeg',
      bytes: file.bytes,
      fileName: 'leaf.jpg',
      width: 48,
      height: 64,
    },
  ]);

  for (const who of ['classmate', 'parent', 'teacher', 'principal']) {
    assert.equal((await fetchFile(file.id, who)).status, 200, who);
  }
  // In no conversation: told there is no such file, as for one that does not exist.
  assert.equal((await fetchFile(file.id, 'stranger')).status, 404);
  assert.equal((await fetchFile(randomUUID(), 'stranger')).status, 404);
  // Another school, at A there: not in its table.
  assert.equal((await fetchFile(file.id, 'rivalPrincipal')).status, 404);
});

test('an ended seat fetches the files it held, and none sent after it ended', async () => {
  const ch = await group();
  const before = await sentPhoto(ch);
  const ended = await patch(`/v1/chat/channels/${ch}/members`, 'teacher', {
    remove: [school.people.classmate],
  });
  assert.equal(ended.status, 200, JSON.stringify(ended.body));
  const after = await sentPhoto(ch);

  assert.equal((await fetchFile(before.file.id, 'classmate')).status, 200);
  assert.equal((await fetchFile(after.file.id, 'classmate')).status, 404);

  // And cannot upload any more.
  const refused = await upload(ch, 'classmate', PDF, { kind: 'document', type: 'application/pdf' });
  assert.equal(refused.status, 403, JSON.stringify(refused.body));
});

test('an observer and a stranger cannot upload; another school’s channel is not there', async () => {
  const ch = await group();
  const asObserver = await upload(ch, 'parent', PDF, { kind: 'document', type: 'application/pdf' });
  assert.equal(asObserver.status, 403, JSON.stringify(asObserver.body));
  const asStranger = await upload(ch, 'stranger', PDF, { kind: 'document', type: 'application/pdf' });
  assert.equal(asStranger.status, 403, JSON.stringify(asStranger.body));
  const across = await upload(ch, 'rivalPrincipal', PDF, { kind: 'document', type: 'application/pdf' });
  assert.equal(across.status, 404, JSON.stringify(across.body));
});

test('a withdrawal takes the files with the words, except for a role that may read both', async () => {
  const ch = await group();
  const { file, message } = await sentPhoto(ch);
  const withdrawn = await post(`/v1/chat/messages/${message.id}/withdraw`, 'teacher', {
    reason: 'A photo of another child’s face',
  });
  assert.equal(withdrawn.status, 201, JSON.stringify(withdrawn.body));

  const feed = await get(`/v1/chat/channels/${ch}/messages`, 'classmate');
  const tomb = feed.body.messages.find((m) => m.id === message.id);
  assert.equal(tomb.withdrawn, true);
  assert.deepEqual(tomb.attachments, [], 'not even the file’s name');
  assert.equal((await fetchFile(file.id, 'classmate')).status, 404);
  assert.equal((await fetchFile(file.id, 'pupil')).status, 404, 'the author is masked as well');

  // The principal, whose role reads withdrawn bodies, still has the evidence.
  const review = await get(`/v1/chat/channels/${ch}/messages`, 'principal');
  assert.equal(review.body.messages.find((m) => m.id === message.id).attachments.length, 1);
  assert.equal((await fetchFile(file.id, 'principal')).status, 200);
});

test('a report covers the files: the reviewer it goes to can open them', async () => {
  const ch = await group();
  const { file, message } = await sentPhoto(ch, 'classmate');
  const reported = await post(`/v1/chat/messages/${message.id}/report`, 'pupil', {
    reason: 'She posted my picture without asking',
  });
  assert.equal(reported.status, 201, JSON.stringify(reported.body));

  const reports = await get(`/v1/chat/channels/${ch}/reports`, 'principal');
  assert.equal(reports.body.items[0].messageId, message.id);
  assert.equal((await fetchFile(file.id, 'principal')).status, 200);
});

test('documents and voice notes: the bytes decide, and a voice note seeks', async () => {
  const ch = await group();

  const pdf = await upload(ch, 'teacher', PDF, { kind: 'document', type: 'application/pdf', name: '../../Worksheet 3.pdf' });
  assert.equal(pdf.status, 201, JSON.stringify(pdf.body));
  assert.equal(pdf.body.fileName, 'Worksheet 3.pdf');
  const sent = await send(ch, 'teacher', [{ id: pdf.body.id }], 'Homework');
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const got = await fetchFile(pdf.body.id, 'pupil');
  assert.equal(got.status, 200);
  assert.match(got.headers.get('content-disposition'), /^attachment;/);
  assert.match(got.headers.get('content-security-policy'), /sandbox/);
  assert.deepEqual(got.bytes, PDF);

  // A web page wearing a PDF's label is not a PDF.
  const html = await upload(ch, 'teacher', Buffer.from('<html><script>alert(1)</script></html>'), {
    kind: 'document',
    type: 'application/pdf',
    name: 'worksheet.pdf',
  });
  assert.equal(html.status, 415, JSON.stringify(html.body));
  // Nor is a PDF a photo.
  const notImage = await upload(ch, 'teacher', PDF, { kind: 'image', type: 'image/jpeg' });
  assert.equal(notImage.status, 415);
  // A file that starts like a JPEG and is not one does not get stored as one.
  const fake = await upload(ch, 'teacher', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), {
    kind: 'image',
    type: 'image/jpeg',
  });
  assert.equal(fake.status, 415);

  const noLength = await upload(ch, 'pupil', M4A, { kind: 'voice', type: 'audio/mp4' });
  assert.equal(noLength.status, 400, JSON.stringify(noLength.body));
  const tooLong = await upload(ch, 'pupil', M4A, { kind: 'voice', type: 'audio/mp4', durationMs: 300001 });
  assert.equal(tooLong.status, 400);

  const note = await upload(ch, 'pupil', M4A, { kind: 'voice', type: 'audio/x-m4a', name: 'rec.m4a', durationMs: 14500 });
  assert.equal(note.status, 201, JSON.stringify(note.body));
  assert.equal(note.body.contentType, 'audio/mp4');
  assert.equal(note.body.durationMs, 14500);
  await send(ch, 'pupil', [{ id: note.body.id }]);
  const part = await fetchFile(note.body.id, 'teacher', { range: 'bytes=0-99' });
  assert.equal(part.status, 206);
  assert.equal(part.bytes.length, 100);
  assert.match(part.headers.get('content-disposition'), /^inline;/);
});

test('the limits: too large is refused before it is read, and a file is sent once', async () => {
  const ch = await group();
  const huge = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(10 * 1024 * 1024)]);
  const big = await upload(ch, 'pupil', huge, { kind: 'image', type: 'image/jpeg' });
  assert.equal(big.status, 413, JSON.stringify(big.body));

  const { file } = await sentPhoto(ch);
  const again = await send(ch, 'pupil', [{ id: file.id }]);
  assert.equal(again.status, 409, JSON.stringify(again.body));

  // Somebody else's upload cannot be sent as one's own.
  const theirs = await upload(ch, 'classmate', PDF, { kind: 'document', type: 'application/pdf' });
  const borrowed = await send(ch, 'pupil', [{ id: theirs.body.id }]);
  assert.equal(borrowed.status, 400, JSON.stringify(borrowed.body));

  // Nor can a client write its own reference into a message.
  const forged = await send(ch, 'pupil', [{ key: `${school.tenantId}/chat/${ch}/x`, url: 'https://x' }]);
  assert.equal(forged.status, 400, JSON.stringify(forged.body));
});

test('every upload is audited, without the file’s name', async () => {
  const ch = await group();
  const up = await upload(ch, 'teacher', PDF, { kind: 'document', type: 'application/pdf', name: 'Private notes about Diya.pdf' });
  assert.equal(up.status, 201);
  const { rows } = await owner.query(
    "SELECT actor_user_id, summary, after FROM audit_event WHERE action = 'chat_attachment.uploaded' AND entity_id = $1",
    [up.body.id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_user_id, school.people.teacher);
  assert.doesNotMatch(JSON.stringify(rows[0]), /Diya/);
});
