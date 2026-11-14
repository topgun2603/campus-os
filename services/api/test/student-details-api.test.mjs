import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The whole child on a student record (S4-API-97): address and contact,
 * health basics, government identifiers and background - over HTTP, against
 * the real application.
 *
 * The masks here are read from authz/default-matrix.json rather than written
 * out, so these tests prove the preset a school actually gets: a class
 * teacher reads the child, the last four of the Aadhaar and nothing of their
 * health; a principal reads it all.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = JSON.parse(readFileSync(join(HERE, '..', '..', '..', 'authz', 'default-matrix.json'), 'utf8'));
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_student_details_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

/*
 * Aadhaar numbers that pass the Verhoeff check, worked out with an
 * implementation built from the dihedral group rather than the tables the
 * code under test uses. VALID's last four are 2346.
 */
const VALID_AADHAAR = '234123412346';
const OTHER_AADHAAR = '499118665246';
// VALID with its last two digits swapped: the error Verhoeff exists to catch.
const TRANSPOSED_AADHAAR = '234123412364';

let owner;
let app;
let base;
let school;
let rival;
const saved = {};
const token = {};

const maskOf = (role) => MATRIX.field_masks[role]?.student_records ?? null;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  for (const name of ['DATABASE_URL', 'NODE_ENV', 'UPLOADS_BUCKET']) saved[name] = process.env[name];
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  delete process.env.UPLOADS_BUCKET;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  school = await buildSchool(auth);
  rival = await buildRival();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'tutor', 'parent']) {
    token[who] = await signIn(`${who}@details.example`, 'details-school');
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email, tenantSlug) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function buildSchool(auth) {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('details-school', 'Details School') RETURNING id",
  );
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'AN', 'Anna Nagar Campus') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  const c = await owner.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 6', 6) RETURNING id",
    [tenantId, branchId],
  );

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, `${key}@details.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    teacher: await user('teacher'),
    // A writer under the class teacher's mask: the only combination that can
    // prove a write to a masked field is refused, since a reader never gets
    // past the guard to try.
    tutor: await user('tutor'),
    parent: await user('parent'),
  };

  const s = await owner.query(
    'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [tenantId, c.rows[0].id, 'A', people.teacher],
  );
  const sectionId = s.rows[0].id;

  const role = async (key) =>
    (
      await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
        tenantId,
        key,
      ])
    ).rows[0].id;
  const cell = (roleId, level, mask) =>
    owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, 'student_records', $3, $4)",
      [tenantId, roleId, level, mask],
    );
  const grant = (userId, roleId, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, scope ? branchId : null, scope],
    );

  const roles = {
    principal: await role('principal'),
    class_teacher: await role('class_teacher'),
    form_tutor: await role('form_tutor'),
    parent: await role('parent'),
  };
  await cell(roles.principal, 'W', maskOf('principal'));
  await cell(roles.class_teacher, 'R', maskOf('class_teacher'));
  await cell(roles.form_tutor, 'W', maskOf('class_teacher'));
  await cell(roles.parent, 'R', maskOf('parent'));

  await grant(people.principal, roles.principal, null);
  await grant(people.teacher, roles.class_teacher, { own_sections: true });
  await grant(people.tutor, roles.form_tutor, null);
  await grant(people.parent, roles.parent, { own_children: true });

  return { tenantId, branchId, sectionId, people };
}

async function buildRival() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('details-rival', 'Details Rival') RETURNING id",
  );
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, aadhaar, city, allergies)
     VALUES ($1, $2, 'RIV-0001', 'Their Child', $3, 'Madurai', 'Dust') RETURNING id`,
    [tenantId, b.rows[0].id, OTHER_AADHAAR],
  );
  return { tenantId, student: s.rows[0].id };
}

const send = async (who, method, path, body) => {
  const response = await fetch(`${base}/v1/students${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const auditFor = async (entityId) =>
  (
    await owner.query(
      'SELECT action, before, after FROM audit_event WHERE entity_id = $1 ORDER BY occurred_at',
      [entityId],
    )
  ).rows;

const rollCount = async () => (await owner.query('SELECT count(*)::int AS n FROM student')).rows[0].n;

const FULL = {
  addressLine: '14, 2nd Cross Street',
  city: 'Chennai',
  state: 'Tamil Nadu',
  pinCode: '600 040',
  emergencyContactName: 'Lakshmi Menon',
  emergencyContactPhone: '098400-12345',
  bloodGroup: 'o_pos',
  allergies: 'Peanuts; carries an EpiPen',
  aadhaar: '2341 2341 2346',
  apaarId: '1234-5678-9012',
  pen: '21234567890',
  rollNumber: '14',
  religion: 'Hindu',
  socialCategory: 'OBC',
  motherTongue: 'Tamil',
  nationality: 'Indian',
  previousSchool: 'St. Mary’s Primary School, Madurai',
};

let childId;

// ------------------------------------------------------------- round trip

test('a principal admits a child with every detail, and reads each one back as stored', async () => {
  const { status, body } = await send('principal', 'POST', '', {
    branchId: school.branchId,
    sectionId: school.sectionId,
    admissionNo: 'DET-0001',
    fullName: 'Meera Krishnan',
    dateOfBirth: '2015-03-09',
    gender: 'female',
    ...FULL,
  });
  assert.equal(status, 201, JSON.stringify(body));
  childId = body.id;

  // Normalised to one shape, whatever it was typed as.
  assert.equal(body.pinCode, '600040');
  assert.equal(body.emergencyContactPhone, '+919840012345');
  assert.equal(body.aadhaar, VALID_AADHAAR);
  assert.equal(body.apaarId, '123456789012');

  for (const key of [
    'addressLine', 'city', 'state', 'emergencyContactName', 'bloodGroup', 'allergies', 'pen',
    'rollNumber', 'religion', 'socialCategory', 'motherTongue', 'nationality', 'previousSchool',
  ]) {
    assert.equal(body[key], FULL[key], key);
  }
  assert.equal(body.dateOfBirth, '2015-03-09');
  assert.equal(body.gender, 'female');
  assert.equal(body.branchId, school.branchId);
  assert.equal(body.campusName, 'Anna Nagar Campus');
  assert.match(body.enrolledOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(body.withheldFields, []);

  const read = await send('principal', 'GET', `/${childId}`);
  assert.equal(read.status, 200);
  assert.deepEqual(read.body, body);
});

test('admitting writes one audit row that names the details given and copies none of them', async () => {
  const events = await auditFor(childId);
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'student.created');
  assert.ok(events[0].after.details.includes('aadhaar'));
  assert.ok(events[0].after.details.includes('allergies'));
  const text = JSON.stringify(events[0]);
  assert.ok(!text.includes('2346'), 'no Aadhaar digits in the trail');
  assert.ok(!text.includes('Peanuts'), 'no allergy in the trail');
  assert.ok(!text.includes('Cross Street'), 'no address in the trail');
});

test('a child admitted with none of the details reads back nulls, not absences', async () => {
  const { status, body } = await send('principal', 'POST', '', {
    branchId: school.branchId,
    admissionNo: 'DET-0002',
    fullName: 'Arjun Das',
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.aadhaar, null);
  assert.equal(body.bloodGroup, null);
  assert.equal(body.city, null);
  assert.equal(body.dateOfBirth, null);
});

// -------------------------------------------------------------------- masks

test('the preset class teacher mask hides health and Aadhaar, as it hides the medical note', () => {
  // Every role the matrix denies the medical note to is denied these too.
  for (const [role, modules] of Object.entries(MATRIX.field_masks)) {
    const deny = modules?.student_records?.deny;
    if (!deny?.includes('medical_notes')) continue;
    for (const field of ['blood_group', 'allergies', 'aadhaar']) {
      assert.ok(deny.includes(field), `${role} must deny ${field}`);
    }
  }
  assert.ok(maskOf('class_teacher').deny.includes('aadhaar'));
});

test('a class teacher sees the child, the last four of the Aadhaar, and nothing of their health', async () => {
  const { status, body } = await send('teacher', 'GET', `/${childId}`);
  assert.equal(status, 200, JSON.stringify(body));

  assert.equal(body.aadhaar, 'XXXX-XXXX-2346');
  assert.ok(!('bloodGroup' in body));
  assert.ok(!('allergies' in body));
  assert.ok(!('medicalNotes' in body));
  // What is not sensitive is not masked.
  assert.equal(body.city, 'Chennai');
  assert.equal(body.emergencyContactPhone, '+919840012345');
  assert.equal(body.apaarId, '123456789012');
  assert.deepEqual(
    [...body.withheldFields].sort(),
    ['aadhaar', 'allergies', 'bloodGroup', 'counsellorNotes', 'medicalNotes'],
  );
  // The full number is nowhere in the response.
  assert.ok(!JSON.stringify(body).includes(VALID_AADHAAR));
});

test('a masked reader of a child with no Aadhaar gets null, not a mask of nothing', async () => {
  const none = await send('principal', 'POST', '', {
    branchId: school.branchId,
    sectionId: school.sectionId,
    admissionNo: 'DET-0003',
    fullName: 'Kiran Pillai',
  });
  const { body } = await send('teacher', 'GET', `/${none.body.id}`);
  assert.equal(body.aadhaar, null);
  assert.ok(body.withheldFields.includes('aadhaar'));
});

test('the list withholds the same fields from a class teacher', async () => {
  const response = await fetch(`${base}/v1/students?q=Meera`, {
    headers: { authorization: `Bearer ${token.teacher}` },
  });
  const body = await response.json();
  assert.ok(body.withheldFields.includes('aadhaar'));
  assert.ok(body.withheldFields.includes('bloodGroup'));
  // A roster row carries no identifiers at all.
  assert.ok(!('aadhaar' in body.items[0]));
});

test('a parent sees their own child whole, as they see the medical note', async () => {
  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [school.tenantId, childId, school.people.parent],
  );
  const { status, body } = await send('parent', 'GET', `/${childId}`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.aadhaar, VALID_AADHAAR);
  assert.equal(body.allergies, FULL.allergies);
  assert.deepEqual(body.withheldFields, ['counsellorNotes']);
});

// ---------------------------------------------------------------- amending

test('an amendment changes what it names, clears what it sets to null, and leaves the rest', async () => {
  const { status, body } = await send('principal', 'PATCH', `/${childId}`, {
    city: 'Coimbatore',
    allergies: null,
    rollNumber: '',
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.city, 'Coimbatore');
  assert.equal(body.allergies, null);
  assert.equal(body.rollNumber, null);
  // Not in the request, so untouched.
  assert.equal(body.aadhaar, VALID_AADHAAR);
  assert.equal(body.bloodGroup, 'o_pos');
  assert.equal(body.pinCode, '600040');
});

test('the amendment is audited by field name, without the values', async () => {
  const events = await auditFor(childId);
  const last = events[events.length - 1];
  assert.equal(last.action, 'student.amended');
  assert.deepEqual([...last.after.details].sort(), ['allergies', 'city', 'rollNumber']);
  assert.ok(!JSON.stringify(last).includes('Coimbatore'));
});

test('a writer under the class teacher mask may not write Aadhaar or health', async () => {
  for (const body of [{ aadhaar: OTHER_AADHAAR }, { bloodGroup: 'a_neg' }, { allergies: null }]) {
    const { status, body: answer } = await send('tutor', 'PATCH', `/${childId}`, body);
    assert.equal(status, 403, JSON.stringify(body));
    assert.match(answer.message, new RegExp(Object.keys(body)[0]));
  }
  const { rows } = await owner.query('SELECT aadhaar, blood_group FROM student WHERE id = $1', [childId]);
  assert.equal(rows[0].aadhaar, VALID_AADHAAR);
  assert.equal(rows[0].blood_group, 'o_pos');
});

test('the same writer may write the fields its mask does not hide, and reads the Aadhaar masked', async () => {
  const { status, body } = await send('tutor', 'PATCH', `/${childId}`, { motherTongue: 'Malayalam' });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.motherTongue, 'Malayalam');
  assert.equal(body.aadhaar, 'XXXX-XXXX-2346');
});

test('a masked writer may not admit a child with an Aadhaar either', async () => {
  const before = await rollCount();
  const { status } = await send('tutor', 'POST', '', {
    branchId: school.branchId,
    sectionId: school.sectionId,
    admissionNo: 'DET-0009',
    fullName: 'Refused At The Door',
    aadhaar: OTHER_AADHAAR,
  });
  assert.equal(status, 403);
  assert.equal(await rollCount(), before);
});

// --------------------------------------------------------------- validation

for (const [what, body, pattern] of [
  ['a PIN of five digits', { pinCode: '60004' }, /PIN/],
  ['a PIN starting with 0', { pinCode: '060040' }, /PIN/],
  ['an Aadhaar whose check digit does not match', { aadhaar: TRANSPOSED_AADHAAR }, /Aadhaar/],
  ['an Aadhaar of eleven digits', { aadhaar: '23412341234' }, /Aadhaar/],
  ['an Aadhaar starting with 1', { aadhaar: '123412341234' }, /Aadhaar/],
  ['an APAAR ID of eleven digits', { apaarId: '12345678901' }, /APAAR/],
  ['a phone that is not one', { emergencyContactPhone: '12345' }, /phone/],
  ['a social category UDISE+ does not have', { socialCategory: 'Other' }, /socialCategory/],
]) {
  test(`${what} is refused, and nothing is written`, async () => {
    const before = await rollCount();
    const admitted = await send('principal', 'POST', '', {
      branchId: school.branchId,
      admissionNo: `BAD-${randomUUID().slice(0, 8)}`,
      fullName: 'Refused',
      ...body,
    });
    assert.equal(admitted.status, 400, JSON.stringify(admitted.body));
    assert.match(JSON.stringify(admitted.body.message), pattern);
    assert.equal(await rollCount(), before);

    const amended = await send('principal', 'PATCH', `/${childId}`, body);
    assert.equal(amended.status, 400);
  });
}

test('the database holds the shape even for a writer that skips the API', async () => {
  await assert.rejects(
    owner.query('UPDATE student SET aadhaar = $2 WHERE id = $1', [childId, '12345']),
    /student_aadhaar_shape/,
  );
  await assert.rejects(
    owner.query('UPDATE student SET pin_code = $2 WHERE id = $1', [childId, '060040']),
    /student_pin_code_shape/,
  );
});

// ---------------------------------------------------------- another school

test("another school's child is not there to read, by the API or by the database", async () => {
  const read = await send('principal', 'GET', `/${rival.student}`);
  assert.equal(read.status, 403);
  // Identical to an id that names nobody, so it confirms nothing.
  assert.deepEqual((await send('principal', 'GET', `/${randomUUID()}`)).body, read.body);

  // And under row level security, as this school, the rival's row is not
  // there at all - not even its Aadhaar by value.
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenantId]);
    const { rows } = await client.query(
      'SELECT id FROM student WHERE id = $1 OR aadhaar = $2 OR city = $3',
      [rival.student, OTHER_AADHAAR, 'Madurai'],
    );
    assert.equal(rows.length, 0);
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});
