import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The library demo seed (S4-API-134), run for real against a throwaway
 * database after the school seed, as `pnpm seed:library` runs on a laptop.
 */
const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const SEED = join(HERE, '..', 'dist', 'scripts', 'seed.js');
const LIBRARY = join(HERE, '..', 'dist', 'scripts', 'seed-library.js');
const ROOT = join(HERE, '..', '..', '..');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_seedlib_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const url = new URL(ADMIN);
url.pathname = `/${dbName}`;

let db;

const exec = (script, args = [], extraEnv = {}) =>
  run(process.execPath, [script, ...args], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_MIGRATION_URL: url.toString(), ...extraEnv },
  });

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const count = async (sql, params = []) => Number((await one(sql, params)).c);

const GREENWOOD = "(SELECT id FROM tenant WHERE slug = 'greenwood-public')";

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  await migrate({ databaseUrl: url.toString(), dir: join(ROOT, 'db', 'migrations') });
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  await exec(SEED);
});

test.after(async () => {
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test('it fills every campus of the demo school with a catalogue, loans and holds', async () => {
  const { stdout } = await exec(LIBRARY);
  assert.match(stdout, /Library demo for greenwood-public/);

  const campuses = await db.query(
    `SELECT b.code,
            (SELECT count(*) FROM library_title t WHERE t.branch_id = b.id) AS titles,
            (SELECT count(*) FROM library_copy c WHERE c.branch_id = b.id) AS copies,
            (SELECT count(*) FROM library_loan l WHERE l.branch_id = b.id AND l.returned_on IS NULL) AS open,
            (SELECT count(*) FROM library_loan l WHERE l.branch_id = b.id AND l.returned_on IS NOT NULL) AS returned,
            (SELECT count(*) FROM library_hold h WHERE h.branch_id = b.id) AS holds,
            (SELECT count(*) FROM library_policy p WHERE p.branch_id = b.id) AS policies
       FROM branch b WHERE b.tenant_id = ${GREENWOOD} ORDER BY b.code`,
  );
  assert.equal(campuses.rows.length, 2);
  for (const c of campuses.rows) {
    assert.ok(Number(c.titles) >= 40, `${c.code} has a catalogue`);
    assert.ok(Number(c.copies) > Number(c.titles), `${c.code} has more copies than titles`);
    assert.ok(Number(c.open) >= 15, `${c.code} has books out`);
    assert.ok(Number(c.returned) >= 30, `${c.code} has a returned history`);
    assert.ok(Number(c.holds) >= 4, `${c.code} has holds`);
    assert.equal(Number(c.policies), 1, `${c.code} has a loan policy`);
  }
});

test('the books out are due tomorrow, later, and overdue, and staff borrow too', async () => {
  const open = `FROM library_loan WHERE tenant_id = ${GREENWOOD} AND returned_on IS NULL`;
  assert.ok((await count(`SELECT count(*) c ${open} AND due_on = current_date + 1`)) >= 2);
  assert.ok((await count(`SELECT count(*) c ${open} AND due_on > current_date + 1`)) >= 5);
  assert.ok((await count(`SELECT count(*) c ${open} AND due_on < current_date`)) >= 5);
  assert.ok((await count(`SELECT count(*) c ${open} AND renewals = 1`)) >= 1);
  assert.ok((await count(`SELECT count(*) c ${open} AND staff_id IS NOT NULL`)) >= 1);
});

test('fines are due, settled and waived, and the lost copy owes its price', async () => {
  for (const state of ['due', 'settled', 'waived']) {
    assert.ok(
      (await count(`SELECT count(*) c FROM library_loan WHERE tenant_id = ${GREENWOOD} AND fine_state = $1`, [state])) >= 1,
      `some fine is ${state}`,
    );
  }
  const lost = await one(
    `SELECT l.fine_paise, c.price_paise, c.status FROM library_loan l JOIN library_copy c ON c.id = l.copy_id
      WHERE l.tenant_id = ${GREENWOOD} AND l.outcome = 'lost' LIMIT 1`,
  );
  assert.ok(lost, 'a copy was lost');
  assert.equal(lost.status, 'lost');
  assert.ok(lost.fine_paise >= lost.price_paise);
  assert.ok((await count(`SELECT count(*) c FROM library_copy WHERE tenant_id = ${GREENWOOD} AND status = 'withdrawn' AND status_note IS NOT NULL`)) >= 1);
});

test('every copy says what its loans and holds say', async () => {
  // The catalogue reads copy.status, the desk reads the loans: they must agree.
  assert.equal(
    await count(
      `SELECT count(*) c FROM library_copy c WHERE c.tenant_id = ${GREENWOOD}
          AND (c.status = 'on_loan') <> EXISTS (SELECT 1 FROM library_loan l WHERE l.copy_id = c.id AND l.returned_on IS NULL)`,
    ),
    0,
  );
  assert.equal(
    await count(
      `SELECT count(*) c FROM library_copy c WHERE c.tenant_id = ${GREENWOOD}
          AND (c.status = 'on_hold') <> EXISTS (SELECT 1 FROM library_hold h WHERE h.copy_id = c.id AND h.state = 'ready')`,
    ),
    0,
  );
  // No copy is lent twice at once, open or in the past.
  assert.equal(
    await count(
      `SELECT count(*) c FROM library_loan a JOIN library_loan b
          ON a.copy_id = b.copy_id AND a.id < b.id
         AND daterange(a.issued_on, coalesce(a.returned_on, current_date), '[]')
             && daterange(b.issued_on, coalesce(b.returned_on, current_date), '[]')
       WHERE a.tenant_id = ${GREENWOOD}`,
    ),
    0,
  );
  // Nobody holds more than the campus lets them.
  assert.equal(
    await count(
      `SELECT count(*) c FROM (
         SELECT coalesce(l.student_id, l.staff_id) AS who, count(*) AS n, max(p.max_open_loans) AS cap
           FROM library_loan l JOIN library_policy p ON p.branch_id = l.branch_id
          WHERE l.tenant_id = ${GREENWOOD} AND l.returned_on IS NULL GROUP BY 1) x WHERE n > cap`,
    ),
    0,
  );
  const states = await db.query(
    `SELECT DISTINCT state FROM library_hold WHERE tenant_id = ${GREENWOOD} ORDER BY state`,
  );
  assert.deepEqual(states.rows.map((r) => r.state), ['cancelled', 'fulfilled', 'ready', 'waiting']);
});

test('each campus gets its racks, its books stand on them by subject and language, and a few new arrivals wait to be shelved', async () => {
  const racks = await db.query(
    `SELECT b.code AS campus, count(r.id) AS racks FROM branch b JOIN library_rack r ON r.branch_id = b.id
      WHERE b.tenant_id = ${GREENWOOD} GROUP BY b.code ORDER BY b.code`,
  );
  assert.deepEqual(racks.rows.map((r) => Number(r.racks)), [7, 7]);
  const unshelved = await count(`SELECT count(*) c FROM library_copy WHERE tenant_id = ${GREENWOOD} AND rack_id IS NULL`);
  assert.equal(unshelved, 6, 'three new arrivals a campus');
  const wrong = await count(
    `SELECT count(*) c FROM library_copy c JOIN library_title t ON t.id = c.title_id JOIN library_rack r ON r.id = c.rack_id
      WHERE c.tenant_id = ${GREENWOOD}
        AND ((t.language = 'Tamil' AND r.code <> 'T1') OR (t.language = 'Hindi' AND r.code <> 'H1')
             OR (t.language = 'English' AND t.subject = 'Fiction' AND r.code <> 'A1')
             OR c.shelf > r.shelves OR c.shelf IS NULL)`,
  );
  assert.equal(wrong, 0, 'every shelved copy is on the rack for its kind, on a shelf it has');
});

test('a campus seeded before racks gets them, and only the seed’s own books are placed', async () => {
  const north = await one(`SELECT id FROM branch WHERE tenant_id = ${GREENWOOD} AND code = 'NORTH'`);
  const mine = await one(
    `INSERT INTO library_title (tenant_id, branch_id, title, created_by_label) VALUES (${GREENWOOD}, $1, 'A librarian''s book', 'Librarian') RETURNING id`,
    [north.id],
  );
  await db.query(`INSERT INTO library_copy (tenant_id, branch_id, title_id, accession_no) VALUES (${GREENWOOD}, $1, $2, 'LIB-1')`, [north.id, mine.id]);
  await db.query(`UPDATE library_copy SET rack_id = NULL, shelf = NULL WHERE branch_id = $1`, [north.id]);
  await db.query(`DELETE FROM library_rack WHERE branch_id = $1`, [north.id]);
  const { stdout } = await exec(LIBRARY);
  assert.match(stdout, /Mogappair Campus: already has a library, left alone; put up 7 racks and shelved \d+ of its copies/);
  assert.equal((await one("SELECT rack_id FROM library_copy WHERE accession_no = 'LIB-1'")).rack_id, null, 'a librarian’s copy is never moved');
});

test('running it again leaves a campus that has a library alone', async () => {
  const before = await count(`SELECT count(*) c FROM library_copy WHERE tenant_id = ${GREENWOOD}`);
  const { stdout } = await exec(LIBRARY, ['greenwood-public']);
  assert.match(stdout, /already has a library, left alone/);
  assert.equal(await count(`SELECT count(*) c FROM library_copy WHERE tenant_id = ${GREENWOOD}`), before);
});

test('it touches only the school it is named for', async () => {
  assert.equal(
    await count(`SELECT count(*) c FROM library_title WHERE tenant_id <> ${GREENWOOD}`),
    0,
    'no other school gets books',
  );
});

test('an unknown school is refused, and so is production', async () => {
  await assert.rejects(exec(LIBRARY, ['no-such-school']), (e) => /No school with the slug/.test(e.stderr));
  await assert.rejects(exec(LIBRARY, [], { NODE_ENV: 'production' }), (e) => /never run against production/.test(e.stderr));
});
