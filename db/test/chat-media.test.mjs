import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0060: chat media (S3-API-26).
 *
 * A file is a row before it is a reference; only somebody who may post may
 * upload; a message's attachments are its author's uploads into its channel,
 * made canonical and attached once; and who may read a file is who may read
 * its message. Everything here goes in as the application role.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_chatmedia_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

const urlFor = (name, user) => {
  const url = new URL(ADMIN);
  url.pathname = `/${name}`;
  if (user) {
    url.username = user;
    url.password = 'campus_os_dev';
  }
  return url.toString();
};

let db;
let app;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  await migrate({ databaseUrl: urlFor(dbName), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: urlFor(dbName) });
  await db.connect();
  app = new pg.Client({ connectionString: urlFor(dbName, 'campus_os_app') });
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

// ------------------------------------------------------------------ fixtures

let n = 0;

/** A school with a class teacher, two pupils with logins, a parent, and a stranger. */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0].id;

  const tenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `media-${stamp}`,
  ]);
  const branch = await one(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, `M${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16)],
  );
  const u = {};
  for (const who of ['teacher', 'parent', 'pupil', 'pupil2', 'stranger']) {
    u[who] = await one(
      'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
      [tenant, who, `${who.toLowerCase()}-${stamp}@example.com`],
    );
  }
  await db.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
     VALUES ($1, $2, $3, 'teacher', $4, '2024-06-01')`,
    [tenant, branch, `t-${stamp}`, u.teacher],
  );
  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
     VALUES ($1, $2, 'Grade 5', '2026-27', 5) RETURNING id`,
    [tenant, branch],
  );
  const section = await one(
    `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
     VALUES ($1, $2, 'A', $3) RETURNING id`,
    [tenant, classId, u.teacher],
  );
  const child = (name, login) =>
    one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenant, branch, `${name}-${stamp}`, name, section, login],
    );
  const aarav = await child('Aarav', u.pupil);
  const diya = await child('Diya', u.pupil2);
  await db.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenant, aarav, u.parent],
  );
  return { tenant, branch, section, aarav, diya, ...u };
}

async function asApp(ctx, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', ctx.tenant]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

async function step(ctx, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', ctx.tenant]);
    const result = await fn();
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    await app.query('COMMIT');
    return result;
  } catch (error) {
    await app.query('ROLLBACK');
    throw error;
  }
}

async function refused(promise, constraint) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.constraint, constraint, `expected ${constraint}, got ${e.constraint} (${e.message})`);
    return true;
  });
}

/** A section group: the teacher moderating, both pupils, and Aarav's mother observing. */
async function group(ctx, status = 'open') {
  return step(ctx, async () => {
    const { rows } = await app.query(
      `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
       VALUES ($1, $2, 'group', 'Class 5-A', $3, $4) RETURNING id`,
      [ctx.tenant, ctx.branch, status === 'open' ? ctx.teacher : null, status],
    );
    const ch = rows[0].id;
    if (status === 'open') {
      const seat = (user, party, role, child) =>
        app.query(
          `INSERT INTO chat_channel_member
             (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
              on_behalf_of_student_id)
           VALUES ($1, $2, 'group', $3, $4, $5, $6)`,
          [ctx.tenant, ch, user, party, role, child],
        );
      await seat(ctx.teacher, 'staff', 'moderator', null);
      await seat(ctx.pupil, 'student', 'member', ctx.aarav);
      await seat(ctx.pupil2, 'student', 'member', ctx.diya);
      await seat(ctx.parent, 'guardian', 'observer', ctx.aarav);
    }
    return ch;
  });
}

/** An upload as the API writes one. `over` replaces any column. */
async function upload(ctx, ch, uploader, over = {}) {
  const row = {
    kind: 'image',
    content_type: 'image/jpeg',
    byte_size: 2048,
    file_name: 'photo.jpg',
    object_key: `${ctx.tenant}/chat/${ch}/${randomUUID()}`,
    duration_ms: null,
    width: 800,
    height: 600,
    ...over,
  };
  const { rows } = await app.query(
    `INSERT INTO chat_attachment
       (tenant_id, channel_id, uploader_user_id, kind, content_type, byte_size, file_name,
        object_key, duration_ms, width, height)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [ctx.tenant, ch, uploader, row.kind, row.content_type, row.byte_size, row.file_name,
      row.object_key, row.duration_ms, row.width, row.height],
  );
  return rows[0].id;
}

const voice = (ctx, ch, uploader, ms = 12000) =>
  upload(ctx, ch, uploader, {
    kind: 'voice', content_type: 'audio/mp4', file_name: 'voice-note.m4a', duration_ms: ms,
    width: null, height: null,
  });

/** A send with attachments, as the API writes one. */
async function send(ctx, ch, author, attachments, { key = randomUUID(), body = '' } = {}) {
  const { rows } = await app.query(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, attachments, client_ts,
        idempotency_key)
     VALUES ($1, $2, $3, 'Someone', $4, $5::jsonb, now(), $6)
     ON CONFLICT (tenant_id, author_user_id, idempotency_key) DO NOTHING
     RETURNING id, attachments`,
    [ctx.tenant, ch, author, body, JSON.stringify(attachments), key],
  );
  return rows[0] ?? null;
}

const readable = (ctx, attachment, reader) =>
  asApp(ctx, async () => {
    const { rows } = await app.query('SELECT chat_attachment_readable_by($1, $2, $3) AS yes', [
      ctx.tenant,
      attachment,
      reader,
    ]);
    return rows[0].yes;
  });

// ---------------------------------------------------------- who may upload

test('a seated member uploads; an observer, a stranger and an ended seat do not', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  assert.ok(await step(ctx, () => upload(ctx, ch, ctx.pupil)));
  assert.ok(await step(ctx, () => upload(ctx, ch, ctx.teacher)));

  await asApp(ctx, () =>
    refused(upload(ctx, ch, ctx.parent), 'chat_message_observer_may_not_post'),
  );
  await asApp(ctx, () =>
    refused(upload(ctx, ch, ctx.stranger), 'chat_attachment_uploader_is_seated'),
  );

  await step(ctx, () =>
    app.query('UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2', [
      ch,
      ctx.pupil2,
    ]),
  );
  await asApp(ctx, () =>
    refused(upload(ctx, ch, ctx.pupil2), 'chat_attachment_uploader_is_seated'),
  );
});

test('nothing is uploaded into a channel nobody is accountable for', async () => {
  const ctx = await school();
  const ch = await group(ctx, 'pending_moderator');
  await asApp(ctx, () => refused(upload(ctx, ch, ctx.teacher), 'chat_message_channel_is_moderated'));
});

test('the limits are the database’s: type, size, duration, and the school’s own key', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const cases = [
    [{ content_type: 'image/svg+xml' }, 'chat_attachment_type_allowed'],
    [{ kind: 'document', content_type: 'text/html', width: null, height: null }, 'chat_attachment_type_allowed'],
    [{ kind: 'document', content_type: 'image/jpeg', width: null, height: null }, 'chat_attachment_type_allowed'],
    [{ byte_size: 10 * 1024 * 1024 + 1 }, 'chat_attachment_size_allowed'],
    [{ byte_size: 0 }, 'chat_attachment_size_allowed'],
    [{ kind: 'document', content_type: 'application/pdf', byte_size: 20 * 1024 * 1024 + 1, width: null, height: null },
      'chat_attachment_size_allowed'],
    [{ kind: 'voice', content_type: 'audio/mp4', width: null, height: null }, 'chat_attachment_voice_has_duration'],
    [{ kind: 'voice', content_type: 'audio/mp4', duration_ms: 300001, width: null, height: null },
      'chat_attachment_voice_has_duration'],
    [{ duration_ms: 1000 }, 'chat_attachment_voice_has_duration'],
    [{ width: null, height: null }, 'chat_attachment_image_has_size'],
    [{ object_key: `${randomUUID()}/chat/${ch}/x` }, 'chat_attachment_key_is_the_schools'],
    [{ object_key: `${ctx.tenant}/student-photo/x` }, 'chat_attachment_key_is_the_schools'],
    [{ file_name: '   ' }, 'chat_attachment_name_present'],
  ];
  for (const [over, constraint] of cases) {
    await asApp(ctx, () => refused(upload(ctx, ch, ctx.teacher, over), constraint));
  }
  // The largest of each kind is fine.
  await step(ctx, async () => {
    await upload(ctx, ch, ctx.teacher, { byte_size: 10 * 1024 * 1024 });
    await upload(ctx, ch, ctx.teacher, {
      kind: 'document', content_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      byte_size: 20 * 1024 * 1024, width: null, height: null, file_name: 'notes.docx',
    });
    await voice(ctx, ch, ctx.teacher, 300000);
  });
});

// --------------------------------------------------------------- attaching

test('a message’s attachments become the uploads’ own facts, and the uploads belong to it', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const photo = await step(ctx, () => upload(ctx, ch, ctx.pupil, { file_name: 'leaf.jpg' }));
  const note = await step(ctx, () => voice(ctx, ch, ctx.pupil, 9000));

  const sent = await step(ctx, () =>
    // Whatever else the client says is dropped: only the id is read.
    send(ctx, ch, ctx.pupil, [
      { id: photo, url: 'https://evil.example/x.jpg', key: 'other/key' },
      { id: note },
    ]),
  );
  assert.deepEqual(sent.attachments, [
    { id: photo, kind: 'image', contentType: 'image/jpeg', bytes: 2048, fileName: 'leaf.jpg', width: 800, height: 600 },
    { id: note, kind: 'voice', contentType: 'audio/mp4', bytes: 2048, fileName: 'voice-note.m4a', durationMs: 9000 },
  ]);

  const { rows } = await db.query(
    'SELECT id, message_id, attached_at FROM chat_attachment WHERE id = ANY($1) ORDER BY id',
    [[photo, note]],
  );
  assert.ok(rows.every((r) => r.message_id === sent.id && r.attached_at));
});

test('a file is sent once, by its uploader, into its own channel', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const other = await group(ctx);
  const mine = await step(ctx, () => upload(ctx, ch, ctx.pupil));
  await step(ctx, () => send(ctx, ch, ctx.pupil, [{ id: mine }]));

  await asApp(ctx, () =>
    refused(send(ctx, ch, ctx.pupil, [{ id: mine }]), 'chat_message_attachment_sent_once'),
  );

  const theirs = await step(ctx, () => upload(ctx, ch, ctx.pupil2));
  await asApp(ctx, () =>
    refused(send(ctx, ch, ctx.pupil, [{ id: theirs }]), 'chat_message_attachment_is_an_upload'),
  );

  const elsewhere = await step(ctx, () => upload(ctx, other, ctx.pupil));
  await asApp(ctx, () =>
    refused(send(ctx, ch, ctx.pupil, [{ id: elsewhere }]), 'chat_message_attachment_is_an_upload'),
  );

  for (const bad of [[{ key: `${ctx.tenant}/chat/x` }], [{ id: 'not-a-uuid' }], [{ id: randomUUID() }], ['x']]) {
    await asApp(ctx, () =>
      refused(send(ctx, ch, ctx.pupil, bad), 'chat_message_attachment_is_an_upload'),
    );
  }
  const twice = await step(ctx, () => upload(ctx, ch, ctx.pupil));
  await asApp(ctx, () =>
    refused(send(ctx, ch, ctx.pupil, [{ id: twice }, { id: twice }]), 'chat_message_attachment_is_an_upload'),
  );
});

test('at most ten files, and one voice note, per message', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const eleven = await step(ctx, async () => {
    const ids = [];
    for (let i = 0; i < 11; i += 1) ids.push(await upload(ctx, ch, ctx.teacher));
    return ids;
  });
  await asApp(ctx, () =>
    refused(send(ctx, ch, ctx.teacher, eleven.map((id) => ({ id }))), 'chat_message_attachment_limit'),
  );
  assert.ok(await step(ctx, () => send(ctx, ch, ctx.teacher, eleven.slice(0, 10).map((id) => ({ id })))));

  const [a, b] = await step(ctx, async () => [await voice(ctx, ch, ctx.teacher), await voice(ctx, ch, ctx.teacher)]);
  await asApp(ctx, () =>
    refused(send(ctx, ch, ctx.teacher, [{ id: a }, { id: b }]), 'chat_message_attachment_limit'),
  );
});

test('a replayed send with files is the quiet no-op it always was', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const photo = await step(ctx, () => upload(ctx, ch, ctx.pupil));
  const key = `replay-${randomUUID()}`;
  const first = await step(ctx, () => send(ctx, ch, ctx.pupil, [{ id: photo }], { key }));
  assert.ok(first);
  const again = await step(ctx, () => send(ctx, ch, ctx.pupil, [{ id: photo }], { key }));
  assert.equal(again, null, 'no second row, and no refusal');
});

test('neither a sent message’s files nor an upload’s facts can be changed, and nothing is deleted', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const photo = await step(ctx, () => upload(ctx, ch, ctx.pupil));
  const spare = await step(ctx, () => upload(ctx, ch, ctx.pupil));
  const sent = await step(ctx, () => send(ctx, ch, ctx.pupil, [{ id: photo }]));

  await asApp(ctx, () =>
    refused(
      app.query("UPDATE chat_message SET attachments = '[]' WHERE id = $1", [sent.id]),
      'chat_message_is_final',
    ),
  );
  await asApp(ctx, () =>
    refused(
      app.query('UPDATE chat_attachment SET message_id = NULL, attached_at = NULL WHERE id = $1', [photo]),
      'chat_attachment_is_final',
    ),
  );
  await asApp(ctx, () =>
    refused(
      app.query("UPDATE chat_attachment SET object_key = object_key || 'x' WHERE id = $1", [spare]),
      'chat_attachment_is_final',
    ),
  );
  await asApp(ctx, () =>
    // 0089: only an upload never sent can be deleted; a sent one is kept with its message.
    refused(app.query('DELETE FROM chat_attachment WHERE id = $1', [photo]), 'chat_attachment_sent_is_kept'),
  );
});

// -------------------------------------------------------------- who reads it

test('who reads a file is who reads its message: an ended seat keeps what it held, and no more', async () => {
  const ctx = await school();
  const ch = await group(ctx);

  const draft = await step(ctx, () => upload(ctx, ch, ctx.teacher));
  assert.equal(await readable(ctx, draft, ctx.teacher), true, 'the uploader previews it');
  assert.equal(await readable(ctx, draft, ctx.pupil), false, 'nobody else, until it is sent');

  const before = await step(ctx, async () => {
    const id = await upload(ctx, ch, ctx.teacher);
    await send(ctx, ch, ctx.teacher, [{ id }]);
    return id;
  });
  await step(ctx, () =>
    app.query('UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2', [
      ch,
      ctx.pupil,
    ]),
  );
  const after = await step(ctx, async () => {
    const id = await upload(ctx, ch, ctx.teacher);
    await send(ctx, ch, ctx.teacher, [{ id }]);
    return id;
  });

  assert.equal(await readable(ctx, before, ctx.pupil), true, 'what the seat held');
  assert.equal(await readable(ctx, after, ctx.pupil), false, 'not after the seat ended');
  assert.equal(await readable(ctx, after, ctx.pupil2), true);
  assert.equal(await readable(ctx, after, ctx.parent), true, 'an observer reads, as with words');
  assert.equal(await readable(ctx, after, ctx.stranger), false);
});

test('another school’s file is nobody’s here', async () => {
  const a = await school();
  const b = await school();
  const ch = await group(a);
  const file = await step(a, async () => {
    const id = await upload(a, ch, a.teacher);
    await send(a, ch, a.teacher, [{ id }]);
    return id;
  });
  // Asked from school b, even naming school a's own teacher: not in the table.
  const answer = await asApp(b, async () => {
    const { rows } = await app.query(
      `SELECT chat_attachment_readable_by($1, $2, $3) AS yes,
              (SELECT count(*)::int FROM chat_attachment WHERE id = $2) AS seen`,
      [a.tenant, file, a.teacher],
    );
    return rows[0];
  });
  assert.deepEqual(answer, { yes: false, seen: 0 });
  // And school b cannot upload into school a's channel.
  await asApp(b, () =>
    assert.rejects(upload(b, ch, b.teacher), (e) =>
      ['chat_attachment_channel_same_tenant', 'chat_attachment_key_is_the_schools'].includes(e.constraint),
    ),
  );
});

// ------------------------------------------ with 0058: an ended seat's files

/*
 * 0058 lets a seat that has ended land a message written before the end, if it
 * arrives within the grace window; 0060 lets only a live seat upload. Together:
 * a phone that uploaded while seated and lost its signal keeps its files inside
 * the window, and outside it the message is refused whole - its upload left
 * unattached, so nobody can send it - and nothing new is uploaded after the end.
 */
test('an ended seat’s offline send keeps its files inside the grace window, and nothing after', async () => {
  const ctx = await school();
  // Seats taken a day ago, so an end put minutes back still comes after the start.
  const ch = await step(ctx, async () => {
    const { rows } = await app.query(
      `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
       VALUES ($1, $2, 'group', 'Class 5-A', $3, 'open') RETURNING id`,
      [ctx.tenant, ctx.branch, ctx.teacher],
    );
    for (const [user, party, role, child] of [
      [ctx.teacher, 'staff', 'moderator', null],
      [ctx.pupil, 'student', 'member', ctx.aarav],
      [ctx.pupil2, 'student', 'member', ctx.diya],
    ]) {
      await app.query(
        `INSERT INTO chat_channel_member
           (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
            on_behalf_of_student_id, joined_at)
         VALUES ($1, $2, 'group', $3, $4, $5, $6, now() - interval '1 day')`,
        [ctx.tenant, rows[0].id, user, party, role, child],
      );
    }
    return rows[0].id;
  });

  const offline = (author, attachments, written) =>
    app.query(
      `INSERT INTO chat_message
         (tenant_id, channel_id, author_user_id, author_label, body, attachments, client_ts,
          idempotency_key)
       VALUES ($1, $2, $3, 'Someone', '', $4::jsonb, now() - $5::interval, $6)
       RETURNING id, attachments`,
      [ctx.tenant, ch, author, JSON.stringify(attachments), written, randomUUID()],
    );
  const endSeat = (user, ago) =>
    step(ctx, () =>
      app.query(
        `UPDATE chat_channel_member SET left_at = now() - $3::interval
          WHERE channel_id = $1 AND user_id = $2`,
        [ch, user, ago],
      ),
    );

  // Inside the window: uploaded while seated, written before the end, here
  // five minutes after it. It lands, and the file is the message's.
  const photo = await step(ctx, () => upload(ctx, ch, ctx.pupil));
  await endSeat(ctx.pupil, '5 minutes');
  const landed = await step(ctx, () => offline(ctx.pupil, [{ id: photo }], '10 minutes'));
  assert.equal(landed.rows[0].attachments[0].id, photo);
  const taken = await db.query('SELECT message_id FROM chat_attachment WHERE id = $1', [photo]);
  assert.equal(taken.rows[0].message_id, landed.rows[0].id);

  // And no new upload once the seat has ended, window or not.
  await asApp(ctx, () => refused(upload(ctx, ch, ctx.pupil), 'chat_attachment_uploader_is_seated'));

  // Outside the window: refused whole, by 0058's name, and the upload is
  // left unattached rather than half-sent.
  const late = await step(ctx, () => upload(ctx, ch, ctx.pupil2));
  await endSeat(ctx.pupil2, '20 minutes');
  await asApp(ctx, () =>
    refused(offline(ctx.pupil2, [{ id: late }], '30 minutes'), 'chat_message_seat_has_ended'),
  );
  // Written after the end: refused too, whatever the window.
  await asApp(ctx, () =>
    refused(offline(ctx.pupil2, [{ id: late }], '0 seconds'), 'chat_message_seat_has_ended'),
  );
  const left = await db.query('SELECT message_id FROM chat_attachment WHERE id = $1', [late]);
  assert.equal(left.rows[0].message_id, null);
});

// ------------------------------------------ 0089: retention and scanning

const doc = (ctx, ch, uploader, status = 'clean') =>
  step(ctx, async () => {
    const id = await upload(ctx, ch, uploader, {
      kind: 'document', content_type: 'application/pdf', file_name: 'sheet.pdf',
      width: null, height: null,
    });
    if (status !== 'not_required') {
      await app.query(
        "UPDATE chat_attachment SET scan_status = $2, scanner = 'local', scan_detail = 'x', scanned_at = now() WHERE id = $1",
        [id, status],
      );
    }
    return id;
  });

test('0089: only an upload never sent can be deleted, and only by its own school', async () => {
  const ctx = await school();
  const other = await school();
  const ch = await group(ctx);
  const unsent = await step(ctx, () => upload(ctx, ch, ctx.pupil));
  const sent = await step(ctx, () => upload(ctx, ch, ctx.pupil));
  await step(ctx, () => send(ctx, ch, ctx.pupil, [{ id: sent }]));

  // Another school's session deletes nothing of ours: RLS finds zero rows.
  const foreign = await step(other, () => app.query('DELETE FROM chat_attachment WHERE id = $1', [unsent]));
  assert.equal(foreign.rowCount, 0);
  assert.equal(
    (await asApp(ctx, () => app.query('SELECT 1 FROM chat_attachment WHERE id = $1', [unsent]))).rowCount,
    1,
  );

  // A sent file stays, whether or not its message is later withdrawn (D16).
  await asApp(ctx, () =>
    refused(app.query('DELETE FROM chat_attachment WHERE id = $1', [sent]), 'chat_attachment_sent_is_kept'),
  );
  const gone = await step(ctx, () => app.query('DELETE FROM chat_attachment WHERE id = $1', [unsent]));
  assert.equal(gone.rowCount, 1);
});

test('0089: a quarantined upload can never be attached or reclassified', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const bad = await doc(ctx, ch, ctx.pupil, 'quarantined');

  await asApp(ctx, () =>
    refused(send(ctx, ch, ctx.pupil, [{ id: bad }]), 'chat_attachment_quarantined'),
  );
  await asApp(ctx, () =>
    refused(
      app.query("UPDATE chat_attachment SET scan_status = 'clean' WHERE id = $1", [bad]),
      'chat_attachment_quarantined',
    ),
  );
  // An unscannable one is flagged, not barred.
  const odd = await doc(ctx, ch, ctx.pupil, 'unscannable');
  assert.ok(await step(ctx, () => send(ctx, ch, ctx.pupil, [{ id: odd }])));
});

test('0089: the scan columns say what they mean', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const id = await step(ctx, () => upload(ctx, ch, ctx.pupil));
  await asApp(ctx, () =>
    refused(
      app.query("UPDATE chat_attachment SET scan_status = 'probably', scanned_at = now() WHERE id = $1", [id]),
      'chat_attachment_scan_status_known',
    ),
  );
  // A scan result without a time, and a time without a result, are both refused.
  await asApp(ctx, () =>
    refused(
      app.query("UPDATE chat_attachment SET scan_status = 'clean' WHERE id = $1", [id]),
      'chat_attachment_scan_recorded',
    ),
  );
});
