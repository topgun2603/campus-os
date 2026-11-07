import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The ledger.
 *
 * Almost every test here is a version of one question: can a set of books end
 * up saying something that is not true. An unbalanced entry, a posted entry
 * quietly edited, a tax exemption with no stated reason, a balance that
 * disagrees with the lines under it — each of those turns accounts into
 * documents, and a school's accounts are the one thing that has to survive
 * being read by somebody hostile.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_ledger_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
/** A school with the handful of accounts a fee posting actually touches. */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `school-${stamp}`,
  ]);
  const tenantId = t.rows[0].id;

  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenantId, 'MAIN'],
  );
  const branchId = b.rows[0].id;

  const clerk = await db.query(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenantId, 'Fatima Sheikh', `accounts-${stamp}@school.example`],
  );

  const account = async (code, name, kind, passThrough = false) => {
    const { rows } = await db.query(
      'INSERT INTO ledger_account (tenant_id, code, name, kind, is_pass_through) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [tenantId, code, name, kind, passThrough],
    );
    return rows[0].id;
  };

  const accounts = {
    bank: await account('1100', 'Bank', 'asset'),
    receivable: await account('1200', 'Fees receivable', 'asset'),
    // Tuition the school owns.
    tuition: await account('4000', 'Tuition income', 'income'),
    // A board's fee: collected, never earned.
    boardHeld: await account('2100', 'Examination fees held', 'liability', true),
    // A vendor's share of a marketplace order.
    vendorHeld: await account('2200', 'Vendor payable', 'liability', true),
    commission: await account('4100', 'Marketplace commission', 'income'),
    gst: await account('2300', 'GST payable', 'liability'),
  };

  return { tenantId, branchId, clerkId: clerk.rows[0].id, accounts, stamp };
}

const entry = async (s, over = {}) => {
  const { rows } = await db.query(
    `INSERT INTO journal_entry
       (tenant_id, branch_id, narration, source_type, source_id, entry_date)
     VALUES ($1, $2, $3, $4, $5, coalesce($6::date, current_date)) RETURNING id`,
    [
      s.tenantId,
      s.branchId,
      over.narration ?? 'Term 1 tuition received',
      over.sourceType ?? null,
      over.sourceId ?? null,
      over.date ?? null,
    ],
  );
  return rows[0].id;
};

const line = (s, entryId, accountId, side, paise, over = {}) =>
  db.query(
    `INSERT INTO journal_line
       (tenant_id, entry_id, account_id, debit_paise, credit_paise, tax_treatment, tax_rate_bps, memo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      s.tenantId,
      entryId,
      accountId,
      side === 'debit' ? paise : 0,
      side === 'credit' ? paise : 0,
      over.treatment ?? 'not_applicable',
      over.rate ?? 0,
      over.memo ?? null,
    ],
  );

const post = (s, entryId) =>
  db.query(
    "UPDATE journal_entry SET posted_at = now(), posted_by_user_id = $2, posted_by_label = 'Fatima Sheikh' WHERE id = $1",
    [entryId, s.clerkId],
  );

const balance = async (accountId) => {
  const { rows } = await db.query('SELECT ledger_balance($1) AS b', [accountId]);
  return Number(rows[0].b);
};

/** A whole posting, in one transaction, the way an application would write it. */
async function posting(s, lines, over = {}) {
  await db.query('BEGIN');
  try {
    const id = await entry(s, over);
    for (const [accountId, side, paise, extra] of lines) {
      await line(s, id, accountId, side, paise, extra ?? {});
    }
    await post(s, id);
    await db.query('COMMIT');
    return id;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

// -------------------------------------------------------------- it balances

test('a balanced posting commits', async () => {
  const s = await school();
  const id = await posting(s, [
    [s.accounts.bank, 'debit', 4500000],
    [s.accounts.tuition, 'credit', 4500000, { treatment: 'exempt' }],
  ]);

  const { rows } = await db.query('SELECT posted_at FROM journal_entry WHERE id = $1', [id]);
  assert.ok(rows[0].posted_at);
  assert.equal(await balance(s.accounts.bank), 4500000);
  // Income rises on the credit side, so it reads positive without anybody
  // remembering to flip the sign.
  assert.equal(await balance(s.accounts.tuition), 4500000);
});

test('an entry that does not balance cannot commit', async () => {
  // Not "the application takes care to balance it". An unbalanced ledger is
  // not a ledger with a bug in it; it is not a ledger.
  const s = await school();
  await assert.rejects(
    () =>
      posting(s, [
        [s.accounts.bank, 'debit', 4500000],
        [s.accounts.tuition, 'credit', 4000000],
      ]),
    /does not balance/,
  );
});

test('the check arrives at commit, not at the statement', async () => {
  // This is what deferring buys, and it is the difference between double entry
  // being writable and not: after the first line every entry is unbalanced by
  // definition, so a per-statement check would refuse every posting there is.
  //
  // The proof is where the error lands. Each INSERT succeeds; COMMIT is what
  // refuses.
  const s = await school();
  await db.query('BEGIN');
  try {
    const id = await entry(s);
    // Both of these go in without complaint, and together they do not balance.
    await line(s, id, s.accounts.bank, 'debit', 4500000);
    await line(s, id, s.accounts.tuition, 'credit', 4000000);
    await post(s, id);

    await assert.rejects(() => db.query('COMMIT'), /does not balance/);
  } finally {
    await db.query('ROLLBACK').catch(() => undefined);
  }

  // And nothing survived it.
  assert.equal(await balance(s.accounts.bank), 0);
});

test('a posted entry is checked again when it is posted, not only as lines arrive', async () => {
  // Two triggers cover the same rule from opposite sides: one fires as lines
  // change, one as the entry is posted. Either alone leaves a door - lines
  // written into a draft that is posted later, or an entry posted with no
  // lines at all.
  const s = await school();
  await db.query('BEGIN');
  try {
    const id = await entry(s);
    await post(s, id);
    await assert.rejects(() => db.query('COMMIT'), /cannot be posted/);
  } finally {
    await db.query('ROLLBACK').catch(() => undefined);
  }
});

test('one line is not double entry', async () => {
  const s = await school();
  await assert.rejects(
    () => posting(s, [[s.accounts.bank, 'debit', 1000]]),
    /line\(s\)|needs at least two/,
  );
});

test('a line must be one side or the other, never both and never neither', async () => {
  const s = await school();
  const id = await entry(s);
  await assert.rejects(
    () =>
      db.query(
        `INSERT INTO journal_line (tenant_id, entry_id, account_id, debit_paise, credit_paise)
         VALUES ($1, $2, $3, 500, 500)`,
        [s.tenantId, id, s.accounts.bank],
      ),
    (e) => e.constraint === 'journal_line_one_side',
  );
  await assert.rejects(
    () =>
      db.query(
        `INSERT INTO journal_line (tenant_id, entry_id, account_id, debit_paise, credit_paise)
         VALUES ($1, $2, $3, 0, 0)`,
        [s.tenantId, id, s.accounts.bank],
      ),
    (e) => e.constraint === 'journal_line_one_side',
  );
});

test('a draft may be unbalanced, because a draft is not in the books', async () => {
  const s = await school();
  const id = await entry(s);
  await line(s, id, s.accounts.bank, 'debit', 1000);
  // Never posted, so nothing to check - and nothing in any balance.
  assert.equal(await balance(s.accounts.bank), 0);
});

// ------------------------------------------------------- the three kinds of money

test('tuition the school owns is income, and exempt', async () => {
  // "Tuition exempt, marketplace taxable."
  const s = await school();
  await posting(s, [
    [s.accounts.bank, 'debit', 4500000],
    [s.accounts.tuition, 'credit', 4500000, { treatment: 'exempt' }],
  ]);
  assert.equal(await balance(s.accounts.tuition), 4500000);
});

test("a board's fee is a liability on arrival, not income", async () => {
  // The school is holding it. Booking it as income overstates what the school
  // earned and understates what it owes, and both are wrong in the same
  // return.
  const s = await school();
  await posting(s, [
    [s.accounts.bank, 'debit', 120000],
    [s.accounts.boardHeld, 'credit', 120000],
  ]);

  assert.equal(await balance(s.accounts.boardHeld), 120000);
  assert.equal(await balance(s.accounts.tuition), 0);

  const { rows } = await db.query(
    'SELECT is_pass_through FROM ledger_account WHERE id = $1',
    [s.accounts.boardHeld],
  );
  assert.equal(rows[0].is_pass_through, true);
});

test('a marketplace order splits into a vendor payable, a commission and its tax', async () => {
  // The posting the escrow non-negotiable actually produces: money arrives,
  // most of it is somebody else's, our share is income and carries GST.
  const s = await school();
  await posting(
    s,
    [
      [s.accounts.bank, 'debit', 118000],
      [s.accounts.vendorHeld, 'credit', 100000],
      [s.accounts.commission, 'credit', 15254, { treatment: 'taxable', rate: 1800 }],
      // The tax is a line, not a column.
      [s.accounts.gst, 'credit', 2746],
    ],
    { narration: 'Marketplace order 4471', sourceType: 'order', sourceId: randomUUID() },
  );

  assert.equal(await balance(s.accounts.vendorHeld), 100000);
  assert.equal(await balance(s.accounts.commission), 15254);
  assert.equal(await balance(s.accounts.gst), 2746);
  // And the bank holds all of it, most of it not ours.
  assert.equal(await balance(s.accounts.bank), 118000);
});

test('a taxable line carries a rate and an exempt one may not', async () => {
  // A zero in a tax column is not an answer to "why was there no tax on this".
  const s = await school();
  const id = await entry(s);
  await assert.rejects(
    () => line(s, id, s.accounts.commission, 'credit', 1000, { treatment: 'taxable', rate: 0 }),
    (e) => e.constraint === 'journal_line_rate_matches_treatment',
  );
  await assert.rejects(
    () => line(s, id, s.accounts.tuition, 'credit', 1000, { treatment: 'exempt', rate: 1800 }),
    (e) => e.constraint === 'journal_line_rate_matches_treatment',
  );
});

test('a rate is basis points, and not a percentage anybody can mistype as 18000', async () => {
  const s = await school();
  const id = await entry(s);
  await assert.rejects(
    () => line(s, id, s.accounts.commission, 'credit', 1000, { treatment: 'taxable', rate: 18000 }),
    (e) => e.constraint === 'journal_line_rate_sane',
  );
});

// ---------------------------------------------------------------- once posted

test('a posted entry cannot be edited', async () => {
  // Editing the original leaves neither the mistake nor the fix visible.
  const s = await school();
  const id = await posting(s, [
    [s.accounts.bank, 'debit', 1000],
    [s.accounts.tuition, 'credit', 1000],
  ]);

  await assert.rejects(
    () => db.query("UPDATE journal_entry SET narration = 'Something else' WHERE id = $1", [id]),
    /only a reversal may change/,
  );
  await assert.rejects(
    () => db.query("UPDATE journal_entry SET entry_date = '2020-01-01' WHERE id = $1", [id]),
    /only a reversal may change/,
  );
});

test('a posted entry cannot be deleted', async () => {
  const s = await school();
  const id = await posting(s, [
    [s.accounts.bank, 'debit', 1000],
    [s.accounts.tuition, 'credit', 1000],
  ]);
  await assert.rejects(
    () => db.query('DELETE FROM journal_entry WHERE id = $1', [id]),
    /is posted and cannot be deleted/,
  );
});

test('its lines cannot be changed either, nor new ones added', async () => {
  // The obvious way round an immutable header.
  const s = await school();
  const id = await posting(s, [
    [s.accounts.bank, 'debit', 1000],
    [s.accounts.tuition, 'credit', 1000],
  ]);

  await assert.rejects(
    () => db.query('UPDATE journal_line SET debit_paise = 99 WHERE entry_id = $1 AND debit_paise > 0', [id]),
    /its lines cannot be changed/,
  );
  await assert.rejects(
    () => db.query('DELETE FROM journal_line WHERE entry_id = $1', [id]),
    /its lines cannot be changed/,
  );
  await assert.rejects(
    () => line(s, id, s.accounts.gst, 'credit', 1),
    /no line may be added/,
  );
});

test('an unposted draft can still be corrected and thrown away', async () => {
  const s = await school();
  const id = await entry(s);
  await line(s, id, s.accounts.bank, 'debit', 1000);
  await db.query('UPDATE journal_line SET debit_paise = 2000 WHERE entry_id = $1', [id]);
  await db.query('DELETE FROM journal_entry WHERE id = $1', [id]);

  const { rows } = await db.query('SELECT 1 FROM journal_entry WHERE id = $1', [id]);
  assert.equal(rows.length, 0);
});

test('a mistake is fixed by a reversal that says why', async () => {
  const s = await school();
  const wrong = await posting(s, [
    [s.accounts.bank, 'debit', 4500000],
    [s.accounts.tuition, 'credit', 4500000],
  ]);

  await db.query('BEGIN');
  const fix = await entry(s, { narration: 'Reversal of term 1 tuition' });
  await db.query(
    "UPDATE journal_entry SET reverses_id = $2, reversal_reason = 'Posted against the wrong child' WHERE id = $1",
    [fix, wrong],
  );
  await line(s, fix, s.accounts.tuition, 'debit', 4500000);
  await line(s, fix, s.accounts.bank, 'credit', 4500000);
  await post(s, fix);
  await db.query('COMMIT');

  // Both entries stand, and the accounts are back to nothing.
  assert.equal(await balance(s.accounts.bank), 0);
  assert.equal(await balance(s.accounts.tuition), 0);
  const { rows } = await db.query('SELECT count(*)::int AS n FROM journal_entry WHERE tenant_id = $1', [
    s.tenantId,
  ]);
  assert.equal(rows[0].n, 2);
});

test('a reversal must say what it reverses and why', async () => {
  const s = await school();
  const wrong = await posting(s, [
    [s.accounts.bank, 'debit', 1000],
    [s.accounts.tuition, 'credit', 1000],
  ]);
  const fix = await entry(s);
  await assert.rejects(
    () => db.query('UPDATE journal_entry SET reverses_id = $2 WHERE id = $1', [fix, wrong]),
    (e) => e.constraint === 'journal_entry_reversal_has_a_reason',
  );
});

test('an entry cannot be reversed twice', async () => {
  const s = await school();
  const wrong = await posting(s, [
    [s.accounts.bank, 'debit', 1000],
    [s.accounts.tuition, 'credit', 1000],
  ]);
  const one = await entry(s);
  await db.query(
    "UPDATE journal_entry SET reverses_id = $2, reversal_reason = 'wrong child' WHERE id = $1",
    [one, wrong],
  );
  const two = await entry(s);
  await assert.rejects(
    () =>
      db.query(
        "UPDATE journal_entry SET reverses_id = $2, reversal_reason = 'again' WHERE id = $1",
        [two, wrong],
      ),
    (e) => e.constraint === 'journal_entry_reverses_unique',
  );
});

test('a posted entry names who posted it, in a form that survives their leaving', async () => {
  const s = await school();
  await posting(s, [
    [s.accounts.bank, 'debit', 1000],
    [s.accounts.tuition, 'credit', 1000],
  ]);
  await db.query('DELETE FROM app_user WHERE id = $1', [s.clerkId]);

  const { rows } = await db.query(
    'SELECT posted_by_user_id, posted_by_label FROM journal_entry WHERE tenant_id = $1',
    [s.tenantId],
  );
  assert.equal(rows[0].posted_by_user_id, null);
  assert.equal(rows[0].posted_by_label, 'Fatima Sheikh');
});

// ---------------------------------------------------------------- balances

test('a balance is read from the lines, not from a running total', async () => {
  // A stored balance is a second copy of the truth, and the day it disagrees
  // nobody can tell which is wrong.
  const s = await school();
  await posting(s, [
    [s.accounts.bank, 'debit', 1000],
    [s.accounts.tuition, 'credit', 1000],
  ]);
  await posting(s, [
    [s.accounts.bank, 'debit', 500],
    [s.accounts.tuition, 'credit', 500],
  ]);
  assert.equal(await balance(s.accounts.bank), 1500);
});

test('a balance as at a date ignores what came after it', async () => {
  // The number a school puts in front of an auditor for a closed year.
  const s = await school();
  await posting(
    s,
    [
      [s.accounts.bank, 'debit', 1000],
      [s.accounts.tuition, 'credit', 1000],
    ],
    { date: '2026-03-31' },
  );
  await posting(
    s,
    [
      [s.accounts.bank, 'debit', 700],
      [s.accounts.tuition, 'credit', 700],
    ],
    { date: '2026-04-01' },
  );

  const { rows } = await db.query('SELECT ledger_balance($1, $2::date) AS b', [
    s.accounts.bank,
    '2026-03-31',
  ]);
  assert.equal(Number(rows[0].b), 1000);
});

test('an unposted draft is in nobody’s balance', async () => {
  const s = await school();
  const id = await entry(s);
  await line(s, id, s.accounts.bank, 'debit', 9999);
  await line(s, id, s.accounts.tuition, 'credit', 9999);
  assert.equal(await balance(s.accounts.bank), 0);
});

test('the books sum to zero, and say so', async () => {
  // The one number worth checking on a schedule. If it is ever false,
  // something bypassed the posting rules and the accounts stopped being
  // evidence.
  const s = await school();
  await posting(s, [
    [s.accounts.bank, 'debit', 118000],
    [s.accounts.vendorHeld, 'credit', 100000],
    [s.accounts.commission, 'credit', 15254, { treatment: 'taxable', rate: 1800 }],
    [s.accounts.gst, 'credit', 2746],
  ]);
  const { rows } = await db.query('SELECT ledger_is_balanced($1) AS ok', [s.tenantId]);
  assert.equal(rows[0].ok, true);
});

// ---------------------------------------------------- isolation and grants

test("one school cannot post into another school's accounts", async () => {
  const a = await school();
  const b = await school();
  const id = await entry(a);
  await assert.rejects(
    () => line(a, id, b.accounts.bank, 'debit', 1000),
    (e) => e.constraint === 'journal_line_account_same_tenant',
  );
});

test("one school cannot read another school's books", async () => {
  const a = await school();
  const b = await school();
  await posting(a, [
    [a.accounts.bank, 'debit', 1000],
    [a.accounts.tuition, 'credit', 1000],
  ]);
  await posting(b, [
    [b.accounts.bank, 'debit', 2000],
    [b.accounts.tuition, 'credit', 2000],
  ]);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', a.tenantId]);
    const { rows } = await app.query('SELECT tenant_id FROM journal_entry');
    assert.ok(rows.length > 0, 'the policy hid the school its own books');
    for (const row of rows) assert.equal(row.tenant_id, a.tenantId);
  } finally {
    await app.query('ROLLBACK');
  }
});

test('the application cannot delete a journal row at all', async () => {
  const s = await school();

  // One transaction each: the first refusal aborts its transaction, and every
  // statement after that comes back as "transaction is aborted" rather than as
  // the permission error the test is actually about.
  for (const table of ['journal_entry', 'journal_line']) {
    await app.query('BEGIN');
    try {
      await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', s.tenantId]);
      await assert.rejects(
        () => app.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [s.tenantId]),
        /permission denied/i,
        `${table} is deletable by the application`,
      );
    } finally {
      await app.query('ROLLBACK');
    }
  }
});

// -------------------------------------------------------- the chart itself

test('an account code is unique in a school and reusable across schools', async () => {
  const a = await school();
  const b = await school();
  await assert.rejects(
    () =>
      db.query("INSERT INTO ledger_account (tenant_id, code, name, kind) VALUES ($1, '1100', 'Bank', 'asset')", [
        a.tenantId,
      ]),
    (e) => e.constraint === 'ledger_account_code_unique',
  );
  await db.query(
    "INSERT INTO ledger_account (tenant_id, code, name, kind) VALUES ($1, '9999', 'Suspense', 'asset')",
    [b.tenantId],
  );
});

test('a kind nobody defined is refused', async () => {
  const s = await school();
  await assert.rejects(
    () =>
      db.query("INSERT INTO ledger_account (tenant_id, code, name, kind) VALUES ($1, '5000', 'X', 'profit')", [
        s.tenantId,
      ]),
    (e) => e.constraint === 'ledger_account_kind_known',
  );
});

test('an account in use cannot be deleted out from under its history', async () => {
  const s = await school();
  await posting(s, [
    [s.accounts.bank, 'debit', 1000],
    [s.accounts.tuition, 'credit', 1000],
  ]);
  await assert.rejects(
    () => db.query('DELETE FROM ledger_account WHERE id = $1', [s.accounts.bank]),
    (e) => e.constraint === 'journal_line_account_same_tenant',
  );
});

test('debits increase assets and expenses, credits increase the rest', async () => {
  // Written down once, because getting it backwards produces numbers that look
  // plausible and are the wrong sign.
  const { rows } = await db.query(
    `SELECT ledger_debit_is_positive('asset') AS a,
            ledger_debit_is_positive('expense') AS e,
            ledger_debit_is_positive('income') AS i,
            ledger_debit_is_positive('liability') AS l,
            ledger_debit_is_positive('equity') AS q`,
  );
  const [r] = rows;
  assert.deepEqual([r.a, r.e, r.i, r.l, r.q], [true, true, false, false, false]);
});
