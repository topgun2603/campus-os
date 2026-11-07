import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * GET /v1/audit/:id.
 *
 * The trail holds whole rows, so this endpoint is a way to read student
 * records unless it is careful. Almost every test here is a version of the
 * same question: can somebody see, through the audit view, something the
 * student list would not have shown them.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_auditdetail_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let fixture;
const token = {};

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

  fixture = await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacherA', 'accounts']) {
    token[who] = await signIn(`${who.toLowerCase()}@trail.example`);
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
    body: JSON.stringify({ tenantSlug: 'trail-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const detail = async (who, id) => {
  const response = await fetch(`${base}/v1/audit/${id}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

const fields = (body) => body.changes.map((c) => c.field).sort();

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('trail-school', 'Trail School') RETURNING id",
  );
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

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, `${key.toLowerCase()}@trail.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    teacherA: await user('teacherA'),
    accounts: await user('accounts'),
  };

  const event = async ({ action, entityType, entityId, before, after }) => {
    const { rows } = await owner.query(
      `INSERT INTO audit_event
         (tenant_id, branch_id, actor_user_id, actor_label, actor_kind, actor_role,
          action, entity_type, entity_id, summary, before, after)
       VALUES ($1, $2, $3, 'Lakshmi Raghavan', 'user', 'principal', $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        tenantId,
        branchId,
        people.principal,
        action,
        entityType,
        entityId ?? null,
        `${action} happened`,
        before ? JSON.stringify(before) : null,
        after ? JSON.stringify(after) : null,
      ],
    );
    return rows[0].id;
  };

  const studentId = randomUUID();
  const events = {
    // The one that matters: a whole student row on both sides, with the two
    // gated fields in it.
    studentUpdated: await event({
      action: 'student.updated',
      entityType: 'student',
      entityId: studentId,
      before: {
        id: studentId,
        full_name: 'Asha Menon',
        admission_no: 'ADM-0001',
        medical_notes: 'Asthma; inhaler in the office',
        counsellor_notes: 'Settling in',
        status: 'enrolled',
      },
      after: {
        id: studentId,
        full_name: 'Asha S Menon',
        admission_no: 'ADM-0001',
        medical_notes: 'Asthma; inhaler in the bag',
        counsellor_notes: 'Settling in',
        status: 'enrolled',
      },
    }),
    studentCreated: await event({
      action: 'student.created',
      entityType: 'student',
      entityId: studentId,
      after: { id: studentId, full_name: 'Asha Menon', medical_notes: 'Asthma' },
    }),
    // An entity type nobody has registered. Slice two will add invoices.
    invoiceVoided: await event({
      action: 'invoice.voided',
      entityType: 'invoice',
      entityId: randomUUID(),
      before: { id: 'x', amount_paise: 1200000, status: 'issued' },
      after: { id: 'x', amount_paise: 1200000, status: 'void' },
    }),
    signedIn: await event({ action: 'auth.signed_in', entityType: 'app_user', entityId: people.principal }),
  };

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    return rows[0].id;
  };
  const roles = {
    principal: await role('principal'),
    class_teacher: await role('class_teacher'),
    accounts: await role('accounts'),
  };

  const cell = (roleId, module, level, mask = null) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, roleId, module, level, mask],
    );

  await cell(roles.principal, 'roles_audit', 'A');
  await cell(roles.principal, 'student_records', 'W');

  // Reads the trail, and is masked from both notes on students.
  await cell(roles.class_teacher, 'roles_audit', 'R');
  await cell(roles.class_teacher, 'student_records', 'R', {
    deny: ['medical_notes', 'counsellor_notes'],
  });

  // Reads the trail and holds nothing at all on student records.
  await cell(roles.accounts, 'roles_audit', 'R');

  const grant = (userId, roleId) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [tenantId, userId, roleId],
    );
  await grant(people.principal, roles.principal);
  await grant(people.teacherA, roles.class_teacher);
  await grant(people.accounts, roles.accounts);

  return { tenantId, people, events, studentId };
}

// ------------------------------------------------------------------ the diff

test('an unmasked reader sees what changed and what it changed from', async () => {
  const { status, body } = await detail('principal', fixture.events.studentUpdated);
  assert.equal(status, 200);
  assert.equal(body.valuesVisible, true);
  assert.deepEqual(fields(body), ['fullName', 'medicalNotes']);

  const name = body.changes.find((c) => c.field === 'fullName');
  assert.equal(name.before, 'Asha Menon');
  assert.equal(name.after, 'Asha S Menon');
});

test('a field that did not change is not in the diff', async () => {
  // "Something changed" is not a trail; "the amount went from 12,000 to 1,200"
  // is. A diff listing every column buries the one line that matters.
  const { body } = await detail('principal', fixture.events.studentUpdated);
  assert.ok(!fields(body).includes('admissionNo'));
  assert.ok(!fields(body).includes('counsellorNotes'));
});

test('a creation has an after and no before', async () => {
  const { body } = await detail('principal', fixture.events.studentCreated);
  const name = body.changes.find((c) => c.field === 'fullName');
  assert.equal(name.after, 'Asha Menon');
  assert.ok(!('before' in name));
});

test('field names are the ones the rest of the API uses', async () => {
  // The blob holds column names. A diff speaking snake_case while every other
  // endpoint speaks camelCase makes the trail read like a different product.
  const { body } = await detail('principal', fixture.events.studentUpdated);
  assert.ok(fields(body).includes('fullName'));
  assert.ok(!fields(body).some((f) => f.includes('_')));
});

// -------------------------------------------------------------- the mask

test('a masked reader does not get the medical notes through the trail', async () => {
  // The whole point. The student list hides these two from a class teacher;
  // the audit view must not be the way round it.
  const { status, body } = await detail('teacherA', fixture.events.studentUpdated);
  assert.equal(status, 200);
  assert.deepEqual(fields(body), ['fullName']);
  assert.deepEqual(body.withheldFields.sort(), ['counsellorNotes', 'medicalNotes']);
  assert.ok(!JSON.stringify(body).includes('inhaler'));
});

test('a withheld field is not reported as having changed', async () => {
  // "The medical notes changed, but not what to" sounds cautious and is not:
  // it publishes that a particular child had a note edited on a particular
  // afternoon, which is most of what the mask was hiding.
  const { body } = await detail('teacherA', fixture.events.studentUpdated);
  assert.ok(!fields(body).includes('medicalNotes'));
  // Withheld regardless of whether it moved: counsellor notes did not change
  // and are listed the same way as medical notes, which did.
  assert.deepEqual(body.withheldFields.sort(), ['counsellorNotes', 'medicalNotes']);
});

test('the event is still shown to somebody who may not read its module', async () => {
  // That something happened is what a trail is for. What happened belongs to
  // the module, not to the trail.
  const { status, body } = await detail('accounts', fixture.events.studentUpdated);
  assert.equal(status, 200);
  assert.equal(body.action, 'student.updated');
  assert.equal(body.actorLabel, 'Lakshmi Raghavan');
  assert.equal(body.valuesVisible, false);
  assert.equal(body.withheldReason, 'no_permission');
  assert.deepEqual(body.changes, []);
  assert.ok(!JSON.stringify(body).includes('Asha'));
});

test('an entity type nobody has registered has its values withheld', async () => {
  // Fails closed. A table added next month must not become readable here
  // before somebody has decided what of it may be read.
  const { body } = await detail('principal', fixture.events.invoiceVoided);
  assert.equal(body.valuesVisible, false);
  assert.equal(body.withheldReason, 'unknown_entity');
  assert.ok(!JSON.stringify(body).includes('1200000'));
});

test('an event with nothing recorded is not an error', async () => {
  const { status, body } = await detail('principal', fixture.events.signedIn);
  assert.equal(status, 200);
  assert.equal(body.hasChanges, false);
  assert.deepEqual(body.changes, []);
});

// ------------------------------------------------------------------- access

test('somebody who cannot read the trail is refused', async () => {
  // There is no role in this fixture without roles_audit, so this checks the
  // guard is on the route at all.
  const { status } = await detail(null, fixture.events.studentUpdated);
  assert.equal(status, 401);
});

test('an event that does not exist is not found', async () => {
  const { status } = await detail('principal', randomUUID());
  assert.equal(status, 404);
});

test('an id that is not an id is refused before it reaches the database', async () => {
  const { status } = await detail('principal', 'not-a-uuid');
  assert.equal(status, 400);
});

test("another school's event is not found rather than forbidden", async () => {
  // Telling the two apart would let somebody map which ids exist, which is
  // exactly what an audit endpoint must not help anyone do.
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('other-trail', 'Other') RETURNING id",
  );
  const { rows } = await owner.query(
    `INSERT INTO audit_event (tenant_id, actor_kind, action, entity_type, summary)
     VALUES ($1, 'system', 'student.updated', 'student', 'elsewhere') RETURNING id`,
    [other.rows[0].id],
  );

  const { status } = await detail('principal', rows[0].id);
  assert.equal(status, 404);
});
