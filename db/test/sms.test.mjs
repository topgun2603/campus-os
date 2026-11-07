import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * SMS, which TRAI shapes rather than we do.
 *
 * The invariants worth a real database are the ones that cost money or
 * get a message dropped: a header of the wrong shape, a template whose
 * placeholders do not match its variables, the same message sent twice,
 * and a log somebody can quietly edit.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_sms_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;
let app;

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
  appUrl.username = 'campus_os_app';
  appUrl.password = 'campus_os_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `sms-${stamp}`,
  ]);
  return { tenant: t.rows[0].id };
}

const template = (s, over = {}) =>
  db.query(
    `INSERT INTO sms_template (tenant_id, key, name, body, variables, dlt_template_id, category)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      s.tenant,
      over.key ?? 'fee_reminder',
      over.name ?? 'Fee reminder',
      over.body ?? 'Dear {#var#}, fees of Rs {#var#} are due.',
      over.variables ?? ['guardian', 'amount'],
      over.dltTemplateId === undefined ? '1207161234567890123' : over.dltTemplateId,
      over.category ?? 'service_implicit',
    ],
  );

const message = (s, over = {}) =>
  db.query(
    `INSERT INTO sms_message (tenant_id, template_id, body, to_phone, status, idempotency_key, sent_at, failure)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      s.tenant,
      over.templateId ?? null,
      over.body ?? 'Dear Meera, fees of Rs 25,000 are due.',
      over.toPhone ?? '+919876543210',
      over.status ?? 'queued',
      over.key ?? `k-${randomUUID()}`,
      over.sentAt ?? null,
      over.failure ?? null,
    ],
  );

// ------------------------------------------------------------- the sender

test('a school sends under its own header, and only one', async () => {
  // A platform-wide sender id would put one school's name on another
  // school's reminders.
  const s = await school();
  await db.query(
    "INSERT INTO sms_sender (tenant_id, dlt_entity_id, header) VALUES ($1, '110100001234567890', 'GRNWDS')",
    [s.tenant],
  );
  await assert.rejects(
    db.query(
      "INSERT INTO sms_sender (tenant_id, dlt_entity_id, header) VALUES ($1, '110100001234567891', 'OTHER1')",
      [s.tenant],
    ),
    /sms_sender_one_per_tenant/,
  );
});

test('a header that the operator would reject is refused here instead', async () => {
  /*
   * Six characters, uppercase. This one genuinely is fixed by the
   * regime, and the wrong moment to find out is at send time.
   */
  const s = await school();
  for (const header of ['grnwds', 'GRNWD', 'GRNWDSX', 'GRN WD', '']) {
    await assert.rejects(
      db.query(
        'INSERT INTO sms_sender (tenant_id, dlt_entity_id, header) VALUES ($1, $2, $3)',
        [s.tenant, '110100001234567890', header],
      ),
      /sms_sender_header_shape/,
      header,
    );
  }
});

test('the entity id is not second-guessed, only required', async () => {
  // An identifier issued by somebody else. A CHECK that guesses its
  // format is a CHECK that breaks when an operator changes it.
  const s = await school();
  await db.query(
    "INSERT INTO sms_sender (tenant_id, dlt_entity_id, header) VALUES ($1, 'whatever-they-issue', 'GRNWDS')",
    [s.tenant],
  );
  await assert.rejects(
    db.query(
      "INSERT INTO sms_sender (tenant_id, dlt_entity_id, header) VALUES ($1, '   ', 'ABCDEF')",
      [(await school()).tenant],
    ),
    /sms_sender_entity_present/,
  );
});

// ----------------------------------------------------------- the template

test('the placeholders and the variable names have to agree', async () => {
  /*
   * The invariant worth a constraint. A mismatch renders with a hole in
   * it or silently drops a value - the operator rejects the first and a
   * parent misreads the second.
   */
  const s = await school();
  await assert.rejects(
    template(s, { body: 'Dear {#var#}, fees of Rs {#var#} are due.', variables: ['guardian'] }),
    /sms_template_variables_match/,
  );
  await assert.rejects(
    template(s, { body: 'Dear {#var#}.', variables: ['guardian', 'amount'] }),
    /sms_template_variables_match/,
  );
});

test('a template with no variables is fine', async () => {
  const s = await school();
  await template(s, { key: 'holiday', body: 'The school is closed tomorrow.', variables: [] });
});

test('a template waiting for approval has no operator id, and is still a row', async () => {
  // A school sets its wording up days before the operator approves it.
  // That template exists and cannot be used, which is different from
  // not existing.
  const s = await school();
  const { rows } = await template(s, { key: 'draft_one', dltTemplateId: null });
  const got = await db.query('SELECT dlt_template_id FROM sms_template WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].dlt_template_id, null);
});

test('promotional is a category of its own, so it cannot be sent as service', async () => {
  // It needs consent and a different header. Allowing it to be labelled
  // correctly is what stops it being mislabelled.
  const s = await school();
  await template(s, { key: 'open_day', category: 'promotional' });
  await assert.rejects(
    template(s, { key: 'nonsense', category: 'whatever' }),
    /sms_template_category_known/,
  );
});

test('one key per school, reusable across schools', async () => {
  const a = await school();
  const b = await school();
  await template(a, { key: 'fee_reminder' });
  await assert.rejects(template(a, { key: 'fee_reminder' }), /sms_template_key_unique/);
  // Another school's fee_reminder is its own.
  await template(b, { key: 'fee_reminder' });
});

// ------------------------------------------------------------ the message

test('the same message is not sent twice', async () => {
  // An SMS sent twice costs money and annoys a parent, and the thing
  // most likely to send one is a job that ran again after a timeout.
  const s = await school();
  await message(s, { key: 'reminder:2026-04-01:student-1' });
  await assert.rejects(
    message(s, { key: 'reminder:2026-04-01:student-1' }),
    /sms_message_idempotency_unique/,
  );
});

test('a sent message has a time, and a time means it was sent', async () => {
  const s = await school();
  await assert.rejects(
    message(s, { status: 'sent', sentAt: null }),
    /sms_message_sent_has_a_time/,
  );
  await assert.rejects(
    message(s, { status: 'queued', sentAt: new Date().toISOString() }),
    /sms_message_sent_has_a_time/,
  );
  await message(s, { status: 'sent', sentAt: new Date().toISOString() });
});

test('a failure says why', async () => {
  // "Failed" with no reason is the row somebody asks about and nobody
  // can answer.
  const s = await school();
  await assert.rejects(message(s, { status: 'failed' }), /sms_message_failure_explained/);
  await message(s, { status: 'failed', failure: 'Number on the DND registry' });
});

test('the number is stored in one form', async () => {
  const s = await school();
  await assert.rejects(message(s, { toPhone: '98765 43210' }), /sms_message_phone_shape/);
  await assert.rejects(message(s, { toPhone: '9876543210' }), /sms_message_phone_shape/);
  await message(s, { toPhone: '+919876543210' });
});

test('the body is snapshotted, so editing a template does not rewrite history', async () => {
  /*
   * The same reason certificates snapshot their particulars. What the
   * parent read is the question asked when somebody disputes it, and a
   * template edited since would give the wrong answer.
   */
  const s = await school();
  const { rows } = await template(s, { key: 'reminder_v1' });
  const sent = await message(s, { templateId: rows[0].id, body: 'The text as it went out.' });

  // A real edit: reworded, same two placeholders. Dropping them would
  // be refused by sms_template_variables_match, which is its own test.
  await db.query(
    "UPDATE sms_template SET body = 'Hello {#var#}, Rs {#var#} is now overdue.' WHERE id = $1",
    [rows[0].id],
  );

  const got = await db.query('SELECT body FROM sms_message WHERE id = $1', [sent.rows[0].id]);
  assert.equal(got.rows[0].body, 'The text as it went out.');
});

test('deleting a template keeps the messages it sent', async () => {
  // ON DELETE SET NULL, not CASCADE. A school tidying its templates must
  // not erase the record of what went to parents.
  const s = await school();
  const { rows } = await template(s, { key: 'temporary' });
  const sent = await message(s, { templateId: rows[0].id });

  await db.query('DELETE FROM sms_template WHERE id = $1', [rows[0].id]);

  const got = await db.query('SELECT template_id, body FROM sms_message WHERE id = $1', [
    sent.rows[0].id,
  ]);
  assert.equal(got.rows.length, 1, 'the message went with the template');
  assert.equal(got.rows[0].template_id, null);
  assert.ok(got.rows[0].body);
});

test('what a message is about is named, not foreign-keyed', async () => {
  // A fee reminder is about a student, an OTP about a user. A new thing
  // to send about should not be a migration.
  const s = await school();
  await db.query(
    `INSERT INTO sms_message (tenant_id, body, to_phone, idempotency_key, about_type, about_id)
     VALUES ($1, 'x', '+919876543210', $2, 'student', $3)`,
    [s.tenant, `k-${randomUUID()}`, randomUUID()],
  );
  // Both halves or neither: an id with no type is unreadable.
  await assert.rejects(
    db.query(
      `INSERT INTO sms_message (tenant_id, body, to_phone, idempotency_key, about_id)
       VALUES ($1, 'x', '+919876543210', $2, $3)`,
      [s.tenant, `k-${randomUUID()}`, randomUUID()],
    ),
    /sms_message_about_is_whole/,
  );
});

test('the application cannot delete what was sent', async () => {
  /*
   * "We never sent that" is exactly the claim this table settles. A
   * message that should not have gone out is a fact about the school,
   * not a row to remove.
   */
  const s = await school();
  const sent = await message(s);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', s.tenant]);
    await assert.rejects(
      app.query('DELETE FROM sms_message WHERE id = $1', [sent.rows[0].id]),
      /permission denied/,
    );
  } finally {
    await app.query('ROLLBACK');
  }
});

// -------------------------------------------------------------------- RLS

test('a school sees its own messages and templates and no others', async () => {
  const mine = await school();
  const theirs = await school();
  const a = await message(mine);
  await message(theirs);
  await template(mine, { key: 'mine_only' });
  await template(theirs, { key: 'theirs_only' });

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', mine.tenant]);

    const messages = await app.query('SELECT id, tenant_id FROM sms_message');
    assert.ok(messages.rows.some((r) => r.id === a.rows[0].id), 'a school cannot see its own');
    assert.ok(messages.rows.every((r) => r.tenant_id === mine.tenant), 'another school leaked');

    const templates = await app.query('SELECT key, tenant_id FROM sms_template');
    assert.ok(templates.rows.every((r) => r.tenant_id === mine.tenant));
    assert.ok(!templates.rows.some((r) => r.key === 'theirs_only'));
  } finally {
    await app.query('ROLLBACK');
  }
});

test('a sender is isolated too, because a header is an identity', async () => {
  const mine = await school();
  const theirs = await school();
  await db.query(
    "INSERT INTO sms_sender (tenant_id, dlt_entity_id, header) VALUES ($1, '1101', 'MINEXX')",
    [mine.tenant],
  );
  await db.query(
    "INSERT INTO sms_sender (tenant_id, dlt_entity_id, header) VALUES ($1, '1102', 'THEIRS')",
    [theirs.tenant],
  );

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', mine.tenant]);
    const { rows } = await app.query('SELECT header FROM sms_sender');
    assert.deepEqual(
      rows.map((r) => r.header),
      ['MINEXX'],
    );
  } finally {
    await app.query('ROLLBACK');
  }
});
