import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The open learning tenant: families with no school.
 *
 * Two properties carry the item. The open tenant and a school are as blind to
 * each other as two schools are - proven as the application role, which is
 * neither superuser nor owner. And a child profile cannot exist without a
 * live parental consent from its own family, for a child account, covering
 * that one child - proven against the database, so no service can skip it.
 *
 * The rest are the link tables' rules: a code is good for one child, once,
 * and not after it expires.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_open_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;
let app;
const id = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  await migrate({ databaseUrl: url.toString(), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();

  const appUrl = new URL(url.toString());
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();

  const open = await db.query(
    "SELECT t.id, b.id AS branch_id FROM tenant t JOIN branch b ON b.tenant_id = t.id WHERE t.kind = 'open'",
  );
  id.open = open.rows[0].id;
  id.openBranch = open.rows[0].branch_id;

  const texts = await db.query('SELECT id, purpose FROM consent_text WHERE tenant_id = $1', [id.open]);
  id.childText = texts.rows.find((r) => r.purpose === 'child_account').id;
  id.linkText = texts.rows.find((r) => r.purpose === 'school_link').id;

  const school = await db.query(
    "INSERT INTO tenant (slug, name) VALUES ('greenwood-open-test', 'Greenwood') RETURNING id",
  );
  id.school = school.rows[0].id;
  const branch = await db.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [id.school],
  );
  id.schoolBranch = branch.rows[0].id;
  id.registrar = await user(id.school, '+919800000001');
  id.student = (
    await db.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
       VALUES ($1, $2, 'ADM-1', 'Aarav Sharma') RETURNING id`,
      [id.school, id.schoolBranch],
    )
  ).rows[0].id;
  id.sibling = (
    await db.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
       VALUES ($1, $2, 'ADM-2', 'Diya Sharma') RETURNING id`,
      [id.school, id.schoolBranch],
    )
  ).rows[0].id;

  id.parent = await user(id.open, '+919811111111');
  id.family = await family(id.parent);
  id.code = await linkCode();
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function user(tenantId, phone) {
  const { rows } = await db.query(
    "INSERT INTO app_user (tenant_id, full_name, phone, status) VALUES ($1, 'Someone', $2, 'active') RETURNING id",
    [tenantId, phone],
  );
  return rows[0].id;
}

async function family(ownerId) {
  const { rows } = await db.query(
    `INSERT INTO family (tenant_id, branch_id, owner_user_id, display_name)
     VALUES ($1, $2, $3, 'The Sharmas') RETURNING id`,
    [id.open, id.openBranch, ownerId],
  );
  return rows[0].id;
}

async function consent(over = {}) {
  const { rows } = await db.query(
    `INSERT INTO consent_record
       (tenant_id, branch_id, family_id, given_by_user_id, given_by_label, purpose,
        consent_text_id, subject_name, withdrawn_at)
     VALUES ($1, $2, $3, $4, 'Priya Sharma', $5, $6, 'Aarav',
             CASE WHEN $7::boolean THEN now() END) RETURNING id`,
    [
      id.open,
      id.openBranch,
      over.family ?? id.family,
      over.user ?? id.parent,
      over.purpose ?? 'child_account',
      over.text ?? id.childText,
      over.withdrawn ?? false,
    ],
  );
  return rows[0].id;
}

const learner = (consentId, familyId = id.family) =>
  db.query(
    `INSERT INTO learner_profile (tenant_id, branch_id, family_id, consent_id, full_name)
     VALUES ($1, $2, $3, $4, 'Aarav') RETURNING id`,
    [id.open, id.openBranch, familyId, consentId],
  );

let codes = 0;
async function linkCode(over = {}) {
  codes += 1;
  const hash = createHash('sha256').update(`code-${codes}-${randomUUID()}`).digest('hex');
  const { rows } = await db.query(
    `INSERT INTO guardian_link_code
       (tenant_id, branch_id, student_id, code_hash, issued_by_user_id, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      id.school,
      id.schoolBranch,
      over.student ?? id.student,
      hash,
      id.registrar,
      over.expiresAt ?? new Date(Date.now() + 72 * 3600_000),
      over.createdAt ?? new Date(),
    ],
  );
  return rows[0].id;
}

let parents = 0;
async function guardianLink(codeId, studentId = id.student) {
  parents += 1;
  const parent = await user(id.school, `+9198200000${String(parents).padStart(2, '0')}`);
  return db.query(
    `INSERT INTO guardian_link
       (tenant_id, branch_id, student_id, user_id, code_id, family_ref, family_label,
        relationship, guardian_created)
     VALUES ($1, $2, $3, $4, $5, $6, 'Priya Sharma', 'Mother', true) RETURNING id`,
    [id.school, id.schoolBranch, studentId, parent, codeId, id.family],
  );
}

/** As the application role, inside one tenant, rolled back afterwards. */
async function asTenant(tenantId, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

/** One refused statement inside asTenant, without aborting the rest of it. */
async function refused(sql, params, pattern) {
  await app.query('SAVEPOINT refusal');
  try {
    await assert.rejects(app.query(sql, params), pattern);
  } finally {
    await app.query('ROLLBACK TO SAVEPOINT refusal');
  }
}

const rowsOf = async (sql, params = []) => (await app.query(sql, params)).rows.length;

// ------------------------------------------------------ the open tenant

test('there is exactly one open tenant, seeded by the migration, with one campus', async () => {
  const { rows } = await db.query(
    "SELECT slug, status, modules_enabled FROM tenant WHERE kind = 'open'",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].slug, 'open-learning');
  assert.equal(rows[0].status, 'active');
  const branches = await db.query('SELECT code FROM branch WHERE tenant_id = $1', [id.open]);
  assert.deepEqual(branches.rows.map((r) => r.code), ['OPEN']);
});

test('a second open tenant is refused', async () => {
  await assert.rejects(
    db.query("INSERT INTO tenant (slug, name, kind) VALUES ('open-two', 'Also open', 'open')"),
    /tenant_one_open/,
  );
});

test('the open tenant has no ERP module, so a stray role grant there reaches nothing', async () => {
  const { rows } = await db.query(
    "SELECT app_tenant_has_module($1, 'student_records') AS records, app_tenant_has_module($1, 'smart_lms') AS lms",
    [id.open],
  );
  assert.equal(rows[0].records, false);
  assert.equal(rows[0].lms, false);
});

test('signing in can find the open tenant by its slug, through the existing keyhole', async () => {
  const { rows } = await app.query("SELECT app_resolve_tenant('open-learning') AS id");
  assert.equal(rows[0].id, id.open);
});

// ------------------------------------------------- blind in both directions

test('the open tenant and a school read zero of each other’s rows', async () => {
  const consentId = await consent();
  await learner(consentId);

  await asTenant(id.school, async () => {
    for (const table of ['family', 'consent_record', 'learner_profile', 'consent_text', 'family_school_link']) {
      assert.equal(await rowsOf(`SELECT * FROM ${table}`), 0, `a school read ${table}`);
    }
    // Naming the family by id does not help.
    assert.equal(await rowsOf('SELECT * FROM family WHERE id = $1', [id.family]), 0);
    assert.equal(await rowsOf('SELECT * FROM app_user WHERE id = $1', [id.parent]), 0);
    // Its own rows are there, so the zeros above are isolation and not an empty table.
    assert.ok((await rowsOf('SELECT * FROM guardian_link_code')) > 0);
  });

  await asTenant(id.open, async () => {
    for (const table of ['student', 'guardian_link_code', 'guardian_link', 'student_guardian', 'role_grant']) {
      assert.equal(await rowsOf(`SELECT * FROM ${table}`), 0, `the open tenant read ${table}`);
    }
    assert.equal(await rowsOf('SELECT * FROM student WHERE id = $1', [id.student]), 0);
    assert.equal(await rowsOf('SELECT * FROM app_user WHERE id = $1', [id.registrar]), 0);
    const tenants = await app.query('SELECT id FROM tenant');
    assert.deepEqual(tenants.rows.map((r) => r.id), [id.open]);
    assert.ok((await rowsOf('SELECT * FROM family')) > 0);
  });
});

test('a school cannot write a family row stamped with the open tenant', async () => {
  const schoolUser = id.registrar;
  await asTenant(id.school, async () => {
    await assert.rejects(
      app.query(
        `INSERT INTO family (tenant_id, branch_id, owner_user_id, display_name)
         VALUES ($1, $2, $3, 'Smuggled')`,
        [id.open, id.openBranch, schoolUser],
      ),
      // Refused before the policy is even asked: the row names a tenant this
      // transaction cannot see, so its kind is unknown.
      /row-level security|tenant of kind open, not an unknown one/,
    );
  });
});

test('a family cannot be created inside a school, even by the owner', async () => {
  // A household in a school's tenant is one the school can read, and that
  // consented to nothing of the kind.
  await assert.rejects(
    db.query(
      `INSERT INTO family (tenant_id, branch_id, owner_user_id, display_name)
       VALUES ($1, $2, $3, 'Wrong place')`,
      [id.school, id.schoolBranch, id.registrar],
    ),
    /belong in a tenant of kind open/,
  );
});

test('a link code cannot be issued in the open tenant', async () => {
  // Not even reachable by key: there is no student there to point at.
  await assert.rejects(
    db.query(
      `INSERT INTO guardian_link_code
         (tenant_id, branch_id, student_id, code_hash, issued_by_user_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + interval '1 day')`,
      [id.open, id.openBranch, id.student, 'a'.repeat(64), id.parent],
    ),
    /belong in a tenant of kind school|violates foreign key/,
  );
});

test('one family per parent', async () => {
  await assert.rejects(family(id.parent), /family_one_per_owner/);
});

// ------------------------------------------------------- consent first

test('a child profile cannot exist without a consent', async () => {
  await assert.rejects(
    db.query(
      `INSERT INTO learner_profile (tenant_id, branch_id, family_id, full_name)
       VALUES ($1, $2, $3, 'No consent')`,
      [id.open, id.openBranch, id.family],
    ),
    /null value in column "consent_id"/,
  );
});

test('nor with a consent that names nothing', async () => {
  await assert.rejects(learner(randomUUID()), /learner_profile_consent_for_this_child/);
});

test('nor with another family’s consent', async () => {
  const otherParent = await user(id.open, '+919811111112');
  const otherFamily = await family(otherParent);
  const theirs = await consent({ family: otherFamily, user: otherParent });
  await assert.rejects(learner(theirs), /learner_profile_consent_for_this_child/);
});

test('nor with a consent to link a school rather than to create a child', async () => {
  const linking = await consent({ purpose: 'school_link', text: id.linkText });
  await assert.rejects(learner(linking), /learner_profile_consent_for_this_child/);
});

test('nor with a consent that has been withdrawn', async () => {
  const withdrawn = await consent({ withdrawn: true });
  await assert.rejects(learner(withdrawn), /has been withdrawn/);
});

test('one consent covers one child', async () => {
  const one = await consent();
  await learner(one);
  await assert.rejects(learner(one), /learner_profile_one_child_per_consent/);
});

test('a consent names the text it agreed to, and that text’s purpose', async () => {
  await assert.rejects(
    consent({ purpose: 'child_account', text: id.linkText }),
    /consent_record_text_same_purpose/,
  );
  await assert.rejects(consent({ text: randomUUID() }), /consent_record_text_same_purpose/);
});

test('consent texts cannot be edited, deleted, or written by the application', async () => {
  await assert.rejects(
    db.query("UPDATE consent_text SET body = 'Something else' WHERE id = $1", [id.childText]),
    /append-only/,
  );
  await assert.rejects(db.query('DELETE FROM consent_text WHERE id = $1', [id.childText]), /append-only/);
  await asTenant(id.open, async () => {
    await assert.rejects(
      app.query(
        `INSERT INTO consent_text (tenant_id, branch_id, purpose, version, body)
         VALUES ($1, $2, 'child_account', '2026-10-v9', 'Anything')`,
        [id.open, id.openBranch],
      ),
      /permission denied/,
    );
  });
});

test('a consent is withdrawn, never deleted', async () => {
  const c = await consent();
  await asTenant(id.open, async () => {
    await refused('DELETE FROM consent_record WHERE id = $1', [c], /permission denied/);
    const { rowCount } = await app.query(
      "UPDATE consent_record SET withdrawn_at = now(), withdrawn_reason = 'Changed my mind' WHERE id = $1",
      [c],
    );
    assert.equal(rowCount, 1);
  });
});

// ------------------------------------------------------------- link codes

test('a code makes a link for its own student', async () => {
  const code = await linkCode();
  const { rows } = await guardianLink(code);
  assert.ok(rows[0].id);
});

test('a code cannot make a link for another child', async () => {
  const code = await linkCode();
  await assert.rejects(guardianLink(code, id.sibling), /guardian_link_code_for_this_student/);
});

test('a code makes one link, once', async () => {
  const code = await linkCode();
  await guardianLink(code);
  await assert.rejects(guardianLink(code), /guardian_link_one_per_code|already used/);
});

test('a consumed, withdrawn or expired code makes no link', async () => {
  const used = await linkCode();
  await db.query('UPDATE guardian_link_code SET consumed_at = now() WHERE id = $1', [used]);
  await assert.rejects(guardianLink(used), /expired, withdrawn or already used/);

  const withdrawn = await linkCode();
  await db.query('UPDATE guardian_link_code SET revoked_at = now() WHERE id = $1', [withdrawn]);
  await assert.rejects(guardianLink(withdrawn), /expired, withdrawn or already used/);

  const expired = await linkCode({
    createdAt: new Date(Date.now() - 3 * 86400_000),
    expiresAt: new Date(Date.now() - 86400_000),
  });
  await assert.rejects(guardianLink(expired), /expired, withdrawn or already used/);
});

test('a code cannot live longer than two weeks', async () => {
  await assert.rejects(
    linkCode({ expiresAt: new Date(Date.now() + 30 * 86400_000) }),
    /guardian_link_code_short_lived/,
  );
});

test('a code is stored as a hash, never as itself', async () => {
  await assert.rejects(
    db.query(
      `INSERT INTO guardian_link_code
         (tenant_id, branch_id, student_id, code_hash, issued_by_user_id, expires_at)
       VALUES ($1, $2, $3, 'ABCDE-FGHJK', $4, now() + interval '1 day')`,
      [id.school, id.schoolBranch, id.student, id.registrar],
    ),
    /guardian_link_code_hash_shape/,
  );
});

test('the application cannot delete a link, a code, or a family’s view of one', async () => {
  await asTenant(id.school, async () => {
    await refused('DELETE FROM guardian_link', [], /permission denied/);
    await refused('DELETE FROM guardian_link_code', [], /permission denied/);
  });
  await asTenant(id.open, async () => {
    await assert.rejects(app.query('DELETE FROM family_school_link'), /permission denied/);
  });
});

test('the family’s side needs a school-link consent, and cannot point at itself', async () => {
  const childConsent = await consent();
  const insert = (consentId, schoolTenant) =>
    db.query(
      `INSERT INTO family_school_link
         (tenant_id, branch_id, family_id, consent_id, school_tenant_id, school_name,
          school_slug, school_link_id, school_student_id, student_label)
       VALUES ($1, $2, $3, $4, $5, 'Greenwood', 'greenwood-open-test', $6, $7, 'Aarav')`,
      [id.open, id.openBranch, id.family, consentId, schoolTenant, randomUUID(), id.student],
    );
  await assert.rejects(insert(childConsent, id.school), /family_school_link_consent_for_linking/);

  const linking = await consent({ purpose: 'school_link', text: id.linkText });
  await assert.rejects(insert(linking, id.open), /family_school_link_to_another_tenant/);
  await insert(linking, id.school);
});
