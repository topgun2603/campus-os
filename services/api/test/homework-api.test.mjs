import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { migrate } from '@campus-os/migrate';

/**
 * Homework: set it, hand it in, mark it (S3-API-35), over HTTP, with the
 * presets the product ships.
 *
 *   setting and marking        smart_lms W, for sections in reach
 *   reading                    smart_lms R, for pupils in reach
 *   handing in                 homework_submissions W, for pupils in reach -
 *                              the pupil preset's, and a guardian's once the
 *                              school adds the cell to its parent role
 *
 * Each refusal is checked to have written nothing; each write to have
 * written exactly one audit row per row it made; each replay to have written
 * nothing at all; and another school sees none of it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_homework_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const HOUR = 3600_000;

let owner;
let app;
let base;
let storageDir;
let school;
let rival;
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  storageDir = await mkdtemp(join(tmpdir(), 'campus-os-homework-'));
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.AUTHZ_MATRIX = MATRIX;
  process.env.STORAGE_DIR = storageDir;
  delete process.env.UPLOADS_BUCKET;

  school = await buildSchool('homework-school', 'homework.example');
  rival = await buildSchool('rival-homework', 'rival-homework.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('homework-school', `${who.toLowerCase()}@homework.example`);
  }
  token.rival = await signIn('rival-homework', 'principal@rival-homework.example');
  token.rivalAsha = await signIn('rival-homework', 'asha@rival-homework.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
});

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

async function call(who, method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed };
}
const get = (who, path) => call(who, 'GET', path);
const post = (who, path, body) => call(who, 'POST', path, body);

async function upload(who, bytes, type, name) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  const response = await fetch(`${base}/v1/homework/uploads`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token[who]}` },
    body: form,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function fetchFile(who, url) {
  const response = await fetch(`${base}${url}`, {
    headers: { authorization: `Bearer ${token[who]}` },
  });
  return { status: response.status, type: response.headers.get('content-type'), bytes: Buffer.from(await response.arrayBuffer()) };
}

/** A photo as a phone takes one: a JPEG with EXIF in it. */
const photo = () =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: '#88aacc' } })
    .jpeg()
    .withExif({ IFD0: { Make: 'PhoneCo', Model: 'Camera', Copyright: 'home at 12.97N 77.59E' } })
    .toBuffer();

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << >>\n%%EOF\n');

/** Rows the homework routes write, and the audit rows they write with them. */
async function written(tenantId = school.tenantId) {
  const { rows } = await owner.query(
    `SELECT (SELECT count(*)::int FROM homework WHERE tenant_id = $1) AS homework,
            (SELECT count(*)::int FROM homework_submission WHERE tenant_id = $1) AS submissions,
            (SELECT count(*)::int FROM homework_hand_in WHERE tenant_id = $1) AS hand_ins,
            (SELECT count(*)::int FROM homework_marking WHERE tenant_id = $1) AS markings,
            (SELECT count(*)::int FROM homework_file WHERE tenant_id = $1) AS files,
            (SELECT count(*)::int FROM audit_event
              WHERE tenant_id = $1 AND action LIKE 'homework%') AS audited`,
    [tenantId],
  );
  return rows[0];
}

const later = (ms) => new Date(Date.now() + ms).toISOString();

/**
 * One school with the shipped presets, applied by the code the seed uses.
 *
 *   principal   no branch, no scope: the school
 *   teacherA    class teacher of 8-A, {"own_sections": true}
 *   teacherB    class teacher of 8-B, {"own_sections": true}
 *   ashaMum     parent, {"own_children": true}, guardian of Asha (8-A)
 *   vikramDad   parent, {"own_children": true}, guardian of Vikram (8-B)
 *   asha        pupil, {"own_record": true}, Asha's own login (8-A)
 *   rohan       pupil, {"own_record": true}, Rohan's own login (8-A)
 *
 * And a second campus with a section of its own, to set across campuses.
 */
async function buildSchool(slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    slug,
  ]);
  const tenantId = t.rows[0].id;
  const branch = async (code) => {
    const { rows } = await owner.query(
      'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, code],
    );
    return rows[0].id;
  };
  const branchId = await branch('MAIN');
  const annexId = await branch('ANNEX');

  const klass = async (campus) => {
    const { rows } = await owner.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Grade 8', 8) RETURNING id`,
      [tenantId, campus, YEAR],
    );
    return rows[0].id;
  };
  const classId = await klass(branchId);
  const annexClassId = await klass(annexId);

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id',
      [tenantId, key],
    );
    roles[key] = rows[0].id;
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const user = async (key, name = key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, name, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const people = {
    principal: await user('principal'),
    teacherA: await user('teacherA', 'Ms Iyer'),
    teacherB: await user('teacherB', 'Mr Rao'),
    ashaMum: await user('ashaMum'),
    vikramDad: await user('vikramDad'),
    asha: await user('asha'),
    rohan: await user('rohan'),
  };

  const section = async (letter, klassId, teacher) => {
    const { rows } = await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, klassId, letter, teacher],
    );
    return rows[0].id;
  };
  const sections = {
    A: await section('A', classId, people.teacherA),
    B: await section('B', classId, people.teacherB),
    annex: await section('C', annexClassId, null),
  };

  const student = async (fullName, admissionNo, sectionId, userId = null) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, admissionNo, fullName, sectionId, userId],
    );
    return rows[0].id;
  };
  const students = {
    asha: await student('Asha Menon', 'ADM-0001', sections.A, people.asha),
    rohan: await student('Rohan Iyer', 'ADM-0002', sections.A, people.rohan),
    vikram: await student('Vikram Rao', 'ADM-0003', sections.B),
  };
  for (const [studentId, guardian] of [
    [students.asha, people.ashaMum],
    [students.vikram, people.vikramDad],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Parent')`,
      [tenantId, studentId, guardian],
    );
  }

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.ashaMum, roles.parent, branchId, { own_children: true });
  await grant(people.vikramDad, roles.parent, branchId, { own_children: true });
  await grant(people.asha, roles.pupil, branchId, { own_record: true });
  await grant(people.rohan, roles.pupil, branchId, { own_record: true });

  const { rows: subject } = await owner.query(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, $3, 'MATH', 'Mathematics') RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  const { rows: annexSubject } = await owner.query(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, $3, 'MATH', 'Mathematics') RETURNING id`,
    [tenantId, annexId, YEAR],
  );

  return {
    tenantId,
    branchId,
    annexId,
    sections,
    students,
    people,
    roles,
    subjectId: subject[0].id,
    annexSubjectId: annexSubject[0].id,
  };
}

/** A request to set homework, with a fresh key unless one is given. */
const setting = (overrides = {}) => ({
  title: 'Quadratics · Exercise 4.2',
  kind: 'homework',
  subjectId: school.subjectId,
  sectionIds: [school.sections.A],
  dueAt: later(48 * HOUR),
  instructions: 'Solve by completing the square. Show every step.',
  maxMarks: 10,
  accepts: ['text', 'photo'],
  clientTs: new Date(Date.now() - 60_000).toISOString(),
  idempotencyKey: `set-${randomUUID()}`,
  ...overrides,
});

const handing = (studentId, overrides = {}) => ({
  studentId,
  text: 'x = -1 or x = -5',
  clientTs: new Date().toISOString(),
  idempotencyKey: `hand-in-${randomUUID()}`,
  ...overrides,
});

const marking = (overrides = {}) => ({
  clientTs: new Date().toISOString(),
  idempotencyKey: `mark-${randomUUID()}`,
  ...overrides,
});

// Shared through the file, in order: node:test runs tests in a file serially.
const hw = {};

// =============================================================== the presets

test('the presets: the pupil hands in; no parent and no member of staff does', async () => {
  const { rows } = await owner.query(
    `SELECT r.key FROM role_permission p JOIN role r ON r.id = p.role_id
      WHERE p.tenant_id = $1 AND p.module = 'homework_submissions' AND p.level IN ('W', 'A')
      ORDER BY r.key`,
    [school.tenantId],
  );
  assert.deepEqual(
    rows.map((r) => r.key),
    ['pupil'],
    'a guardian hands in only where the school adds the cell; staff mark rather than hand in',
  );
});

// ================================================================== uploads

test('a photo is stored without its EXIF, and the type is read from the bytes', async () => {
  const original = await photo();
  assert.ok((await sharp(original).metadata()).exif, 'the fixture really carries EXIF');

  const before = await written();
  const { status, body } = await upload('asha', original, 'image/jpeg', '../../IMG_2041.jpg');
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.kind, 'photo');
  assert.equal(body.contentType, 'image/jpeg');
  assert.equal(body.name, 'IMG_2041.jpg', 'the path is gone from the name');
  assert.equal(body.uploadId, body.id);
  assert.equal(body.url, `/v1/homework/files/${body.id}`);
  assert.deepEqual(
    { files: (await written()).files, audited: (await written()).audited },
    { files: before.files + 1, audited: before.audited + 1 },
  );

  // Read back through the API, by the uploader: no metadata at all.
  const back = await fetchFile('asha', body.url);
  assert.equal(back.status, 200);
  assert.equal(back.type, 'image/jpeg');
  const meta = await sharp(back.bytes).metadata();
  assert.equal(meta.exif, undefined, 'EXIF is removed');
  assert.equal(meta.width, 64);
  assert.ok(!back.bytes.includes(Buffer.from('12.97N')), 'not a byte of it survives');

  hw.ashaPhoto = body.id;
});

test('an upload is its uploader’s alone until it is attached', async () => {
  for (const who of ['teacherA', 'rohan', 'ashaMum', 'principal', 'rival']) {
    const { status } = await fetchFile(who, `/v1/homework/files/${hw.ashaPhoto}`);
    assert.equal(status, 404, who);
  }
});

test('a page that only says it is a picture is refused, and nothing is stored', async () => {
  const before = await written();
  const html = Buffer.from('<html><script>alert(1)</script></html>');
  const { status } = await upload('asha', html, 'image/png', 'photo.png');
  assert.equal(status, 415);
  // Bytes that start like a JPEG and are not one.
  const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);
  assert.equal((await upload('asha', fake, 'image/jpeg', 'x.jpg')).status, 415);
  assert.deepEqual(await written(), before);
});

test('a PDF is accepted whatever it is labelled; nobody without a write may upload', async () => {
  const { status, body } = await upload('teacherA', PDF, 'application/octet-stream', 'sheet');
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.kind, 'pdf');
  assert.equal(body.name, 'sheet.pdf');
  hw.teacherPdf = body.id;

  // A parent holds smart_lms R and neither write: no upload.
  const before = await written();
  assert.equal((await upload('ashaMum', PDF, 'application/pdf', 'a.pdf')).status, 403);
  assert.deepEqual(await written(), before);
});

// =================================================================== setting

test('a class teacher sets homework for their own section, with a worksheet', async () => {
  const before = await written();
  const body = setting({ attachments: [{ uploadId: hw.teacherPdf }] });
  const { status, body: result } = await post('teacherA', '/v1/homework', body);
  assert.equal(status, 201, JSON.stringify(result));
  assert.equal(result.replayed, false);
  assert.equal(result.homework.length, 1);
  const [set] = result.homework;
  assert.equal(set.homework.title, body.title);
  assert.equal(set.homework.subjectName, 'Mathematics');
  assert.equal(set.homework.sectionName, 'Grade 8 A');
  assert.equal(set.homework.setByName, 'Ms Iyer');
  assert.equal(set.homework.maxMarks, 10);
  assert.deepEqual(set.homework.accepts, ['text', 'photo']);
  assert.equal(set.homework.attachments.length, 1);
  assert.equal(set.homework.attachments[0].name, 'sheet.pdf');
  assert.deepEqual(
    [set.rosterCount, set.submittedCount, set.markedCount, set.missingCount],
    [2, 0, 0, 0],
  );

  const after = await written();
  assert.equal(after.homework, before.homework + 1);
  assert.equal(after.audited, before.audited + 1);
  const { rows } = await owner.query(
    `SELECT actor_user_id, entity_id, branch_id FROM audit_event
      WHERE tenant_id = $1 AND action = 'homework.set' ORDER BY occurred_at DESC LIMIT 1`,
    [school.tenantId],
  );
  assert.deepEqual(rows[0], {
    actor_user_id: school.people.teacherA,
    entity_id: set.homework.id,
    branch_id: school.branchId,
  });

  hw.scored = set.homework.id;
  hw.scoredKey = body;
});

test('setting is replay-safe: the same key answers with the same homework and writes nothing', async () => {
  const before = await written();
  const { status, body } = await post('teacherA', '/v1/homework', hw.scoredKey);
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.replayed, true);
  assert.equal(body.homework[0].homework.id, hw.scored);
  assert.deepEqual(await written(), before);

  // The same key for other sections is a bug in the client, and says so.
  const other = { ...hw.scoredKey, sectionIds: [school.sections.A, school.sections.B] };
  assert.equal((await post('teacherA', '/v1/homework', other)).status, 409);
  assert.deepEqual(await written(), before);
});

test('setting is refused outside reach, across campuses and for those who only read', async () => {
  const before = await written();
  const cases = [
    ['teacherA', setting({ sectionIds: [school.sections.B] }), 403], // not their section
    ['teacherA', setting({ sectionIds: [school.sections.A, school.sections.B] }), 403],
    ['asha', setting(), 403], // smart_lms R
    ['ashaMum', setting(), 403],
    ['rival', setting(), 403], // another school's section names nothing there
    ['principal', setting({ sectionIds: [school.sections.A, school.sections.annex] }), 400],
    ['principal', setting({ subjectId: school.annexSubjectId }), 400], // not taught here
    ['teacherA', setting({ dueAt: new Date(Date.now() - 2 * HOUR).toISOString() }), 400],
    ['teacherA', setting({ attachments: [{ uploadId: hw.ashaPhoto }] }), 400], // not theirs
    ['teacherA', setting({ attachments: [{ uploadId: hw.teacherPdf }] }), 400], // already used
    ['teacherA', setting({ accepts: ['voice'] }), 400],
    ['teacherA', setting({ subjectName: 'Maths' }), 400], // the draft shape: an id, not a name
  ];
  for (const [who, body, expected] of cases) {
    const { status, body: result } = await post(who, '/v1/homework', body);
    assert.equal(status, expected, `${who}: ${JSON.stringify(result)}`);
  }
  assert.deepEqual(await written(), before);
});

test('a principal sets for two sections at once: one piece each, one key', async () => {
  const body = setting({
    title: 'Map work: the rivers of India',
    subjectId: undefined,
    sectionIds: [school.sections.A, school.sections.B],
    maxMarks: undefined,
    accepts: ['photo', 'file'],
  });
  const { status, body: result } = await post('principal', '/v1/homework', body);
  assert.equal(status, 201, JSON.stringify(result));
  assert.equal(result.homework.length, 2);
  assert.deepEqual(
    result.homework.map((h) => h.homework.sectionName).sort(),
    ['Grade 8 A', 'Grade 8 B'],
  );
  assert.equal(result.homework[0].homework.subjectName, null);
  assert.equal(result.homework[0].homework.maxMarks, null);
  hw.unscoredA = result.homework.find((h) => h.homework.sectionId === school.sections.A).homework.id;
});

test('homework set while the phone was offline can be due already: everyone is missing', async () => {
  const body = setting({
    title: 'Kabir ke dohe · summary',
    clientTs: new Date(Date.now() - 72 * HOUR).toISOString(),
    dueAt: new Date(Date.now() - 24 * HOUR).toISOString(),
  });
  const { status, body: result } = await post('teacherA', '/v1/homework', body);
  assert.equal(status, 201, JSON.stringify(result));
  assert.equal(result.homework[0].missingCount, 2);
  hw.overdue = result.homework[0].homework.id;
});

// =================================================================== reading

test('a pupil and their guardian read the pupil’s homework; nobody else does', async () => {
  for (const who of ['asha', 'ashaMum', 'teacherA', 'principal']) {
    const { status, body } = await get(who, `/v1/homework?studentId=${school.students.asha}`);
    assert.equal(status, 200, `${who}: ${JSON.stringify(body)}`);
    assert.deepEqual(
      body.map((i) => i.homework.id).sort(),
      [hw.scored, hw.unscoredA, hw.overdue].sort(),
      who,
    );
    const scored = body.find((i) => i.homework.id === hw.scored);
    assert.equal(scored.submission.state, 'not_started');
    assert.equal(scored.submission.missing, false);
    const overdue = body.find((i) => i.homework.id === hw.overdue);
    assert.equal(overdue.submission.state, 'missing');
    assert.equal(overdue.submission.missing, true);
  }

  for (const who of ['rohan', 'vikramDad', 'teacherB', 'rival', 'rivalAsha']) {
    const { status } = await get(who, `/v1/homework?studentId=${school.students.asha}`);
    assert.equal(status, 403, who);
  }
});

test('the worksheet is read by those who see the homework, and nobody else', async () => {
  const { body } = await get('asha', `/v1/homework?studentId=${school.students.asha}`);
  const url = body.find((i) => i.homework.id === hw.scored).homework.attachments[0].url;
  for (const who of ['asha', 'ashaMum', 'rohan', 'teacherA', 'principal']) {
    const file = await fetchFile(who, url);
    assert.equal(file.status, 200, who);
    assert.equal(file.type, 'application/pdf');
    assert.deepEqual(file.bytes, PDF);
  }
  for (const who of ['vikramDad', 'teacherB', 'rival', 'rivalAsha']) {
    assert.equal((await fetchFile(who, url)).status, 404, who);
  }
});

// ================================================================ handing in

test('a pupil hands in typed work and a photo, on time', async () => {
  const before = await written();
  const body = handing(school.students.asha, { files: [{ uploadId: hw.ashaPhoto }] });
  const { status, body: result } = await post('asha', `/v1/homework/${hw.scored}/submissions`, body);
  assert.equal(status, 200, JSON.stringify(result));
  assert.equal(result.replayed, false);
  const s = result.item.submission;
  assert.equal(s.state, 'submitted');
  assert.equal(s.attempt, 1);
  assert.equal(s.late, false);
  assert.equal(s.missing, false);
  assert.equal(s.text, body.text);
  assert.equal(s.files.length, 1);
  assert.equal(s.files[0].id, hw.ashaPhoto);
  assert.ok(Date.parse(s.submittedAt) <= Date.parse(s.receivedAt));

  const after = await written();
  assert.deepEqual(
    [after.submissions, after.hand_ins, after.audited],
    [before.submissions + 1, before.hand_ins + 1, before.audited + 1],
  );
  hw.ashaHandIn = body;
  hw.ashaSubmission = s.id;
});

test('a hand-in replayed by the outbox writes nothing and answers with where things stand', async () => {
  const before = await written();
  for (let i = 0; i < 2; i += 1) {
    const { status, body } = await post('asha', `/v1/homework/${hw.scored}/submissions`, hw.ashaHandIn);
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.replayed, true);
    assert.equal(body.item.submission.id, hw.ashaSubmission);
    assert.equal(body.item.submission.attempt, 1);
  }
  assert.deepEqual(await written(), before);

  // The same key for other work is refused, not quietly applied.
  const other = await post('asha', `/v1/homework/${hw.unscoredA}/submissions`, hw.ashaHandIn);
  assert.equal(other.status, 409);
  assert.deepEqual(await written(), before);
});

test('the hand-in’s photo now goes where Asha’s record goes', async () => {
  const url = `/v1/homework/files/${hw.ashaPhoto}`;
  for (const who of ['asha', 'ashaMum', 'teacherA', 'principal']) {
    assert.equal((await fetchFile(who, url)).status, 200, who);
  }
  for (const who of ['rohan', 'vikramDad', 'teacherB', 'rival']) {
    assert.equal((await fetchFile(who, url)).status, 404, who);
  }
});

test('handing in is refused outside reach, without the cell, and in a form not accepted', async () => {
  const before = await written();
  const { body: rohanPhoto } = await upload('rohan', await photo(), 'image/jpeg', 'p.jpg');
  const after = await written();
  const cases = [
    // A classmate handing in for Asha: the guard's reach.
    ['rohan', hw.scored, handing(school.students.asha), 403],
    // A parent: no homework_submissions in the preset.
    ['ashaMum', hw.scored, handing(school.students.asha), 403],
    ['teacherA', hw.scored, handing(school.students.asha), 403],
    ['rival', hw.scored, handing(school.students.asha), 403],
    // Nothing in it.
    ['rohan', hw.scored, handing(school.students.rohan, { text: '  ' }), 400],
    // A PDF where the homework takes text and photos.
    ['rohan', hw.scored, handing(school.students.rohan, { files: [{ uploadId: hw.teacherPdf }] }), 400],
    // Somebody else's upload.
    ['rohan', hw.scored, handing(school.students.rohan, { files: [{ uploadId: hw.ashaPhoto }] }), 400],
    // Typed text where only photos and files are taken.
    ['rohan', hw.unscoredA, handing(school.students.rohan), 400],
    // A section's homework that is not his: 8-B's copy of the map work.
    ['rohan', (await sectionCopy(hw.unscoredA, school.sections.B)), handing(school.students.rohan, { text: '', files: [{ uploadId: rohanPhoto.id }] }), 404],
  ];
  for (const [who, homeworkId, body, expected] of cases) {
    const { status, body: result } = await post(who, `/v1/homework/${homeworkId}/submissions`, body);
    assert.equal(status, expected, `${who}: ${JSON.stringify(result)}`);
  }
  assert.deepEqual(await written(), after);
  assert.equal(after.files, before.files + 1);
  hw.rohanPhoto = rohanPhoto.id;
});

/** The other section's piece of a multi-section setting. */
async function sectionCopy(homeworkId, sectionId) {
  const { rows } = await owner.query(
    `SELECT b.id FROM homework a JOIN homework b
        ON b.idempotency_key = a.idempotency_key AND b.set_by_user_id = a.set_by_user_id
     WHERE a.id = $1 AND b.section_id = $2`,
    [homeworkId, sectionId],
  );
  return rows[0].id;
}

test('late is decided from the phone’s clock, clamped between setting and receipt', async () => {
  // Overdue homework: handed in now is late.
  const now = await post('rohan', `/v1/homework/${hw.overdue}/submissions`, handing(school.students.rohan));
  assert.equal(now.status, 200, JSON.stringify(now.body));
  assert.equal(now.body.item.submission.late, true);
  assert.equal(now.body.item.submission.state, 'submitted');

  // A clock set back a year cannot hand in before the homework existed: it
  // is clamped to the setting, which was after the due time, so still late.
  const { body: list } = await get('asha', `/v1/homework?studentId=${school.students.asha}`);
  const overdue = list.find((i) => i.homework.id === hw.overdue).homework;
  const back = await post(
    'asha',
    `/v1/homework/${hw.overdue}/submissions`,
    handing(school.students.asha, { clientTs: '2025-01-01T00:00:00.000Z' }),
  );
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.item.submission.submittedAt, overdue.setAt);
  assert.equal(back.body.item.submission.late, true);
});

test('handed in offline before the deadline, received after it: not late', async () => {
  const set = await post(
    'teacherA',
    '/v1/homework',
    setting({ title: 'Due in a moment', dueAt: later(1500), maxMarks: undefined }),
  );
  assert.equal(set.status, 201, JSON.stringify(set.body));
  const id = set.body.homework[0].homework.id;
  const pressed = new Date().toISOString(); // on the bus, before the deadline
  await new Promise((resolve) => setTimeout(resolve, 2000)); // the bus reaches a tower

  const { status, body } = await post(
    'asha',
    `/v1/homework/${id}/submissions`,
    handing(school.students.asha, { clientTs: pressed }),
  );
  assert.equal(status, 200, JSON.stringify(body));
  const s = body.item.submission;
  assert.equal(s.late, false, 'the pupil pressed Hand in before the deadline');
  assert.ok(Date.parse(s.receivedAt) > Date.parse(body.item.homework.dueAt), 'heard after it');

  // And a clock set forward cannot hand in in the future.
  const ahead = await post(
    'rohan',
    `/v1/homework/${id}/submissions`,
    handing(school.students.rohan, { clientTs: later(30 * 24 * HOUR) }),
  );
  assert.equal(ahead.status, 200, JSON.stringify(ahead.body));
  assert.equal(ahead.body.item.submission.submittedAt, ahead.body.item.submission.receivedAt);
  assert.equal(ahead.body.item.submission.late, true);
});

test('a school that allows it lets a guardian hand in for their own child, and no other', async () => {
  // The school adds the cell to its parent role. A row, not code.
  await owner.query(
    `INSERT INTO role_permission (tenant_id, role_id, module, level)
     VALUES ($1, $2, 'homework_submissions', 'W')`,
    [school.tenantId, school.roles.parent],
  );
  try {
    const { status, body } = await post(
      'vikramDad',
      `/v1/homework/${await sectionCopy(hw.unscoredA, school.sections.B)}/submissions`,
      handing(school.students.vikram, { text: '' , files: [] }),
    );
    assert.equal(status, 400, 'nothing in it, but past the door: ' + JSON.stringify(body));

    const { body: dadPhoto } = await upload('vikramDad', await photo(), 'image/jpeg', 'map.jpg');
    const ok = await post(
      'vikramDad',
      `/v1/homework/${await sectionCopy(hw.unscoredA, school.sections.B)}/submissions`,
      handing(school.students.vikram, { text: '', files: [{ uploadId: dadPhoto.id }] }),
    );
    assert.equal(ok.status, 200, JSON.stringify(ok.body));

    const { rows } = await owner.query(
      `SELECT summary FROM audit_event
        WHERE tenant_id = $1 AND action = 'homework.handed_in' AND actor_user_id = $2`,
      [school.tenantId, school.people.vikramDad],
    );
    assert.match(rows[0].summary, /on the pupil’s behalf/);

    // Somebody else's child, still: the grant's own_children.
    const other = await post(
      'vikramDad',
      `/v1/homework/${hw.scored}/submissions`,
      handing(school.students.asha),
    );
    assert.equal(other.status, 403);
  } finally {
    await owner.query(
      `DELETE FROM role_permission WHERE role_id = $1 AND module = 'homework_submissions'`,
      [school.roles.parent],
    );
  }
});

// =============================================================== the teacher

test('the teacher’s list counts what waits, what is late and who is missing', async () => {
  const { status, body } = await get('teacherA', '/v1/homework/mine');
  assert.equal(status, 200, JSON.stringify(body));
  const scored = body.find((s) => s.homework.id === hw.scored);
  assert.deepEqual(
    [scored.rosterCount, scored.submittedCount, scored.markedCount, scored.lateCount, scored.missingCount],
    [2, 1, 0, 0, 0],
  );
  assert.ok(scored.oldestUnmarkedAt);
  const overdue = body.find((s) => s.homework.id === hw.overdue);
  assert.deepEqual([overdue.submittedCount, overdue.lateCount, overdue.missingCount], [2, 2, 0]);
  // Only what teacherA set: the principal's map work is not on it.
  assert.ok(!body.some((s) => s.homework.id === hw.unscoredA));

  // teacherB set nothing for 8-B... and sees none of teacherA's.
  const b = await get('teacherB', '/v1/homework/mine');
  assert.deepEqual(b.body, []);
});

test('the marking stack and the roster: the teacher’s section, and nobody else’s', async () => {
  const stack = await get('teacherA', `/v1/homework/${hw.scored}/submissions`);
  assert.equal(stack.status, 200, JSON.stringify(stack.body));
  assert.equal(stack.body.length, 1);
  assert.equal(stack.body[0].studentName, 'Asha Menon');
  assert.equal(stack.body[0].returned, false);
  assert.equal(stack.body[0].files.length, 1);

  const roster = await get('teacherA', `/v1/homework/${hw.scored}/roster`);
  assert.deepEqual(
    roster.body.map((r) => [r.studentName, r.state]),
    [
      ['Asha Menon', 'submitted'],
      ['Rohan Iyer', 'not_started'],
    ],
  );

  // A pupil reads the stack and sees only themselves.
  const mine = await get('rohan', `/v1/homework/${hw.scored}/submissions`);
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body, []);

  for (const who of ['teacherB', 'vikramDad', 'rival', 'rivalAsha']) {
    assert.equal((await get(who, `/v1/homework/${hw.scored}/submissions`)).status, 404, who);
    assert.equal((await get(who, `/v1/homework/${hw.scored}/roster`)).status, 404, who);
  }
});

// =================================================================== marking

test('a teacher marks a hand-in; the replay writes nothing; the pupil and guardian read it', async () => {
  const before = await written();
  const body = marking({ marks: 8.5, feedback: 'Neat working. Check the sign in question 7.', attempt: 1 });
  const { status, body: result } = await post(
    'teacherA',
    `/v1/homework/submissions/${hw.ashaSubmission}/mark`,
    body,
  );
  assert.equal(status, 200, JSON.stringify(result));
  assert.equal(result.replayed, false);
  assert.equal(result.submission.state, 'marked');
  assert.equal(result.submission.marks, 8.5);
  assert.equal(result.submission.markedByName, 'Ms Iyer');

  const after = await written();
  assert.deepEqual([after.markings, after.audited], [before.markings + 1, before.audited + 1]);

  const replay = await post('teacherA', `/v1/homework/submissions/${hw.ashaSubmission}/mark`, body);
  assert.equal(replay.body.replayed, true);
  assert.deepEqual(await written(), after);

  for (const who of ['asha', 'ashaMum']) {
    const { body: list } = await get(who, `/v1/homework?studentId=${school.students.asha}`);
    const s = list.find((i) => i.homework.id === hw.scored).submission;
    assert.deepEqual(
      [s.state, s.marks, s.feedback, s.markedByName],
      ['marked', 8.5, body.feedback, 'Ms Iyer'],
      who,
    );
  }

  const { rows } = await owner.query(
    `SELECT before, after FROM audit_event
      WHERE tenant_id = $1 AND action = 'homework.marked' AND entity_id = $2`,
    [school.tenantId, hw.ashaSubmission],
  );
  assert.equal(rows[0].before.state, 'submitted');
  assert.equal(rows[0].after.marks, 8.5);
});

test('marking is refused outside reach, over the maximum, and to those who only read', async () => {
  const before = await written();
  const url = `/v1/homework/submissions/${hw.ashaSubmission}/mark`;
  const cases = [
    ['teacherB', marking({ marks: 5 }), 404], // not their section
    ['rival', marking({ marks: 5 }), 404], // another school: the hand-in is not there
    ['asha', marking({ marks: 10 }), 403], // smart_lms R
    ['ashaMum', marking({ marks: 10 }), 403],
    ['teacherA', marking({ marks: 11 }), 400],
    ['teacherA', marking({ feedback: 'no mark' }), 400], // scored work takes a mark
    ['teacherA', marking({ returnForRedo: true }), 400], // sending back needs a note
    ['teacherA', marking({ returnForRedo: true, marks: 2, feedback: 'x' }), 400],
  ];
  for (const [who, body, expected] of cases) {
    const { status, body: result } = await post(who, url, body);
    assert.equal(status, expected, `${who}: ${JSON.stringify(result)}`);
  }
  assert.deepEqual(await written(), before);

  // Unscored work takes feedback and no mark.
  const { body: stack } = await get('teacherA', `/v1/homework/${hw.overdue}/submissions`);
  const rohans = stack.find((e) => e.studentName === 'Rohan Iyer');
  // hw.overdue is scored (out of 10): a mark is needed there. The map work is not.
  assert.equal((await post('teacherA', `/v1/homework/submissions/${rohans.id}/mark`, marking({ marks: 6 }))).status, 200);
  const dads = (await get('principal', `/v1/homework/${await sectionCopy(hw.unscoredA, school.sections.B)}/submissions`)).body[0];
  assert.equal(
    (await post('principal', `/v1/homework/submissions/${dads.id}/mark`, marking({ marks: 3 }))).status,
    400,
  );
  const checked = await post('principal', `/v1/homework/submissions/${dads.id}/mark`, marking({ feedback: 'All five rivers.' }));
  assert.equal(checked.status, 200, JSON.stringify(checked.body));
  assert.equal(checked.body.submission.marks, null);
});

test('marked work is closed to the pupil until the teacher sends it back', async () => {
  const again = await post(
    'asha',
    `/v1/homework/${hw.scored}/submissions`,
    handing(school.students.asha, { text: 'second thoughts' }),
  );
  assert.equal(again.status, 409);

  const back = await post(
    'teacherA',
    `/v1/homework/submissions/${hw.ashaSubmission}/mark`,
    marking({ returnForRedo: true, feedback: 'Show the working for question 7.' }),
  );
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.submission.state, 'returned');
  assert.equal(back.body.submission.returned, true);
  assert.equal(back.body.submission.marks, null);

  // Waiting for the pupil: nothing to mark.
  assert.equal(
    (await post('teacherA', `/v1/homework/submissions/${hw.ashaSubmission}/mark`, marking({ marks: 9 }))).status,
    409,
  );

  const { body: seen } = await get('asha', `/v1/homework?studentId=${school.students.asha}`);
  const returned = seen.find((i) => i.homework.id === hw.scored).submission;
  assert.equal(returned.state, 'returned');
  assert.equal(returned.feedback, 'Show the working for question 7.');

  const redo = await post(
    'asha',
    `/v1/homework/${hw.scored}/submissions`,
    handing(school.students.asha, { text: 'x = -1 or x = -5, with working' }),
  );
  assert.equal(redo.status, 200, JSON.stringify(redo.body));
  assert.equal(redo.body.item.submission.attempt, 2);
  assert.equal(redo.body.item.submission.state, 'submitted');
  assert.equal(redo.body.item.submission.files.length, 0, 'the second attempt is what it says');

  // A mark for the attempt the teacher saw, when a newer one has arrived.
  assert.equal(
    (await post('teacherA', `/v1/homework/submissions/${hw.ashaSubmission}/mark`, marking({ marks: 9, attempt: 1 }))).status,
    409,
  );
  const ok = await post(
    'teacherA',
    `/v1/homework/submissions/${hw.ashaSubmission}/mark`,
    marking({ marks: 9, attempt: 2 }),
  );
  assert.equal(ok.status, 200, JSON.stringify(ok.body));

  // Every step is in the history, in order.
  const { rows } = await owner.query(
    `SELECT action, attempt FROM homework_marking WHERE submission_id = $1 ORDER BY received_at`,
    [hw.ashaSubmission],
  );
  assert.deepEqual(
    rows.map((r) => `${r.action}@${r.attempt}`),
    ['marked@1', 'returned@1', 'marked@2'],
  );
});

// ======================================================== another school

test('another school sees none of it, at the database and through the API', async () => {
  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  try {
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [rival.tenantId]);
    for (const table of [
      'homework',
      'homework_file',
      'homework_attachment',
      'homework_submission',
      'homework_hand_in',
      'homework_marking',
    ]) {
      const { rows } = await app.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(rows[0].n, 0, table);
    }
    await app.query('ROLLBACK');
  } finally {
    await app.end();
  }

  const { body } = await get('rival', '/v1/homework/mine');
  assert.deepEqual(body, []);
  assert.equal((await fetchFile('rival', `/v1/homework/files/${hw.teacherPdf}`)).status, 404);
});
