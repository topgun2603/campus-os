import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Push notifications and the WhatsApp template registry (0098, 0099), at the
 * level the database can be held to: another school sees nothing, the
 * outbox cannot say one thing and mean another, and the application role can
 * move a message through its states but never rewrite what it was about.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_notify_db_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let owner;
let app;
const a = {};
const b = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  await migrate({ databaseUrl: url.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: url.toString() });
  await owner.connect();
  const appUrl = new URL(url.toString());
  appUrl.username = 'campus_os_app';
  appUrl.password = 'campus_os_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();

  for (const [s, slug] of [
    [a, 'notify-a'],
    [b, 'notify-b'],
  ]) {
    s.tenant = (
      await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])
    ).rows[0].id;
    s.branch = (
      await owner.query(
        "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
        [s.tenant],
      )
    ).rows[0].id;
    s.user = (
      await owner.query(
        "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'P', $2) RETURNING id",
        [s.tenant, `p@${slug}.example`],
      )
    ).rows[0].id;
    await owner.query(
      `INSERT INTO device_token (tenant_id, user_id, installation_id, token) VALUES ($1, $2, 'i-1', 't-1')`,
      [s.tenant, s.user],
    );
    await owner.query(
      `INSERT INTO notification_preference (tenant_id, user_id, event_kind, push, whatsapp, sms)
       VALUES ($1, $2, 'homework', false, false, false)`,
      [s.tenant, s.user],
    );
    await owner.query('INSERT INTO notification_setting (tenant_id, user_id) VALUES ($1, $2)', [
      s.tenant,
      s.user,
    ]);
    await owner.query(
      `INSERT INTO notification (tenant_id, branch_id, user_id, event_kind, channel, idempotency_key)
       VALUES ($1, $2, $3, 'homework', 'push', 'k-1')`,
      [s.tenant, s.branch, s.user],
    );
    await owner.query(
      `INSERT INTO whatsapp_template (tenant_id, key, language, name, body, variables)
       VALUES ($1, 'notify_homework', 'en', 'Homework', 'Hello {{1}}, {{2}}', ARRAY['name', 'school'])`,
      [s.tenant],
    );
  }
});

test.after(async () => {
  await app?.end();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function asTenant(tenantId, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

const TABLES = [
  'device_token',
  'notification_preference',
  'notification_setting',
  'notification',
  'whatsapp_template',
];

test('another school reads zero rows of every notification table, and no school at all reads none', async () => {
  for (const table of TABLES) {
    const mine = await asTenant(a.tenant, () => app.query(`SELECT tenant_id FROM ${table}`));
    assert.deepEqual([...new Set(mine.rows.map((r) => r.tenant_id))], [a.tenant], table);
    assert.equal(mine.rowCount, 1, table);
  }
  // With no school set, nothing: the missing filter yields zero rows.
  await app.query('BEGIN');
  try {
    for (const table of TABLES) {
      assert.equal((await app.query(`SELECT 1 FROM ${table}`)).rowCount, 0, table);
    }
  } finally {
    await app.query('ROLLBACK');
  }
});

test('a school cannot write a row for another school', async () => {
  await assert.rejects(
    asTenant(a.tenant, () =>
      app.query(
        `INSERT INTO device_token (tenant_id, user_id, installation_id, token) VALUES ($1, $2, 'x', 'y')`,
        [b.tenant, b.user],
      ),
    ),
    /row-level security/,
  );
  await assert.rejects(
    asTenant(a.tenant, () =>
      app.query(
        `INSERT INTO notification (tenant_id, user_id, event_kind, channel, idempotency_key)
         VALUES ($1, $2, 'homework', 'push', 'x')`,
        [a.tenant, b.user],
      ),
    ),
    /foreign key|row-level security/,
    'a notification to a person from another school is refused too',
  );
  // And it cannot delete another school's phone.
  const gone = await asTenant(a.tenant, () =>
    app.query('DELETE FROM device_token WHERE tenant_id = $1', [b.tenant]),
  );
  assert.equal(gone.rowCount, 0);
});

test('one phone and one token are one row each, per school', async () => {
  await assert.rejects(
    owner.query(
      `INSERT INTO device_token (tenant_id, user_id, installation_id, token) VALUES ($1, $2, 'i-1', 'other')`,
      [a.tenant, a.user],
    ),
    /device_token_one_per_install/,
  );
  await assert.rejects(
    owner.query(
      `INSERT INTO device_token (tenant_id, user_id, installation_id, token) VALUES ($1, $2, 'i-2', 't-1')`,
      [a.tenant, a.user],
    ),
    /device_token_token_unique/,
  );
});

test('the outbox: a message is once, skipped for a reason, and sent at a time', async () => {
  const insert = (over) =>
    owner.query(
      `INSERT INTO notification (tenant_id, user_id, event_kind, channel, idempotency_key, status, skip_reason, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        a.tenant,
        a.user,
        over.kind ?? 'homework',
        over.channel ?? 'push',
        over.key,
        over.status ?? 'queued',
        over.reason ?? null,
        over.sentAt ?? null,
      ],
    );
  await assert.rejects(insert({ key: 'k-1' }), /notification_once/);
  await assert.rejects(insert({ key: 'k-2', status: 'skipped' }), /skip_has_a_reason/);
  await assert.rejects(insert({ key: 'k-3', reason: 'muted' }), /skip_has_a_reason/);
  await assert.rejects(insert({ key: 'k-4', status: 'sent' }), /sent_has_a_time/);
  await assert.rejects(insert({ key: 'k-5', kind: 'marks_published' }), /kind_known/);
  await assert.rejects(insert({ key: 'k-6', channel: 'telegram' }), /channel_known/);
  await insert({ key: 'k-7', status: 'skipped', reason: 'muted' });
  await insert({ key: 'k-8', status: 'sent', sentAt: new Date() });
});

test('the application moves a message through its states but cannot rewrite or delete it', async () => {
  const moved = await asTenant(a.tenant, () =>
    app.query("UPDATE notification SET status = 'failed', failure = 'boom', attempts = 1 WHERE idempotency_key = 'k-1'"),
  );
  assert.equal(moved.rowCount, 1);
  await assert.rejects(
    asTenant(a.tenant, () => app.query("UPDATE notification SET user_id = event_kind::uuid")),
    /permission denied|invalid input/,
  );
  await assert.rejects(
    asTenant(a.tenant, () => app.query("UPDATE notification SET payload = '{}'")),
    /permission denied/,
  );
  await assert.rejects(
    asTenant(a.tenant, () => app.query('DELETE FROM notification')),
    /permission denied/,
  );
});

test('a deleted device leaves its notifications behind, unattached', async () => {
  const phone = (
    await owner.query(
      `INSERT INTO device_token (tenant_id, user_id, installation_id, token) VALUES ($1, $2, 'i-9', 't-9') RETURNING id`,
      [a.tenant, a.user],
    )
  ).rows[0].id;
  await owner.query(
    `INSERT INTO notification (tenant_id, user_id, event_kind, channel, device_token_id, idempotency_key)
     VALUES ($1, $2, 'notice', 'push', $3, 'k-phone')`,
    [a.tenant, a.user, phone],
  );
  await owner.query('DELETE FROM device_token WHERE id = $1', [phone]);
  const { rows } = await owner.query(
    "SELECT device_token_id FROM notification WHERE idempotency_key = 'k-phone'",
  );
  assert.equal(rows[0].device_token_id, null);
});

test('a WhatsApp template: one per language, named once approved, with a variable for every placeholder', async () => {
  const insert = (over) =>
    owner.query(
      `INSERT INTO whatsapp_template (tenant_id, key, language, name, body, variables, status, bsp_template_name, dlt_template_id)
       VALUES ($1, $2, $3, 'N', $4, $5, $6, $7, $8)`,
      [
        a.tenant,
        over.key ?? 'notify_notice',
        over.language ?? 'en',
        over.body ?? 'Hello {{1}}',
        over.variables ?? ['name'],
        over.status ?? 'draft',
        over.name ?? null,
        over.dlt ?? null,
      ],
    );
  await assert.rejects(insert({ key: 'notify_homework' }), /one_per_language/);
  await assert.rejects(insert({ status: 'approved' }), /approved_is_named/);
  await assert.rejects(insert({ body: 'Hello {{1}} {{2}}' }), /variables_match/);
  await assert.rejects(insert({ variables: ['name', 'school'] }), /variables_match/);
  await assert.rejects(insert({ language: 'fr' }), /language_known/);
  await insert({ status: 'approved', name: 'notice_en_v1', dlt: '1107161234567890123' });
  await insert({ key: 'notify_fee_due', body: 'No variables at all', variables: [] });
});
