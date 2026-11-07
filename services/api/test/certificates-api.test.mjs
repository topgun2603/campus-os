import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Issuing certificates over HTTP.
 *
 * The register's invariants are S2-DAT-05's and are tested there. What is
 * worth testing here is that the endpoint allocates the number inside the
 * transaction that writes the row - so a failed issue returns it - and that
 * the document is escaped, because particulars is jsonb a school fills in
 * and it ends up in markup.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_cert_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
const token = {};
const id = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['clerk', 'reader', 'sectionclerk', 'parent']) {
    token[who] = await signIn(`${who.toLowerCase()}@cert.example`);
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'cert-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  const type = response.headers.get('content-type') ?? '';
  return {
    status: response.status,
    type,
    text,
    body: type.includes('json') && text ? JSON.parse(text) : null,
    disposition: response.headers.get('content-disposition'),
  };
};
const get = (p, w) => call('GET', p, w);
const post = (p, w, b) => call('POST', p, w, b);

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('cert-school', 'Greenwood Public School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Anna Nagar Campus') RETURNING id",
    [id.tenant],
  );
  id.branch = b.rows[0].id;

  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'ADM-77', 'Aarav & Sons Sharma', 'enrolled') RETURNING id`,
    [id.tenant, id.branch],
  );
  id.student = s.rows[0].id;

  const ty = await owner.query(
    `INSERT INTO certificate_type (tenant_id, key, name, code, on_leaving)
     VALUES ($1, 'transfer', 'Transfer Certificate', 'TC', true) RETURNING id`,
    [id.tenant],
  );
  id.type = ty.rows[0].id;

  const untyped = await owner.query(
    `INSERT INTO certificate_type (tenant_id, key, name, code)
     VALUES ($1, 'bonafide', 'Bonafide Certificate', 'BC') RETURNING id`,
    [id.tenant],
  );
  id.bonafide = untyped.rows[0].id;

  // A series for the transfer certificate only: the bonafide one has none,
  // which is the case the endpoint has to explain rather than invent.
  await owner.query(
    `INSERT INTO certificate_series (tenant_id, branch_id, type_id, period, prefix)
     VALUES ($1, $2, $3, '2026-27', 'GPS')`,
    [id.tenant, id.branch, id.type],
  );

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [id.tenant, key, `${key.toLowerCase()}@cert.example`, 'active'],
    );
    await auth.setPassword(id.tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    clerk: await user('clerk'),
    reader: await user('reader'),
    // Class teacher of section A, allowed to write records - so the only
    // thing that can stop them issuing for section B is reach.
    sectionclerk: await user('sectionclerk'),
    // Diya's mother, with read on records through her own children only.
    parent: await user('parent'),
  };

  // Two sections of one class, and a child in each. Aarav, above, is in
  // neither: reached by the school-wide roles and by no section grant.
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
    [id.tenant, id.branch],
  );
  id.section = {};
  for (const [letter, teacher] of [
    ['A', people.sectionclerk],
    ['B', null],
  ]) {
    const sec = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [id.tenant, c.rows[0].id, letter, teacher],
    );
    id.section[letter] = sec.rows[0].id;
  }
  const pupil = async (admissionNo, name, sectionId) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
       VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
      [id.tenant, id.branch, admissionNo, name, sectionId],
    );
    return rows[0].id;
  };
  id.asha = await pupil('ADM-81', 'Asha Menon', id.section.A);
  id.diya = await pupil('ADM-82', 'Diya Nair', id.section.B);
  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [id.tenant, id.diya, people.parent],
  );

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, key],
    );
    return rows[0].id;
  };
  const roles = {
    clerk: await role('clerk'),
    reader: await role('reader'),
    form_tutor: await role('form_tutor'),
    parent: await role('parent'),
  };

  const cell = (roleId, level) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [id.tenant, roleId, 'student_records', level],
    );
  await cell(roles.clerk, 'W');
  await cell(roles.reader, 'R');
  await cell(roles.form_tutor, 'W');
  await cell(roles.parent, 'R');

  const grant = (userId, roleId, branchId = null, scope = null) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [id.tenant, userId, roleId, branchId, scope],
    );
  await grant(people.clerk, roles.clerk);
  await grant(people.reader, roles.reader);
  await grant(people.sectionclerk, roles.form_tutor, id.branch, { own_sections: true });
  await grant(people.parent, roles.parent, null, { own_children: true });

  await buildRival();
}

/**
 * A second school with one certificate of its own, so the cross-school
 * tests have a real id to ask about rather than passing on one that names
 * nothing anywhere.
 */
async function buildRival() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('cert-rival', 'Rival School') RETURNING id",
  );
  const tenant = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenant],
  );
  const branch = b.rows[0].id;
  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'RIV-1', 'Rival Child', 'enrolled') RETURNING id`,
    [tenant, branch],
  );
  id.rivalStudent = s.rows[0].id;
  const ty = await owner.query(
    `INSERT INTO certificate_type (tenant_id, key, name, code)
     VALUES ($1, 'transfer', 'Transfer Certificate', 'TC') RETURNING id`,
    [tenant],
  );
  const se = await owner.query(
    `INSERT INTO certificate_series (tenant_id, branch_id, type_id, period, prefix)
     VALUES ($1, $2, $3, '2026-27', 'RIV') RETURNING id`,
    [tenant, branch, ty.rows[0].id],
  );
  const cert = await owner.query(
    `INSERT INTO certificate (tenant_id, branch_id, type_id, series_id, student_id, serial, number)
     VALUES ($1, $2, $3, $4, $5, 1, 'RIV/TC/2026-27/0001') RETURNING id`,
    [tenant, branch, ty.rows[0].id, se.rows[0].id, id.rivalStudent],
  );
  id.rivalCertificate = cert.rows[0].id;
}

const issue = (over = {}) =>
  post('certificates', 'clerk', {
    studentId: id.student,
    typeId: id.type,
    period: '2026-27',
    ...over,
  });

// ------------------------------------------------------------ the lookup

test('a form can learn what a school issues', async () => {
  /*
   * IssueCertificate takes a typeId and nothing returned the list, so a
   * console had a form asking for a uuid it had no way to learn - which
   * meant it could issue nothing at all.
   */
  const { status, body } = await get('certificates/types', 'reader');
  assert.equal(status, 200);

  const keys = body.map((t) => t.key).sort();
  assert.deepEqual(keys, ['bonafide', 'transfer']);

  const transfer = body.find((t) => t.key === 'transfer');
  assert.equal(transfer.code, 'TC');
  // Said before the press: a transfer certificate is not an ordinary
  // piece of paper, and issuing one means the child is leaving.
  assert.equal(transfer.onLeaving, true);
});

test('a type with no series says so rather than being offered a year that 422s', async () => {
  const { body } = await get('certificates/types', 'reader');
  const bonafide = body.find((t) => t.key === 'bonafide');
  // json_agg returns null when nothing matched, and a screen mapping over
  // null is a blank panel rather than a sentence.
  assert.deepEqual(bonafide.series, []);
});

test('the series a school has opened is named, with its prefix', async () => {
  const { body } = await get('certificates/types', 'reader');
  const [series] = body.find((t) => t.key === 'transfer').series;
  assert.equal(series.period, '2026-27');
  assert.equal(series.prefix, 'GPS');
  assert.equal(series.branchId, id.branch);
});

// ------------------------------------------------------------ the number

test('the first certificate takes number one from its series', async () => {
  const { status, body } = await issue({ particulars: { class: 'Grade 8 A' } });
  assert.equal(status, 201);
  assert.equal(body.serial, 1);
  assert.equal(body.number, 'GPS/TC/2026-27/0001');
  id.first = body.id;
});

test('numbers run consecutively across issues', async () => {
  const second = await issue();
  assert.equal(second.body.serial, 2);
});

test('a failed issue does not burn a number', async () => {
  /*
   * The number is allocated inside the same transaction that writes the
   * row, so a failure returns it. Here the failure is a student that does
   * not exist, which is refused before the allocation - by the guard since
   * S2-API-13, as out of reach, rather than by the service as a 404 - and
   * then the next real issue takes the number that was next all along.
   */
  const before = await issue();
  const failed = await issue({ studentId: randomUUID() });
  assert.equal(failed.status, 403);

  const after = await issue();
  assert.equal(after.body.serial, before.body.serial + 1);
});

test('the promised next number is the number actually issued', async () => {
  /*
   * The preview assembles the number with the same format() as
   * certificate_next_number, because calling the function would allocate
   * a number and burn it. That duplication is what this test exists to
   * pin: if either shape drifts, a school reads one number on screen and
   * a different one off the paper.
   */
  const { body } = await get('certificates/types', 'reader');
  const promised = body.find((t) => t.key === 'transfer').series[0].nextNumber;

  const issued = await issue();
  assert.equal(issued.body.number, promised);
});

test('a type with no series for that year is explained, not invented', async () => {
  // The prefix and the width are decisions a school makes. An API that
  // guessed them would put a made-up format on a legal-ish document.
  const { status, body } = await issue({ typeId: id.bonafide });
  assert.equal(status, 422);
  assert.match(body.message, /No certificate series/);
});

// ---------------------------------------------------------- cancellation

test('cancelling keeps the number and records why', async () => {
  const { status, body } = await post(`certificates/${id.first}/cancel`, 'clerk', {
    reason: 'Issued to the wrong child',
  });
  assert.equal(status, 201);
  assert.equal(body.cancelled, true);
  assert.equal(body.cancelledReason, 'Issued to the wrong child');
  // Still numbered GPS/TC/2026-27/0001: never skipped and never reused.
  assert.equal(body.number, 'GPS/TC/2026-27/0001');
});

test('cancelling twice is a 409', async () => {
  const { status } = await post(`certificates/${id.first}/cancel`, 'clerk', { reason: 'again' });
  assert.equal(status, 409);
});

test('a cancelled certificate is still listed, with its reason', async () => {
  const { body } = await get('certificates', 'reader');
  const row = body.find((c) => c.id === id.first);
  assert.ok(row, 'a cancelled certificate vanished from the register');
  assert.equal(row.cancelled, true);
});

// ------------------------------------------------------------ the paper

test('the document renders as HTML and carries the number', async () => {
  const { status, type, text, disposition } = await get(
    `certificates/${id.first}/document`,
    'reader',
  );
  assert.equal(status, 200);
  assert.match(type, /text\/html/);
  assert.match(text, /GPS\/TC\/2026-27\/0001/);
  assert.match(text, /Greenwood Public School/);
  assert.match(text, /Transfer Certificate/);
  // Inline: a clerk checking a certificate wants to look at it.
  assert.match(disposition, /^inline;/);
});

test('a cancelled certificate still renders, and says so', async () => {
  // It has to: somebody is holding the paper and needs to match it to a
  // record. Refusing would leave them with a document and no way to check.
  const { text } = await get(`certificates/${id.first}/document`, 'reader');
  assert.match(text, /CANCELLED/);
});

test('particulars are escaped, because a school types them', async () => {
  /*
   * particulars is jsonb and goes into markup. A child's name with an
   * ampersand is ordinary; a value pasted from a web page is how a script
   * tag gets there.
   */
  const issued = await issue({
    particulars: { purpose: '<script>alert(1)</script>', note: 'Fees & dues cleared' },
  });
  const { text } = await get(`certificates/${issued.body.id}/document`, 'reader');

  assert.ok(!text.includes('<script>alert(1)</script>'), 'a script tag reached the document');
  assert.match(text, /&lt;script&gt;/);
  // And the student's own name, which genuinely contains an ampersand.
  assert.match(text, /Aarav &amp; Sons Sharma/);
});

test('the particulars keys are set as words, not as identifiers', async () => {
  const issued = await issue({ particulars: { dateOfLeaving: '2026-03-31' } });
  const { text } = await get(`certificates/${issued.body.id}/document`, 'reader');
  assert.match(text, /Date of leaving/);
});

test('asking for a PDF says why it cannot, rather than pretending', async () => {
  /*
   * This image ships no browser: Chromium is about 400MB on top of a 449MB
   * image and a second process competing for the task's 512MB. The answer
   * is a 501 with a sentence, not an HTML file with a .pdf name on it.
   */
  const issued = await issue();
  const { status, body } = await get(`certificates/${issued.body.id}/document?format=pdf`, 'reader');

  assert.equal(status, 501);
  assert.match(body.message, /render service/);
});

// ------------------------------------------------------------ permission

test('issuing needs write; reading the register needs only read', async () => {
  const refused = await post('certificates', 'reader', {
    studentId: id.student,
    typeId: id.type,
    period: '2026-27',
  });
  assert.equal(refused.status, 403);

  assert.equal((await get('certificates', 'reader')).status, 200);
});

test('no token reaches none of it', async () => {
  assert.equal((await get('certificates', null)).status, 401);
  assert.equal((await get(`certificates/${id.first}/document`, null)).status, 401);
});

// ------------------------------------------------------------------ reach

/*
 * S2-API-13. A certificate states facts about a child, so it is reached as
 * the child is: a class teacher who may write records issues, cancels and
 * reads the certificates of their own sections, and nobody else's. Out of
 * reach is the guard's 403, word for word the same for a child in another
 * section, a child at another school and an id that names nobody.
 */

const refusal = (response) => ({ status: response.status, body: response.body });
const auditCount = async (action) =>
  (
    await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE action = $1', [action])
  ).rows[0].n;
const certificatesOf = async (studentId) =>
  (
    await owner.query('SELECT count(*)::int AS n FROM certificate WHERE student_id = $1', [
      studentId,
    ])
  ).rows[0].n;

test('reach: the school-wide clerk issues for a child in each section', async () => {
  const asha = await issue({ studentId: id.asha });
  const diya = await issue({ studentId: id.diya });
  assert.equal(asha.status, 201, asha.text);
  assert.equal(diya.status, 201, diya.text);
  id.ashaCert = asha.body.id;
  id.diyaCert = diya.body.id;
});

test('a class teacher cannot issue a certificate for a child outside their sections', async () => {
  const issuedBefore = await auditCount('certificate.issued');
  const diyaBefore = await certificatesOf(id.diya);
  const { body: types } = await get('certificates/types', 'reader');
  const nextBefore = types.find((t) => t.key === 'transfer').series[0].nextNumber;

  const asked = (studentId) =>
    post('certificates', 'sectionclerk', { studentId, typeId: id.type, period: '2026-27' });

  const elsewhere = refusal(await asked(id.diya));
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.body.message, 'Not permitted for this student.');
  // Another school's child and a child who does not exist get the same
  // answer, so the refusal cannot be used to ask who attends.
  assert.deepEqual(refusal(await asked(id.rivalStudent)), elsewhere);
  assert.deepEqual(refusal(await asked(randomUUID())), elsewhere);
  // Unplaced Aarav is in nobody's section, including theirs.
  assert.deepEqual(refusal(await asked(id.student)), elsewhere);

  // Nothing written, nothing audited, no number spent.
  assert.equal(await certificatesOf(id.diya), diyaBefore);
  assert.equal(await auditCount('certificate.issued'), issuedBefore);
  const { body: after } = await get('certificates/types', 'reader');
  assert.equal(after.find((t) => t.key === 'transfer').series[0].nextNumber, nextBefore);
});

test('the same class teacher issues for their own section', async () => {
  const { status, body } = await post('certificates', 'sectionclerk', {
    studentId: id.asha,
    typeId: id.type,
    period: '2026-27',
  });
  assert.equal(status, 201);
  assert.equal(body.studentId, id.asha);
  id.ashaSecond = body.id;
});

test('a class teacher’s register lists only their own sections’ certificates', async () => {
  const { status, body } = await get('certificates', 'sectionclerk');
  assert.equal(status, 200);
  assert.deepEqual([...new Set(body.map((c) => c.studentId))], [id.asha]);
  assert.ok(body.some((c) => c.id === id.ashaCert));
  assert.ok(!body.some((c) => c.id === id.diyaCert), 'another section’s certificate was listed');

  // Naming a child is checked, not filtered to nothing: the same 403 for
  // another section, another school and nobody at all.
  const elsewhere = refusal(await get(`certificates?studentId=${id.diya}`, 'sectionclerk'));
  assert.equal(elsewhere.status, 403);
  assert.deepEqual(
    refusal(await get(`certificates?studentId=${id.rivalStudent}`, 'sectionclerk')),
    elsewhere,
  );
  assert.deepEqual(
    refusal(await get(`certificates?studentId=${randomUUID()}`, 'sectionclerk')),
    elsewhere,
  );

  const own = await get(`certificates?studentId=${id.asha}`, 'sectionclerk');
  assert.equal(own.status, 200);
  assert.ok(own.body.length >= 2);
  assert.ok(own.body.every((c) => c.studentId === id.asha));
});

test('a parent’s register is their own child’s', async () => {
  const { status, body } = await get('certificates', 'parent');
  assert.equal(status, 200);
  assert.deepEqual([...new Set(body.map((c) => c.studentId))], [id.diya]);
  assert.equal((await get(`certificates?studentId=${id.asha}`, 'parent')).status, 403);
});

test('a class teacher cannot cancel a certificate outside their sections', async () => {
  const cancelledBefore = await auditCount('certificate.cancelled');

  const asked = (certificateId) =>
    post(`certificates/${certificateId}/cancel`, 'sectionclerk', { reason: 'Not mine to cancel' });

  const elsewhere = refusal(await asked(id.diyaCert));
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.body.message, 'Not permitted for this student.');
  assert.deepEqual(refusal(await asked(id.rivalCertificate)), elsewhere);
  assert.deepEqual(refusal(await asked(randomUUID())), elsewhere);

  const { rows } = await owner.query(
    'SELECT cancelled_at, cancelled_reason FROM certificate WHERE id = ANY($1::uuid[])',
    [[id.diyaCert, id.rivalCertificate]],
  );
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.cancelled_at, null);
    assert.equal(row.cancelled_reason, null);
  }
  assert.equal(await auditCount('certificate.cancelled'), cancelledBefore);
});

test('the same class teacher cancels one of their own section’s', async () => {
  const { status, body } = await post(`certificates/${id.ashaSecond}/cancel`, 'sectionclerk', {
    reason: 'Wrong purpose',
  });
  assert.equal(status, 201);
  assert.equal(body.cancelled, true);
});

test('a class teacher cannot read the document of a certificate outside their sections', async () => {
  const diya = await get(`certificates/${id.diyaCert}/document`, 'sectionclerk');
  assert.equal(diya.status, 403);
  assert.ok(!diya.text.includes('Diya Nair'), 'the refusal carried the document');
  assert.equal(diya.body.message, 'Not permitted for this student.');
  assert.deepEqual(
    refusal(await get(`certificates/${id.rivalCertificate}/document`, 'sectionclerk')),
    refusal(diya),
  );
  assert.deepEqual(
    refusal(await get(`certificates/${randomUUID()}/document`, 'sectionclerk')),
    refusal(diya),
  );

  const own = await get(`certificates/${id.ashaCert}/document`, 'sectionclerk');
  assert.equal(own.status, 200);
  assert.match(own.text, /Asha Menon/);
});

test('a school-wide role reaches every section’s certificates, and no other school’s', async () => {
  const { body } = await get('certificates', 'reader');
  const listed = new Set(body.map((c) => c.id));
  for (const certificate of [id.ashaCert, id.diyaCert, id.first]) {
    assert.ok(listed.has(certificate), 'a certificate in the school was missing');
  }
  assert.ok(!listed.has(id.rivalCertificate));

  assert.equal((await get(`certificates/${id.diyaCert}/document`, 'reader')).status, 200);
  assert.equal((await get(`certificates?studentId=${id.diya}`, 'reader')).status, 200);

  // Another school's certificate is out of reach for the principal too.
  const rival = await get(`certificates/${id.rivalCertificate}/document`, 'reader');
  assert.equal(rival.status, 403);
  assert.ok(!rival.text.includes('Rival Child'));
  const cancel = await post(`certificates/${id.rivalCertificate}/cancel`, 'clerk', {
    reason: 'Not ours',
  });
  assert.equal(cancel.status, 403);

  const diyaCancel = await post(`certificates/${id.diyaCert}/cancel`, 'clerk', {
    reason: 'Reissued',
  });
  assert.equal(diyaCancel.status, 201);
});

test('a certificate id that is not a uuid is a 400, not a 500', async () => {
  assert.equal((await get('certificates/not-a-uuid/document', 'sectionclerk')).status, 400);
  assert.equal((await get('certificates?studentId=not-a-uuid', 'sectionclerk')).status, 400);
});

// ------------------------------------------------------------ replacements

/*
 * S2-API-20. A replacement names the certificate it replaces. That has to be
 * the same child's - a reissue for Asha cannot retire Diya's transfer
 * certificate - and one the caller reaches, or a class teacher could mark
 * another section's certificate superseded by issuing one of their own.
 */

const certificateRows = async () =>
  (await owner.query('SELECT count(*)::int AS n FROM certificate')).rows[0].n;

test('a replacement cannot replace a certificate out of reach', async () => {
  const before = {
    certificates: await certificateRows(),
    issued: await auditCount('certificate.issued'),
  };

  const asked = (supersedesId) =>
    post('certificates', 'sectionclerk', {
      studentId: id.asha,
      typeId: id.type,
      period: '2026-27',
      supersedesId,
    });

  // Another section's certificate, another school's and one that names
  // nothing: the guard's 403, word for word the same for all three.
  const elsewhere = refusal(await asked(id.diyaCert));
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.body.message, 'Not permitted for this student.');
  assert.deepEqual(refusal(await asked(id.rivalCertificate)), elsewhere);
  assert.deepEqual(refusal(await asked(randomUUID())), elsewhere);

  assert.equal(await certificateRows(), before.certificates, 'a refusal writes nothing');
  assert.equal(await auditCount('certificate.issued'), before.issued, 'and audits nothing');

  // And the school-wide clerk, who reaches every section, still not another school's.
  const rival = await issue({ studentId: id.asha, supersedesId: id.rivalCertificate });
  assert.deepEqual(refusal(rival), elsewhere);
});

test('a replacement replaces the same student’s certificate, not another’s', async () => {
  const before = {
    certificates: await certificateRows(),
    issued: await auditCount('certificate.issued'),
  };

  // The clerk reaches both children, so this is past the guard - and refused
  // for what it says, not for whom it names.
  const { status, body } = await issue({ studentId: id.asha, supersedesId: id.diyaCert });
  assert.equal(status, 422, JSON.stringify(body));
  assert.match(body.message, /same student/);

  assert.equal(await certificateRows(), before.certificates, 'a refusal writes nothing');
  assert.equal(await auditCount('certificate.issued'), before.issued, 'and audits nothing');
});

test('a replacement for the same child is issued and says what it replaces', async () => {
  for (const who of ['clerk', 'sectionclerk']) {
    const { status, body } = await post('certificates', who, {
      studentId: id.asha,
      typeId: id.type,
      period: '2026-27',
      supersedesId: id.ashaCert,
    });
    assert.equal(status, 201, JSON.stringify(body));
    const { rows } = await owner.query('SELECT supersedes_id FROM certificate WHERE id = $1', [
      body.id,
    ]);
    assert.equal(rows[0].supersedes_id, id.ashaCert);
  }
});

test('a supersedesId that is not a uuid is a 400', async () => {
  const { status } = await issue({ studentId: id.asha, supersedesId: 'not-a-uuid' });
  assert.equal(status, 400);
});
