import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pg from 'pg';
import sharp from 'sharp';
import { migrate } from '@campus-os/migrate';

/**
 * The full staff record over HTTP (S4-API-77, S4-API-78): the profile fields,
 * designation and department held to the school's Settings lists, and a
 * photograph and certificates kept in the file store and read back through the
 * API. Most of it is about refusals - a value not in the list, a PAN of the
 * wrong shape, a file that is not what it says, a caller who may only read, a
 * record at another school - because those are what a form has to explain.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_staff_prof_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let storage;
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

  storage = await mkdtemp(join(tmpdir(), 'staff-files-'));
  process.env.STORAGE_DIR = storage;
  delete process.env.UPLOADS_BUCKET;
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['bursar', 'hod', 'other']) token[who] = await signIn(who);
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
  if (storage) await rm(storage, { recursive: true, force: true });
});

async function signIn(who) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      tenantSlug: who === 'other' ? 'prof-other' : 'prof-school',
      email: `${who}@prof.example`,
      password: PASSWORD,
    }),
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
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body, headers: response.headers };
};
const get = (p, w) => call('GET', p, w);
const post = (p, w, b) => call('POST', p, w, b ?? {});
const patch = (p, w, b) => call('PATCH', p, w, b);
const del = (p, w) => call('DELETE', p, w);

/** A multipart upload: one file under `field`, with any other fields. */
async function upload(path, who, field, bytes, name, type, fields = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append(field, new Blob([bytes], { type }), name);
  const response = await fetch(`${base}/v1/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token[who]}` },
    body: form,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'latin1');
const photo = () =>
  sharp({ create: { width: 800, height: 1000, channels: 3, background: '#88aacc' } })
    .jpeg()
    .withMetadata({ exif: { IFD0: { Artist: 'Home GPS here' } } })
    .toBuffer();

async function buildSchool() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const { SettingsService } = await import('../dist/settings/settings.service.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const school = async (slug) => {
    const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
    const b = await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [
      t.rows[0].id,
    ]);
    return { tenant: t.rows[0].id, branch: b.rows[0].id };
  };
  const mine = await school('prof-school');
  const other = await school('prof-other');
  id.tenant = mine.tenant;
  id.branch = mine.branch;

  // The school's Settings lists, as a school opened today has them.
  await new SettingsService(new DatabaseService()).installDefaults(mine.tenant);

  const person = async (tenant, who, module, level) => {
    const u = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenant, who, `${who}@prof.example`],
    );
    await auth.setPassword(tenant, u.rows[0].id, PASSWORD);
    const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenant, who]);
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [tenant, r.rows[0].id, module, level],
    );
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [tenant, u.rows[0].id, r.rows[0].id],
    );
  };
  await person(mine.tenant, 'bursar', 'staff_hr_payroll', 'A');
  await person(mine.tenant, 'hod', 'staff_hr_payroll', 'R');
  await person(other.tenant, 'other', 'staff_hr_payroll', 'A');
}

// ----------------------------------------------------------- the lists

test('the form’s lists come from the school’s Settings, for anyone who reads the register', async () => {
  const { status, body } = await get('staff/form-options', 'hod');
  assert.equal(status, 200);
  assert.ok(body.designations.some((o) => o.label === 'Post Graduate Teacher (PGT)'));
  assert.ok(body.departments.some((o) => o.label === 'Mathematics'));
  assert.ok(body.employmentTypes.some((o) => o.label === 'Permanent'));
  assert.ok(body.documentTypes.some((o) => o.label === 'B.Ed. certificate'));
  assert.ok(body.genders.length >= 3 && body.bloodGroups.length === 8);

  // A department retired in Settings is no longer offered.
  await owner.query(
    `UPDATE lookup_option o SET active = false FROM lookup_list l
      WHERE l.id = o.list_id AND l.tenant_id = $1 AND l.key = 'staff_department' AND o.value = 'arts'`,
    [id.tenant],
  );
  const after = await get('staff/form-options', 'hod');
  assert.ok(!after.body.departments.some((o) => o.label === 'Arts'));
});

// ------------------------------------------------------ the profile

test('a member of staff is added with the whole record, listed values stored as the school spells them', async () => {
  const { status, body } = await post('staff', 'bursar', {
    branchId: id.branch,
    employeeNo: 'T-101',
    fullName: 'Meera Iyer',
    joinedOn: '2019-06-01',
    designation: 'post graduate teacher (pgt)',
    department: 'mathematics',
    employmentType: 'Permanent',
    gender: 'Female',
    bloodGroup: 'o_pos',
    dateOfBirth: '1988-04-12',
    fatherOrSpouseName: 'R. Iyer',
    address: '12 Lake Road, Chennai',
    altPhone: '+919800000001',
    emergencyName: 'R. Iyer',
    emergencyPhone: '+919800000002',
    qualification: 'M.Sc., B.Ed.',
    specialization: 'Mathematics',
    experienceYears: 6.5,
    pan: 'abcde1234f',
    aadhaarLast4: '1234 5678 9012',
    uan: '100200300400',
  });
  assert.equal(status, 201, JSON.stringify(body));
  id.meera = body.id;

  const one = (await get(`staff/${id.meera}`, 'hod')).body;
  assert.equal(one.designation, 'Post Graduate Teacher (PGT)');
  assert.equal(one.department, 'Mathematics');
  assert.equal(one.gender, 'female', 'a value list stores the value');
  assert.equal(one.pan, 'ABCDE1234F');
  assert.equal(one.aadhaarLast4, '9012', 'only the last four of the twelve are kept');
  assert.equal(one.experienceYears, 6.5);
  assert.equal(one.dateOfBirth, '1988-04-12');
  assert.equal(one.hasPhoto, false);

  const { rows } = await owner.query('SELECT aadhaar_last4 FROM staff WHERE id = $1', [id.meera]);
  assert.equal(rows[0].aadhaar_last4, '9012');
  const stored = await owner.query("SELECT count(*)::int AS c FROM staff WHERE aadhaar_last4 LIKE '%5678%'");
  assert.equal(stored.rows[0].c, 0, 'the middle of the number is nowhere');
});

test('a designation or department not in Settings is refused, naming the list', async () => {
  const designation = await post('staff', 'bursar', {
    branchId: id.branch,
    employeeNo: 'T-102',
    fullName: 'Ravi',
    joinedOn: '2020-06-01',
    designation: 'Chief Wizard',
  });
  assert.equal(designation.status, 422);
  assert.match(designation.body.message, /Chief Wizard is not in Settings → Staff designation/);

  const department = await patch(`staff/${id.meera}`, 'bursar', { department: 'Arts' });
  assert.equal(department.status, 422, 'a retired option is not offered and not accepted');
  assert.match(department.body.message, /Settings → Department/);
  assert.equal(
    (await owner.query('SELECT count(*)::int AS c FROM staff WHERE employee_no = $1', ['T-102'])).rows[0].c,
    0,
  );
});

test('the shapes are held: PAN, Aadhaar, UAN, experience, and a birth before joining', async () => {
  const bad = async (body) => (await patch(`staff/${id.meera}`, 'bursar', body)).status;
  assert.equal(await bad({ pan: 'ABC123' }), 400);
  assert.equal(await bad({ aadhaarLast4: '12345' }), 400);
  assert.equal(await bad({ uan: '12' }), 400);
  assert.equal(await bad({ experienceYears: 70 }), 400);
  const born = await patch(`staff/${id.meera}`, 'bursar', { dateOfBirth: '2021-01-01' });
  assert.equal(born.status, 422);
  assert.match(born.body.message, /date of birth comes before/);
});

test('an edit changes what was sent, clears with empty, and audits which fields - not their values', async () => {
  const edited = await patch(`staff/${id.meera}`, 'bursar', { address: '', qualification: 'M.Sc., B.Ed., M.Phil.' });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  assert.equal(edited.body.address, null);
  assert.equal(edited.body.qualification, 'M.Sc., B.Ed., M.Phil.');
  assert.equal(edited.body.pan, 'ABCDE1234F', 'untouched');

  const { rows } = await owner.query(
    `SELECT after FROM audit_event WHERE entity_id = $1 AND action = 'staff.updated' ORDER BY occurred_at DESC LIMIT 1`,
    [id.meera],
  );
  assert.deepEqual(rows[0].after.changed.sort(), ['address', 'qualification']);
  assert.ok(!JSON.stringify(rows[0].after).includes('ABCDE1234F'));

  const refused = await patch(`staff/${id.meera}`, 'hod', { address: 'x' });
  assert.equal(refused.status, 403, 'reading the register is not editing it');
});

// ------------------------------------------------------ the photograph

test('a photograph is stored square, without its metadata, and read back through the API', async () => {
  const sent = await upload(`staff/${id.meera}/photo`, 'bursar', 'photo', await photo(), 'me.jpg', 'image/jpeg');
  assert.equal(sent.status, 204, JSON.stringify(sent.body));
  assert.equal((await get(`staff/${id.meera}`, 'hod')).body.hasPhoto, true);

  const response = await fetch(`${base}/v1/staff/${id.meera}/photo`, { headers: { authorization: `Bearer ${token.hod}` } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.match(response.headers.get('cache-control'), /private/);
  const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  assert.equal(meta.width, 600);
  assert.equal(meta.height, 600);
  assert.equal(meta.exif, undefined, 'EXIF is gone');
});

test('a file that only claims to be a photograph is refused, and a reader cannot upload', async () => {
  const lie = await upload(`staff/${id.meera}/photo`, 'bursar', 'photo', Buffer.from('<html>x</html>'), 'a.jpg', 'image/jpeg');
  assert.equal(lie.status, 415);
  const reader = await upload(`staff/${id.meera}/photo`, 'hod', 'photo', await photo(), 'a.jpg', 'image/jpeg');
  assert.equal(reader.status, 403);
});

// ------------------------------------------------------ the documents

test('certificates upload as PDF or photo, list in order, and preview inline in a sandbox', async () => {
  const pdf = await upload(`staff/${id.meera}/documents`, 'bursar', 'file', PDF, 'B.Ed cert.pdf', 'application/pdf', {
    docType: 'b.ed. certificate',
    title: 'B.Ed., Madras University, 2012',
  });
  assert.equal(pdf.status, 201, JSON.stringify(pdf.body));
  assert.equal(pdf.body.length, 1);
  assert.equal(pdf.body[0].docType, 'B.Ed. certificate');
  assert.equal(pdf.body[0].kind, 'pdf');
  assert.equal(pdf.body[0].fileName, 'B.Ed cert.pdf');

  const scan = await upload(`staff/${id.meera}/documents`, 'bursar', 'file', await photo(), 'degree.jpg', 'image/jpeg', {
    docType: 'Degree certificate',
  });
  assert.equal(scan.status, 201);
  assert.equal(scan.body[1].title, 'Degree certificate', 'the title defaults to the type');
  id.pdf = pdf.body[0].id;

  const file = await fetch(`${base}/v1/staff/${id.meera}/documents/${id.pdf}/file`, {
    headers: { authorization: `Bearer ${token.hod}` },
  });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.match(file.headers.get('content-disposition'), /^inline/);
  assert.match(file.headers.get('content-security-policy'), /sandbox/);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), PDF);
});

test('a document of a type not in Settings, or not a PDF or photo, is refused and nothing is kept', async () => {
  const before = (await owner.query('SELECT count(*)::int AS c FROM staff_document')).rows[0].c;
  const type = await upload(`staff/${id.meera}/documents`, 'bursar', 'file', PDF, 'x.pdf', 'application/pdf', {
    docType: 'Horoscope',
  });
  assert.equal(type.status, 422);
  const html = await upload(`staff/${id.meera}/documents`, 'bursar', 'file', Buffer.from('<script>1</script>'), 'x.pdf', 'application/pdf', {
    docType: 'Other',
  });
  assert.equal(html.status, 415);
  assert.equal((await owner.query('SELECT count(*)::int AS c FROM staff_document')).rows[0].c, before);
});

test('another school reaches neither the photograph nor the documents', async () => {
  for (const path of [`staff/${id.meera}/photo`, `staff/${id.meera}/documents`, `staff/${id.meera}/documents/${id.pdf}/file`]) {
    const { status } = await get(path, 'other');
    assert.equal(status, 403, path);
  }
  const upload403 = await upload(`staff/${id.meera}/documents`, 'other', 'file', PDF, 'x.pdf', 'application/pdf', {
    docType: 'Other',
  });
  assert.equal(upload403.status, 403);
  const rls = await owner.query('SELECT count(*)::int AS c FROM staff_document WHERE tenant_id <> $1', [id.tenant]);
  assert.equal(rls.rows[0].c, 0);
});

test('removing a document removes it from the list and the trail says so; a reader cannot', async () => {
  const reader = await del(`staff/${id.meera}/documents/${id.pdf}`, 'hod');
  assert.equal(reader.status, 403);
  const gone = await del(`staff/${id.meera}/documents/${id.pdf}`, 'bursar');
  assert.equal(gone.status, 200);
  assert.ok(!gone.body.some((d) => d.id === id.pdf));
  assert.equal((await get(`staff/${id.meera}/documents/${id.pdf}/file`, 'bursar')).status, 404);
  const audited = await owner.query(
    "SELECT action FROM audit_event WHERE entity_id = $1 AND action LIKE 'staff.document_%' ORDER BY occurred_at",
    [id.meera],
  );
  assert.deepEqual(
    audited.rows.map((r) => r.action),
    ['staff.document_added', 'staff.document_added', 'staff.document_removed'],
  );
});
