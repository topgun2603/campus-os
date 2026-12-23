import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The printable tax invoice and bill of supply (S2-PAY-09), over HTTP.
 *
 * Two questions run through every test. Which document is it - a bill of
 * supply for exempt tuition, a tax invoice for a taxable supply - and does it
 * carry what ADR-0012 says it carries: the number from its series, the
 * supplier's GSTIN, the place of supply and the CGST/SGST or IGST split. And
 * whose is it: a parent reads their own child's, staff by grant, and another
 * family's or another school's gets a refusal with no document behind it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_invdoc_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
// A real, checksum-valid GSTIN in Tamil Nadu (33), the one the course tests use.
const TN_GSTIN = '33AAATG0001A1ZZ';
const NO_SUCH = '00000000-0000-4000-8000-000000000000';

let owner;
let app;
let base;
let school;
let rival;
let paper;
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
  process.env.AUTHZ_MATRIX = MATRIX;

  paper = await import('../dist/tax/invoice-paper.js');
  school = await buildSchool('invdoc-school', 'invdoc.example', true);
  rival = await buildSchool('rival-invdoc', 'rival-invdoc.example', false);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('invdoc-school', `${who.toLowerCase()}@invdoc.example`);
  }
  token.rival = await signIn('rival-invdoc', 'principal@rival-invdoc.example');
  token.rivalMum = await signIn('rival-invdoc', 'ashamum@rival-invdoc.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function fetchDoc(who, path) {
  const response = await fetch(`${base}${path}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  return { status: response.status, headers: response.headers, text: await response.text() };
}

const feeDoc = (who, id, query = '') => fetchDoc(who, `/v1/finance/invoices/${id}/document${query}`);
const courseDoc = (who, id, query = '') => fetchDoc(who, `/v1/learning/purchases/${id}/document${query}`);

/**
 * One school.
 *
 *   principal    no scope: the school
 *   accounts     the accounts preset on the campus
 *   teacherA     class teacher of 10-A
 *   ashaMum      parent, guardian of Asha
 *   vikramDad    parent, guardian of Vikram
 *   asha         pupil, Asha's own login
 *
 * The registered school (Tamil Nadu GSTIN) has an exempt series and a taxable
 * one. Its bills are: tuition on the exempt series, an odd-paise taxable bill
 * inside Tamil Nadu (CGST and SGST), the same taxable bill placed in Karnataka
 * (IGST), a bill from before the series (no number from a series, no GSTIN), a
 * voided one, and a draft.
 */
async function buildSchool(slug, domain, registered) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    slug,
    `${slug} & Sons <School>`,
  ]);
  const tenantId = t.rows[0].id;
  if (registered) {
    await owner.query('UPDATE tenant SET gstin = $2, state_code = $3 WHERE id = $1', [
      tenantId,
      TN_GSTIN,
      '33',
    ]);
  }
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId, YEAR],
  );

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id',
      [tenantId, key],
    );
    roles[key] = rows[0].id;
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const user = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    accounts: await user('accounts'),
    teacherA: await user('teacherA'),
    ashaMum: await user('ashaMum'),
    vikramDad: await user('vikramDad'),
    asha: await user('asha'),
  };

  const section = {};
  for (const letter of ['A', 'B']) {
    const s = await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, c.rows[0].id, letter, letter === 'A' ? people.teacherA : null],
    );
    section[letter] = s.rows[0].id;
  }
  const student = async (fullName, admissionNo, sectionId, userId = null) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, admissionNo, fullName, sectionId, userId],
    );
    return rows[0].id;
  };
  const students = {
    asha: await student('Asha Menon', 'ADM-0001', section.A, people.asha),
    vikram: await student('Vikram Rao', 'ADM-0003', section.B),
  };
  for (const [studentId, guardian] of [
    [students.asha, people.ashaMum],
    [students.vikram, people.vikramDad],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Parent')`,
      [tenantId, studentId, guardian],
    );
  }
  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.accounts, roles.accounts, branchId, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.ashaMum, roles.parent, branchId, { own_children: true });
  await grant(people.vikramDad, roles.parent, branchId, { own_children: true });
  await grant(people.asha, roles.pupil, branchId, { own_record: true });

  const head = async (key, name, ordinal) => {
    const { rows } = await owner.query(
      'INSERT INTO fee_head (tenant_id, key, name, ordinal) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, name, ordinal],
    );
    return rows[0].id;
  };
  const heads = { tuition: await head('tuition', 'Tuition', 1), kit: await head('kit', 'Uniform & kit', 2) };

  const series = {};
  for (const [supply, prefix] of [['exempt', 'FE'], ['taxable', 'TX']]) {
    const { rows } = await owner.query(
      `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, supply, YEAR, prefix],
    );
    series[supply] = rows[0].id;
  }

  // Numbered the way the API numbers: from the series' own counter.
  let instalment = 0;
  const invoice = async (studentId, number, lines, { status = 'issued', supply = null, tax = 0, place = null, concession = 0 } = {}) => {
    const { rows } = await owner.query(
      `INSERT INTO invoice
         (tenant_id, branch_id, student_id, number, academic_year, instalment_no, issued_on,
          due_on, status, series_id, serial, tax_paise, place_of_supply)
       VALUES ($1, $2, $3, $4, $5, ${++instalment}, DATE '2026-06-01', DATE '2026-06-30', $6, $7, $8, $9, $10)
       RETURNING id`,
      [
        tenantId, branchId, studentId, number, YEAR, status,
        supply ? series[supply] : null,
        supply ? Number(number.replace(/\D/g, '').slice(-3)) : null,
        tax, place,
      ],
    );
    const id = rows[0].id;
    for (const [key, description, paise] of lines) {
      await owner.query(
        `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
         VALUES ($1, $2, $3, $4, $5)`,
        [tenantId, id, heads[key], description, paise],
      );
    }
    if (concession) {
      await owner.query(
        `INSERT INTO invoice_concession (tenant_id, invoice_id, kind, amount_paise, reason, granted_by_label)
         VALUES ($1, $2, 'sibling', $3, 'second child', 'principal')`,
        [tenantId, id, concession],
      );
    }
    return id;
  };

  const inv = {
    // Exempt tuition, numbered from the exempt series. A registered school's
    // is a bill of supply that still carries its GSTIN.
    tuition: await invoice(students.asha, 'FE/2026/001', [['tuition', 'Tuition, first instalment', 1500000]], {
      supply: 'exempt',
      concession: 100000,
    }),
    // Taxable, inside Tamil Nadu: 5 paise of tax is odd, so the halves differ.
    // Only a registered school can issue one; the database refuses the rest.
    ...(registered
      ? {
          kit: await invoice(students.asha, 'TX/2026/002', [['kit', 'Uniform & kit', 1180005]], {
            supply: 'taxable',
            tax: 180005,
            place: '33',
          }),
          // The same, placed in Karnataka: IGST.
          kitAway: await invoice(students.asha, 'TX/2026/003', [['kit', 'Uniform & kit', 1180005]], {
            supply: 'taxable',
            tax: 180005,
            place: '29',
          }),
        }
      : {}),
    // Raised before series existed: no series, no number from one.
    old: await invoice(students.asha, 'OLD-7', [['tuition', 'Tuition, term 3', 900000]]),
    voided: await invoice(students.asha, 'FE/2026/004', [['tuition', 'Late fee', 50000]], { supply: 'exempt' }),
    draft: await invoice(students.asha, 'DRAFT-1', [['tuition', 'Tuition, term 4', 1000000]], { status: 'draft' }),
    vikram: await invoice(students.vikram, 'FE/2026/005', [['tuition', 'Tuition, first instalment', 1500000]], {
      supply: 'exempt',
    }),
  };
  await owner.query("UPDATE invoice SET status = 'void', void_reason = 'twice' WHERE id = $1", [inv.voided]);

  if (!registered) return { tenantId, branchId, students, people, inv, orders: {} };

  // A paid, numbered course order: taxable at 18%, bought by Asha's mother.
  const course = (
    await owner.query(
      `INSERT INTO course (tenant_id, branch_id, title, academic_year, owner_user_id, status, published_at)
       VALUES ($1, $2, 'Quadratics <masterclass>', $3, $4, 'published', now()) RETURNING id`,
      [tenantId, branchId, YEAR, people.principal],
    )
  ).rows[0].id;
  const listing = (
    await owner.query(
      `INSERT INTO course_listing
         (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
          creator_user_id, creator_share_bp, on_sale)
       VALUES ($1, $2, $3, 49900, 1800, '999293', $4, 7000, true) RETURNING id`,
      [tenantId, branchId, course, people.principal],
    )
  ).rows[0].id;
  const order = async (status, place) =>
    (
      await owner.query(
        `INSERT INTO course_order
           (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, for_student_id, seats,
            unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac,
            creator_user_id, creator_share_bp, creator_paise, school_paise, idempotency_key,
            status, series_id, serial, invoice_number, invoiced_on, paid_at, place_of_supply,
            split_state, refunded_at, refund_reason)
         VALUES ($1, $2, $3, $4, 'student', $5, $6, 1, 49900, 49900, 1800, 8982, 58882, '999293',
                 $7, 7000, 34930, 14970, $8, $9, $10, $11, $12, DATE '2026-07-01', now(), $13,
                 $14, $15, $16)
         RETURNING id`,
        [
          tenantId, branchId, course, listing, people.ashaMum, students.asha, people.principal,
          randomUUID(), status, series.taxable,
          status === 'refunded' ? 20 : 10, status === 'refunded' ? 'TX/2026/0020' : 'TX/2026/0010',
          place, status === 'refunded' ? 'reversed' : 'held',
          status === 'refunded' ? new Date() : null,
          status === 'refunded' ? 'changed their mind' : null,
        ],
      )
    ).rows[0].id;
  const orders = { paid: await order('paid', null), refunded: await order('refunded', null) };
  return { tenantId, branchId, students, people, inv, orders };
}

// ================================================================ the page itself

test('tax is split in halves, the odd paisa to SGST, or all IGST across a border', () => {
  assert.deepEqual(paper.splitTax(18000, false), { cgstPaise: 9000, sgstPaise: 9000, igstPaise: 0 });
  assert.deepEqual(paper.splitTax(180005, false), { cgstPaise: 90002, sgstPaise: 90003, igstPaise: 0 });
  assert.deepEqual(paper.splitTax(180005, true), { cgstPaise: 0, sgstPaise: 0, igstPaise: 180005 });
  assert.deepEqual(paper.splitTax(0, false), { cgstPaise: 0, sgstPaise: 0, igstPaise: 0 });
  // The halves always add back to the tax, whatever its parity.
  for (const tax of [1, 2, 3, 99, 100, 12345]) {
    const s = paper.splitTax(tax, false);
    assert.equal(s.cgstPaise + s.sgstPaise, tax);
  }
});

test('a split refuses tax that is not whole paise', () => {
  assert.throws(() => paper.splitTax(-1, false), RangeError);
  assert.throws(() => paper.splitTax(1.5, false), RangeError);
  assert.throws(() => paper.splitTax(Number.NaN, true), RangeError);
});

test('rupees print with the Indian grouping, dates as day first', () => {
  assert.equal(paper.formatRupees(0), '0.00');
  assert.equal(paper.formatRupees(5), '0.05');
  assert.equal(paper.formatRupees(99999), '999.99');
  assert.equal(paper.formatRupees(100000), '1,000.00');
  assert.equal(paper.formatRupees(15000000), '1,50,000.00');
  assert.equal(paper.formatRupees(123456789), '12,34,567.89');
  assert.equal(paper.formatDate('2026-06-01'), '01/06/2026');
  assert.equal(paper.formatRate(1800), '18%');
  assert.equal(paper.formatRate(250), '2.5%');
});

test('the document is a tax invoice only when the supply is taxable', () => {
  assert.equal(paper.documentKind('taxable', 0), 'tax_invoice');
  assert.equal(paper.documentKind('exempt', 0), 'bill_of_supply');
  assert.equal(paper.documentKind(null, 0), 'bill_of_supply');
  assert.equal(paper.documentKind(null, 100), 'tax_invoice');
});

// ================================================================ a fee bill

test('exempt tuition from a registered school is a bill of supply with its GSTIN and no place of supply', async () => {
  const r = await feeDoc('ashaMum', school.inv.tuition);
  assert.equal(r.status, 200, r.text);
  assert.match(r.headers.get('content-type'), /^text\/html/);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
  assert.match(r.headers.get('content-disposition'), /filename="FE-2026-001\.html"/);
  assert.match(r.text, /<h2>Bill of Supply<\/h2>/);
  assert.match(r.text, /Supply exempt from tax/);
  assert.match(r.text, /FE\/2026\/001/);
  assert.match(r.text, new RegExp(TN_GSTIN));
  assert.doesNotMatch(r.text, /Place of supply/);
  assert.doesNotMatch(r.text, /CGST|SGST|IGST/);
  assert.match(r.text, /Tuition, first instalment/);
  assert.match(r.text, /Less: concessions/);
  // 15,000.00 less 1,000.00 of concession is the 14,000.00 owed.
  assert.match(r.text, /&#8377; 1,50,000\.00|&#8377; 15,000\.00/);
  assert.match(r.text, /Asha Menon/);
  assert.match(r.text, /ADM-0001/);
});

test('a taxable bill inside the state is a tax invoice: GSTIN, place of supply, CGST and SGST', async () => {
  const r = await feeDoc('ashaMum', school.inv.kit);
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /<h2>Tax Invoice<\/h2>/);
  assert.doesNotMatch(r.text, /Supply exempt from tax/);
  assert.match(r.text, /TX\/2026\/002/);
  assert.match(r.text, new RegExp(TN_GSTIN));
  assert.match(r.text, /33 - Tamil Nadu/);
  // 1,80,005 paise of tax: 90,002 to CGST and 90,003 to SGST.
  assert.match(r.text, /CGST<\/th><td class="n">&#8377; 900\.02/);
  assert.match(r.text, /SGST<\/th><td class="n">&#8377; 900\.03/);
  assert.doesNotMatch(r.text, /IGST/);
});

test('the same bill placed in another state is IGST, not CGST and SGST', async () => {
  const r = await feeDoc('ashaMum', school.inv.kitAway);
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /29 - Karnataka/);
  assert.match(r.text, /IGST<\/th><td class="n">&#8377; 1,800\.05/);
  assert.doesNotMatch(r.text, /CGST|SGST/);
});

test('a bill with no series prints as a bill of supply under its own number; the number is never invented', async () => {
  const r = await feeDoc('principal', school.inv.old);
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /<h2>Bill of Supply<\/h2>/);
  assert.match(r.text, /OLD-7/);
  assert.doesNotMatch(r.text, /FE\/2026|TX\/2026/);
  // Stamped with the campus's GSTIN when it was issued (0054), as a bill of supply carries it.
  assert.match(r.text, new RegExp(TN_GSTIN));
});

test('an unregistered school bills on a bill of supply with no GSTIN, and is not refused for it', async () => {
  const unregistered = await owner.query(
    `SELECT i.id FROM invoice i JOIN tenant t ON t.id = i.tenant_id
      WHERE t.slug = 'rival-invdoc' AND i.status = 'issued' LIMIT 1`,
  );
  assert.equal(unregistered.rows[0].id !== undefined, true);
  const r = await feeDoc('rival', unregistered.rows[0].id);
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /<h2>Bill of Supply<\/h2>/);
  assert.doesNotMatch(r.text, /GSTIN/);
});

test('Hindi labels print with ?lang=hi, and an unknown language or format is refused', async () => {
  const hi = await feeDoc('ashaMum', school.inv.kit, '?lang=hi');
  assert.equal(hi.status, 200, hi.text);
  assert.match(hi.text, /<html lang="hi">/);
  assert.match(hi.text, /कर चालान/);
  assert.match(hi.text, /सीजीएसटी/);
  assert.match(hi.text, /आपूर्ति का स्थान/);
  const bill = await feeDoc('ashaMum', school.inv.tuition, '?lang=hi');
  assert.match(bill.text, /आपूर्ति का बिल/);

  assert.equal((await feeDoc('ashaMum', school.inv.kit, '?lang=fr')).status, 400);
  assert.equal((await feeDoc('ashaMum', school.inv.kit, '?format=docx')).status, 400);
});

test('Tamil labels print with ?lang=ta', async () => {
  const ta = await feeDoc('ashaMum', school.inv.kit, '?lang=ta');
  assert.equal(ta.status, 200, ta.text);
  assert.match(ta.text, /<html lang="ta">/);
  assert.match(ta.text, /வரி விலைப்பட்டியல்/);
  assert.match(ta.text, /வழங்கல் இடம்/);
  assert.match(ta.text, /Noto Sans Tamil/);
  assert.doesNotMatch(ta.text, /Tax Invoice|कर चालान/);
  const bill = await feeDoc('ashaMum', school.inv.tuition, '?lang=ta');
  assert.match(bill.text, /வழங்கல் பட்டியல்/);
});

test('a voided bill still prints, stamped, and a draft is not found', async () => {
  const v = await feeDoc('ashaMum', school.inv.voided);
  assert.equal(v.status, 200, v.text);
  assert.match(v.text, /class="stamp">VOID</);
  const d = await feeDoc('ashaMum', school.inv.draft);
  assert.equal(d.status, 404);
  assert.doesNotMatch(d.text, /DRAFT-1/);
});

test('PDF answers 501 with a sentence in an image with no browser', async () => {
  const r = await feeDoc('ashaMum', school.inv.tuition, '?format=pdf');
  assert.equal(r.status, 501, r.text);
  assert.match(r.text, /HTML/);
});

test('what a person typed is escaped, never printed as markup', async () => {
  const r = await feeDoc('ashaMum', school.inv.kit);
  assert.match(r.text, /Uniform &amp; kit/);
  assert.match(r.text, /invdoc-school &amp; Sons &lt;School&gt;/);
  assert.doesNotMatch(r.text, /<School>/);
});

// ================================================================ whose it is

test('staff read by grant: the school, the campus accounts, a class teacher only their own class', async () => {
  assert.equal((await feeDoc('principal', school.inv.tuition)).status, 200);
  assert.equal((await feeDoc('accounts', school.inv.tuition)).status, 200);
  // The teacher's preset holds no invoicing cell at all.
  assert.equal((await feeDoc('teacherA', school.inv.tuition)).status, 403);
});

test('a parent reads only their own child’s bill: another family’s is refused, with no document', async () => {
  const other = await feeDoc('vikramDad', school.inv.tuition);
  assert.equal(other.status, 403);
  assert.doesNotMatch(other.text, /Asha|FE\/2026|Tuition/);
  const mine = await feeDoc('vikramDad', school.inv.vikram);
  assert.equal(mine.status, 200, mine.text);
  assert.equal((await feeDoc('ashaMum', school.inv.vikram)).status, 403);
});

test('a pupil holds no invoicing cell and reads no bill, not even their own', async () => {
  assert.equal((await feeDoc('asha', school.inv.tuition)).status, 403);
});

test('another school gets nothing: refused at the route, and zero rows under its own tenant', async () => {
  for (const who of ['rival', 'rivalMum']) {
    const r = await feeDoc(who, school.inv.tuition);
    assert.equal(r.status, 403, `${who}: ${r.text}`);
    assert.doesNotMatch(r.text, /Asha|FE\/2026/);
  }
  // Under the other school's tenant the row does not exist at all.
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [rival.tenantId]);
    const seen = await client.query('SELECT id FROM invoice WHERE id = $1', [school.inv.tuition]);
    assert.equal(seen.rowCount, 0);
    const orderSeen = await client.query('SELECT id FROM course_order WHERE id = $1', [school.orders.paid]);
    assert.equal(orderSeen.rowCount, 0);
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});

test('the route needs a sign-in, and an id that names nothing is refused like any other', async () => {
  assert.equal((await feeDoc(null, school.inv.tuition)).status, 401);
  assert.equal((await feeDoc('principal', 'not-a-uuid')).status, 400);
  assert.equal((await feeDoc('ashaMum', NO_SUCH)).status, 403);
  assert.equal((await feeDoc('principal', NO_SUCH)).status, 403);
  assert.equal((await courseDoc(null, school.orders.paid)).status, 401);
});

// ================================================================ a course purchase

test('a course purchase prints a tax invoice with the SAC, the rate and the split', async () => {
  const r = await courseDoc('ashaMum', school.orders.paid);
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /<h2>Tax Invoice<\/h2>/);
  assert.match(r.text, /TX\/2026\/0010/);
  assert.match(r.text, new RegExp(TN_GSTIN));
  assert.match(r.text, /33 - Tamil Nadu/);
  assert.match(r.text, /999293/);
  // 8,982 paise of tax at 18%: 4,491 each at 9%.
  assert.match(r.text, /CGST \(9%\)<\/th><td class="n">&#8377; 44\.91/);
  assert.match(r.text, /SGST \(9%\)<\/th><td class="n">&#8377; 44\.91/);
  assert.match(r.text, /&#8377; 588\.82/);
  assert.match(r.text, /Quadratics &lt;masterclass&gt;/);
  assert.doesNotMatch(r.text, /class="stamp"/);
});

test('a refunded purchase still prints, and says it was refunded', async () => {
  const r = await courseDoc('ashaMum', school.orders.refunded);
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /class="stamp">REFUNDED</);
});

test('a purchase is the buyer’s or the principal’s: nobody else reads it, and another school finds nothing', async () => {
  // The route needs R on course_purchases (S3-API-49), a cell the accounts preset holds.
  // Finance reads any invoiced purchase through invoicing_payments R with no scope.
  assert.equal((await courseDoc('accounts', school.orders.paid)).status, 200);
  assert.equal((await courseDoc('principal', school.orders.paid)).status, 200);
  for (const who of ['vikramDad', 'teacherA', 'rival', 'rivalMum']) {
    const r = await courseDoc(who, school.orders.paid);
    assert.equal(r.status, 404, `${who}: ${r.text}`);
    assert.doesNotMatch(r.text, /Quadratics|TX\/2026/);
  }
});

test('the accounts preset reads course invoices by a course_purchases R row, not by the LMS', async () => {
  const { readMatrix } = await import('../dist/authz/matrix.js');
  const mine = readMatrix().cells.filter((c) => c.roleKey === 'accounts');
  const level = (module) => mine.find((c) => c.module === module)?.level;
  assert.equal(level('course_purchases'), 'R');
  for (const module of ['smart_lms', 'learning_progress', 'homework_submissions']) {
    assert.equal(level(module), undefined, `accounts must not hold ${module}`);
  }
  // Not widened to writing a purchase either: that is a guardian's or staff teaching cell.
  assert.notEqual(level('course_purchases'), 'W');
  assert.equal((await courseDoc('accounts', school.orders.paid)).status, 200);
});

test('an order not yet invoiced has no document', async () => {
  const pending = (
    await owner.query(
      `INSERT INTO course_order
         (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, seats, unit_price_paise,
          price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac, creator_share_bp, creator_paise,
          school_paise, idempotency_key)
       SELECT tenant_id, branch_id, course_id, listing_id, 'self', buyer_user_id, 1, 49900, 49900,
              1800, 8982, 58882, '999293', 7000, 34930, 14970, $2
         FROM course_order WHERE id = $1
       RETURNING id`,
      [school.orders.paid, randomUUID()],
    )
  ).rows[0].id;
  assert.equal((await courseDoc('ashaMum', pending)).status, 404);
  assert.equal((await courseDoc('principal', pending)).status, 404);
});

// ---------------------------------------------------------- S4-API-132

test('amounts in words read the Indian way, in lakh and crore', () => {
  assert.equal(paper.rupeesInWords(5370000), 'Rupees Fifty-Three Thousand Seven Hundred Only');
  assert.equal(paper.rupeesInWords(14000050), 'Rupees One Lakh Forty Thousand and Fifty Paise Only');
  assert.equal(paper.rupeesInWords(1234567800), 'Rupees One Crore Twenty-Three Lakh Forty-Five Thousand Six Hundred Seventy-Eight Only');
  assert.equal(paper.rupeesInWords(0), 'Rupees Zero Only');
  assert.throws(() => paper.rupeesInWords(-1), RangeError);
});

test('a fee bill carries the class, the term, each concession, the payments and the words', async () => {
  // A cheque the bank returned and the cash that replaced it, against FE/2026/001
  // (Rs 15,000 less Rs 1,000 concession, so Rs 14,000 owed).
  for (const [method, status, amount, receipt, day] of [
    ['cheque', 'failed', 500000, null, '2026-06-05'],
    ['cash', 'succeeded', 500000, 'RCT/2627/00007', '2026-06-12'],
  ]) {
    await owner.query(
      `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
                            receipt_no, paid_at, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, 'held', $7, $8::date + time '10:30', $9)`,
      [school.tenantId, school.branchId, school.inv.tuition, amount, method, status, receipt, day, randomUUID()],
    );
  }
  const r = await feeDoc('accounts', school.inv.tuition);
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /Admission no\.<\/dt><dd>ADM-0001/);
  assert.match(r.text, /Class<\/dt><dd>[^<]+ - A</);
  assert.match(r.text, /2026-27 · Instalment 1/);
  assert.match(r.text, /Concessions given/);
  assert.match(r.text, /Sibling<\/td><td class="n">- &#8377; 1,000\.00/);
  assert.match(r.text, /Payments received/);
  assert.match(r.text, /RCT\/2627\/00007/);
  assert.match(r.text, /class="returned"[\s\S]*Returned by the bank, not counted/);
  assert.match(r.text, /Amount in words<\/dt><dd>Rupees Fourteen Thousand Only/);
  assert.match(r.text, /Balance due in words<\/dt><dd>Rupees Nine Thousand Only/);
  assert.match(r.text, /Balance due<\/th><td class="n">&#8377; 9,000\.00/);
  // Due on 30 June 2026 and not paid off: overdue now, and told how to pay.
  assert.match(r.text, /class="stamp late">OVERDUE</);
  assert.match(r.text, /Please pay by 30\/06\/2026\./);
  assert.match(r.text, /Authorised signatory/);
  // One unlabelled copy unless asked.
  assert.doesNotMatch(r.text, /class="copy"/);
});

test('copies print labelled, each on its own sheet, and the labels follow the language', async () => {
  const both = await feeDoc('accounts', school.inv.tuition, '?copies=both');
  assert.equal(both.status, 200, both.text);
  assert.equal(both.text.match(/<section class="sheet">/g).length, 2);
  assert.match(both.text, /class="copy">Parent’s copy</);
  assert.match(both.text, /class="copy">School copy</);
  const ta = await feeDoc('accounts', school.inv.tuition, '?copies=school&lang=ta');
  assert.match(ta.text, /class="copy">பள்ளி நகல்</);
  assert.equal(ta.text.match(/<section class="sheet">/g).length, 1);
  assert.equal((await feeDoc('accounts', school.inv.tuition, '?copies=three')).status, 400);
});

test('a pupil’s year of bills prints in one document, a sheet a bill, drafts left out', async () => {
  const r = await fetchDoc('accounts', `/v1/finance/students/${school.students.asha}/bills/document?academicYear=${YEAR}`);
  assert.equal(r.status, 200, r.text);
  assert.match(r.headers.get('content-disposition'), /filename="bills-ADM-0001-2026-27\.html"/);
  for (const number of ['FE/2026/001', 'TX/2026/002', 'TX/2026/003', 'OLD-7', 'FE/2026/004']) assert.match(r.text, new RegExp(number));
  assert.doesNotMatch(r.text, /DRAFT-1/);
  assert.doesNotMatch(r.text, /FE\/2026\/005/, 'another pupil’s bill is not in it');
  assert.equal(r.text.match(/<section class="sheet">/g).length, 5);
  // The void one still says so.
  assert.match(r.text, /class="stamp">VOID</);
  // Copies double the sheets.
  const both = await fetchDoc('accounts', `/v1/finance/students/${school.students.asha}/bills/document?academicYear=${YEAR}&copies=both`);
  assert.equal(both.text.match(/<section class="sheet">/g).length, 10);
});

test('a year with no bills is not found, a bad year is refused, and another school’s pupil is out of reach', async () => {
  assert.equal((await fetchDoc('accounts', `/v1/finance/students/${school.students.asha}/bills/document?academicYear=2019-20`)).status, 404);
  assert.equal((await fetchDoc('accounts', `/v1/finance/students/${school.students.asha}/bills/document?academicYear=last`)).status, 400);
  assert.equal((await fetchDoc('accounts', `/v1/finance/students/${school.students.asha}/bills/document`)).status, 400);
  const rivalPupil = await fetchDoc('rival', `/v1/finance/students/${school.students.asha}/bills/document?academicYear=${YEAR}`);
  assert.ok([403, 404].includes(rivalPupil.status), `${rivalPupil.status}`);
  assert.doesNotMatch(rivalPupil.text, /Asha Menon|FE\/2026/);
});

// ---------------------------------------------------------- S4-API-133

const receiptOf = async (receiptNo) =>
  (await owner.query('SELECT id FROM payment WHERE receipt_no = $1', [receiptNo])).rows[0].id;
const receiptDoc = (who, id, query = '') => fetchDoc(who, `/v1/finance/payments/${id}/receipt${query}`);

test('a receipt says what came in, against which bill, in words, and what the bill still owes', async () => {
  const id = await receiptOf('RCT/2627/00007');
  const r = await receiptDoc('accounts', id);
  assert.equal(r.status, 200, r.text);
  assert.match(r.headers.get('content-disposition'), /filename="RCT-2627-00007\.html"/);
  assert.match(r.text, /<h2>Fee Receipt<\/h2>/);
  assert.match(r.text, /RCT\/2627\/00007/);
  assert.match(r.text, /12\/06\/2026/);
  assert.match(r.text, /Asha Menon/);
  assert.match(r.text, /Against bill<\/dt><dd>FE\/2026\/001/);
  assert.match(r.text, /Received with thanks the sum of Rupees Five Thousand Only/);
  assert.match(r.text, /Paid by<\/th><td>Cash/);
  // Rs 14,000 owed, the returned cheque not counted, Rs 5,000 in: Rs 9,000 left.
  assert.match(r.text, /Still owed on this bill<\/th><td class="n">&#8377; 9,000\.00/);
  assert.match(r.text, /Received by/);
  const both = await receiptDoc('accounts', id, '?copies=both&lang=hi');
  assert.equal(both.text.match(/<section class="sheet receipt">/g).length, 2);
  assert.match(both.text, /शुल्क रसीद/);
});

test('a returned cheque, a payment with no number, or no payment at all is not a receipt', async () => {
  const returned = (await owner.query("SELECT id FROM payment WHERE invoice_id = $1 AND status = 'failed'", [school.inv.tuition])).rows[0].id;
  assert.equal((await receiptDoc('accounts', returned)).status, 404);
  // An id that names nothing is refused at the guard, the same answer as one out of reach.
  assert.equal((await receiptDoc('accounts', NO_SUCH)).status, 403);
  // Another school's principal cannot read this school's receipt.
  const rival = await receiptDoc('rival', await receiptOf('RCT/2627/00007'));
  assert.ok([403, 404].includes(rival.status), `${rival.status}`);
  assert.doesNotMatch(rival.text, /Asha Menon|RCT\/2627/);
});

test('the receipt that settles a bill says so, and the balance counts no later payment', async () => {
  // Rs 9,000 more pays FE/2026/001 off.
  await owner.query(
    `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
                          provider, provider_ref, transfer_account_ref, receipt_no, paid_at, idempotency_key)
     VALUES ($1, $2, $3, 900000, 'upi', 'succeeded', 'held', 'acme-pay', 'pay_ABC123', 'acc_test', 'RCT/2627/00011',
             DATE '2026-07-02' + time '18:05', $4)`,
    [school.tenantId, school.branchId, school.inv.tuition, randomUUID()],
  );
  const last = await receiptDoc('accounts', await receiptOf('RCT/2627/00011'));
  assert.match(last.text, /Reference<\/th><td>pay_ABC123/);
  assert.match(last.text, /Still owed on this bill<\/th><td class="n">&#8377; 0\.00/);
  assert.match(last.text, /This bill is now paid in full\./);
  // The earlier receipt still says Rs 9,000 was left after it.
  const earlier = await receiptDoc('accounts', await receiptOf('RCT/2627/00007'));
  assert.match(earlier.text, /Still owed on this bill<\/th><td class="n">&#8377; 9,000\.00/);
  // And the bill is now stamped paid.
  assert.match((await feeDoc('accounts', school.inv.tuition)).text, /class="stamp paid">PAID</);
});
