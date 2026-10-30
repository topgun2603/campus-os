import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { hashRefreshToken, TokensService } from '../auth/tokens.service';
import { applyMatrix, readMatrix } from '../authz/matrix';
import { writeAuditEvents } from '../database/audit';

/**
 * The data the k6 load model in `load/` reads, and the sessions it reads it with.
 *
 * Separate from `seed.ts` on purpose. Greenwood is the school a developer
 * looks at; it has 156 children, no exams and no invoices, and every agent
 * and developer on a machine shares it. A load test needs a school the size
 * of a real one - 1,200 children, published results, a term's fees - and
 * needs to be able to hammer it without changing what anybody else sees.
 * So these are their own tenants, `load-school-01` and up, named for what
 * they are.
 *
 * The same three properties as the seed:
 *
 *   Idempotent. Every row is keyed by something natural - an admission
 *   number, a phone, an invoice number - and written ON CONFLICT DO NOTHING.
 *   A paper whose mark sheet exists is left alone: its marks are locked once
 *   published, and a rerun must not try to move them.
 *
 *   Deterministic. The names and the marks come from a seeded generator, so
 *   a slow request for one child can be looked at again on another machine.
 *
 *   Refused in production. And more so than the seed: this one issues
 *   working sessions, and a script that can mint credentials in a real
 *   school's database is a script that eventually will.
 *
 * The one thing that is not idempotent is the sessions, and cannot be. A
 * refresh token is single use - each refresh revokes the one presented - so
 * a k6 run consumes every token it touches, and the next run needs new ones.
 * Each run of this revokes the load tenants' live sessions and issues a
 * fresh set, valid for a day, written to a file that git ignores.
 *
 * Why sessions at all, rather than signing in: parents sign in with a code
 * sent by SMS, which a load generator cannot read, and inventing a
 * development-only way round that is a hole in the sign-in path. Starting
 * from a refresh token is also what actually happens on results day - the
 * app was installed months ago, and opening it is a refresh, not a sign-in.
 */

const ACADEMIC_YEAR = '2026-27';

/**
 * A large Indian private school, not a small one: twelve grades, four
 * sections each, twenty-five to a section. The load model's per-school rates
 * are derived from this number, in `load/lib/model.js` - change one and the
 * other is wrong.
 */
const GRADES = 12;
const SECTIONS = ['A', 'B', 'C', 'D'];
const PER_SECTION = 25;
export const STUDENTS_PER_SCHOOL = GRADES * SECTIONS.length * PER_SECTION;

/** Accounts clerks per school: the people at the fee counter on deadline day. */
const ACCOUNTS_STAFF = 4;

const SUBJECTS: [code: string, name: string][] = [
  ['ENG', 'English'],
  ['MATH', 'Mathematics'],
  ['SCI', 'Science'],
  ['SST', 'Social Science'],
  ['HIN', 'Hindi'],
];

/**
 * Two exams, so a parent's results screen has more than one block on it -
 * results day is the second term's, and the first is still shown.
 */
const EXAMS = [
  { name: 'Unit Test 1', startsOn: '2026-07-20', endsOn: '2026-07-24', total: 25 },
  { name: 'Half-Yearly', startsOn: '2026-09-14', endsOn: '2026-09-25', total: 80 },
];

/** The second instalment, due on the date the fee-deadline spike models. */
const FEE_INSTALMENT = 2;
const FEE_DUE_ON = '2026-10-15';

/** Long enough for a run and its rehearsal, short enough to be worthless next week. */
const SESSION_HOURS = 24;

const FIRST_NAMES = [
  'Aarav', 'Aditi', 'Ananya', 'Arjun', 'Dhruv', 'Diya', 'Ishaan', 'Kavya',
  'Meera', 'Neha', 'Nikhil', 'Priya', 'Rahul', 'Riya', 'Rohan', 'Sanya',
  'Tara', 'Varun', 'Vikram', 'Zoya',
];
const SURNAMES = [
  'Menon', 'Iyer', 'Reddy', 'Sharma', 'Nair', 'Rao', 'Kulkarni', 'Banerjee',
  'Chatterjee', 'Desai', 'Gupta', 'Pillai',
];

/** The seed's generator: a constant seed, so the same school every time. */
function rng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

export const schoolSlug = (school: number): string => `load-school-${pad(school, 2)}`;

/**
 * A parent's number, in a range no Indian mobile uses.
 *
 * Indian mobile numbers begin 6, 7, 8 or 9. These begin 5, so that if an
 * SMS provider is ever wired into the environment this runs against, a
 * code sent to one of these families reaches nobody - rather than a
 * stranger who happens to hold the number.
 */
export const parentPhone = (school: number, family: number): string =>
  `+915${pad(school, 2)}${pad(family, 7)}`;

/**
 * Five consecutive admissions are four families: the fourth family in each
 * group has two children, so one family in four uses the child switcher.
 * 1,200 children are 960 families.
 */
export const familyOf = (studentIndex: number): number =>
  Math.floor(studentIndex / 5) * 4 + Math.min(studentIndex % 5, 3);

interface Options {
  schools: number;
  sessions: number;
  out: string;
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    schools: 1,
    sessions: 400,
    out: resolve(process.cwd(), 'load', '.sessions', 'sessions.json'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--schools' || flag === '--sessions') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > (flag === '--schools' ? 99 : 20000)) {
        throw new Error(`${flag} wants a whole number (got ${value ?? 'nothing'}).`);
      }
      if (flag === '--schools') options.schools = n;
      else options.sessions = n;
      i += 1;
    } else if (flag === '--out') {
      if (!value) throw new Error('--out wants a path.');
      options.out = resolve(process.cwd(), value);
      i += 1;
    } else {
      throw new Error(
        `Unknown argument ${flag}. Usage: load-seed [--schools N] [--sessions N] [--out path]`,
      );
    }
  }
  return options;
}

const one = async (client: PoolClient, sql: string, params: unknown[]): Promise<string> => {
  const { rows } = await client.query<{ id: string }>(sql, params);
  const id = rows[0]?.id;
  if (!id) throw new Error(`Expected a row from: ${sql.trim().split('\n')[0]}`);
  return id;
};

/** Ids for a batch of natural keys, in the order the keys were given. */
async function idsByKey(
  client: PoolClient,
  sql: string,
  params: unknown[],
  keys: readonly string[],
): Promise<string[]> {
  const { rows } = await client.query<{ key: string; id: string }>(sql, params);
  const byKey = new Map(rows.map((r) => [r.key, r.id]));
  return keys.map((key) => {
    const id = byKey.get(key);
    if (!id) throw new Error(`No row for ${key}`);
    return id;
  });
}

interface School {
  slug: string;
  tenantId: string;
  branchId: string;
  parents: string[];
  staff: string[];
  invoices: string[];
}

async function buildSchool(client: PoolClient, school: number): Promise<School> {
  const random = rng(20261015 + school);
  const slug = schoolSlug(school);
  const label = `LS${pad(school, 2)}`;

  await client.query(
    `INSERT INTO tenant (slug, name) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING`,
    [slug, `Load Test School ${pad(school, 2)} (synthetic)`],
  );
  const tenantId = await one(client, 'SELECT id FROM tenant WHERE slug = $1', [slug]);

  await client.query(
    `INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main Campus')
     ON CONFLICT (tenant_id, code) DO NOTHING`,
    [tenantId],
  );
  const branchId = await one(
    client,
    "SELECT id FROM branch WHERE tenant_id = $1 AND code = 'MAIN'",
    [tenantId],
  );

  /*
   * A linked account, so the school can collect (S2-PAY-05): without one
   * every order is refused before the aggregator is called, and a
   * PAYMENTS=stub run would measure a refusal rather than an order. The id
   * is synthetic and per school - one linked account pays one school - and
   * names nothing at any real aggregator.
   */
  await client.query(
    // Synthetic, against the stub aggregator: its word is written with it (0205).
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, account_label, status,
                                 aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, $3, 'active', 'activated', $2, now())
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId, `acc_loadstub${pad(school, 4)}`, `${label} (synthetic)`],
  );

  // The shipped presets, as a new school gets them: the parent row is read-only
  // and narrowed to their own children, accounts may open a payment.
  const matrix = readMatrix();
  const roleIds: Record<string, string> = {};
  for (const roleKey of matrix.roleKeys) {
    await client.query(
      `INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $3, true)
       ON CONFLICT (tenant_id, key) DO NOTHING`,
      [tenantId, roleKey, matrix.roleNames[roleKey] ?? roleKey],
    );
    roleIds[roleKey] = await one(client, 'SELECT id FROM role WHERE tenant_id = $1 AND key = $2', [
      tenantId,
      roleKey,
    ]);
  }
  await applyMatrix(client, tenantId, matrix);
  const parentRole = roleIds['parent'];
  const accountsRole = roleIds['accounts'];
  if (!parentRole || !accountsRole) {
    throw new Error('The permission matrix has no parent or accounts role; the load model needs both.');
  }

  // ------------------------------------------------------------ accounts staff
  const staff: string[] = [];
  for (let k = 1; k <= ACCOUNTS_STAFF; k += 1) {
    const email = `accounts.${k}@${slug}.example`;
    await client.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active')
       ON CONFLICT (tenant_id, email) WHERE email IS NOT NULL DO NOTHING`,
      [tenantId, `Accounts clerk ${k}`, email],
    );
    const userId = await one(client, 'SELECT id FROM app_user WHERE tenant_id = $1 AND email = $2', [
      tenantId,
      email,
    ]);
    await client.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [tenantId, userId, accountsRole],
    );
    staff.push(userId);
  }

  // ------------------------------------------------------------------ subjects
  const subjectIds: string[] = [];
  for (const [ordinal, [code, name]] of SUBJECTS.entries()) {
    await client.query(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (branch_id, academic_year, code) DO NOTHING`,
      [tenantId, branchId, ACADEMIC_YEAR, code, name, ordinal],
    );
    subjectIds.push(
      await one(
        client,
        'SELECT id FROM subject WHERE branch_id = $1 AND academic_year = $2 AND code = $3',
        [branchId, ACADEMIC_YEAR, code],
      ),
    );
  }

  const feeHead = await (async () => {
    await client.query(
      `INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition')
       ON CONFLICT (tenant_id, key) DO NOTHING`,
      [tenantId],
    );
    return one(client, "SELECT id FROM fee_head WHERE tenant_id = $1 AND key = 'tuition'", [tenantId]);
  })();

  // ------------------------------------------- classes, children and families
  const parents = new Map<number, string>();
  const invoices: string[] = [];
  let studentIndex = 0;

  for (let grade = 1; grade <= GRADES; grade += 1) {
    await client.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (branch_id, academic_year, name) DO NOTHING`,
      [tenantId, branchId, ACADEMIC_YEAR, `Grade ${grade}`, grade],
    );
    const classId = await one(
      client,
      'SELECT id FROM class WHERE branch_id = $1 AND academic_year = $2 AND name = $3',
      [branchId, ACADEMIC_YEAR, `Grade ${grade}`],
    );

    const classStudents: string[] = [];
    for (const letter of SECTIONS) {
      await client.query(
        `INSERT INTO section (tenant_id, class_id, name, capacity) VALUES ($1, $2, $3, 40)
         ON CONFLICT (class_id, name) DO NOTHING`,
        [tenantId, classId, letter],
      );
      const sectionId = await one(client, 'SELECT id FROM section WHERE class_id = $1 AND name = $2', [
        classId,
        letter,
      ]);

      const admissions: string[] = [];
      const names: string[] = [];
      const families: number[] = [];
      for (let i = 0; i < PER_SECTION; i += 1) {
        admissions.push(`${label}-${pad(studentIndex + 1, 5)}`);
        names.push(
          `${FIRST_NAMES[Math.floor(random() * FIRST_NAMES.length)]!} ${
            SURNAMES[Math.floor(random() * SURNAMES.length)]!
          }`,
        );
        families.push(familyOf(studentIndex));
        studentIndex += 1;
      }

      await client.query(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
         SELECT $1, $2, a, n, $3 FROM unnest($4::text[], $5::text[]) AS t(a, n)
         ON CONFLICT (tenant_id, admission_no) DO NOTHING`,
        [tenantId, branchId, sectionId, admissions, names],
      );
      const studentIds = await idsByKey(
        client,
        `SELECT admission_no AS key, id FROM student
          WHERE tenant_id = $1 AND admission_no = ANY($2::text[])`,
        [tenantId, admissions],
        admissions,
      );
      classStudents.push(...studentIds);

      // A guardian per family, scoped to their own children.
      const phones = families.map((f) => parentPhone(school, f));
      await client.query(
        `INSERT INTO app_user (tenant_id, full_name, phone, status)
         SELECT $1, 'Parent ' || p, p, 'active' FROM unnest($2::text[]) AS t(p)
         ON CONFLICT (tenant_id, phone) WHERE phone IS NOT NULL DO NOTHING`,
        [tenantId, [...new Set(phones)]],
      );
      const parentIds = await idsByKey(
        client,
        `SELECT phone AS key, id FROM app_user WHERE tenant_id = $1 AND phone = ANY($2::text[])`,
        [tenantId, phones],
        phones,
      );
      await client.query(
        `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
         SELECT $1, u, $2, $3, '{"own_children": true}'::jsonb FROM unnest($4::uuid[]) AS t(u)
         ON CONFLICT DO NOTHING`,
        [tenantId, parentRole, branchId, [...new Set(parentIds)]],
      );
      await client.query(
        `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary)
         SELECT $1, s, u, 'Mother', true FROM unnest($2::uuid[], $3::uuid[]) AS t(s, u)
         ON CONFLICT (student_id, user_id) DO NOTHING`,
        [tenantId, studentIds, parentIds],
      );
      families.forEach((f, i) => parents.set(f, parentIds[i]!));

      // The second instalment, issued and unpaid: what the deadline is for.
      const numbers = admissions.map((a) => `${a}-Q${FEE_INSTALMENT}`);
      await client.query(
        `INSERT INTO invoice
           (tenant_id, branch_id, student_id, number, academic_year, instalment_no,
            issued_on, due_on, status)
         SELECT $1, $2, s, n, $3, $4, DATE '2026-09-15', $5::date, 'issued'
           FROM unnest($6::uuid[], $7::text[]) AS t(s, n)
         ON CONFLICT (tenant_id, number) DO NOTHING`,
        [tenantId, branchId, ACADEMIC_YEAR, FEE_INSTALMENT, FEE_DUE_ON, studentIds, numbers],
      );
      const invoiceIds = await idsByKey(
        client,
        `SELECT number AS key, id FROM invoice WHERE tenant_id = $1 AND number = ANY($2::text[])`,
        [tenantId, numbers],
        numbers,
      );
      // net_paise is derived from the lines by a trigger, so a line is what
      // makes the invoice owe anything. Only for invoices that have none yet.
      await client.query(
        `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
         SELECT $1, i, $2, 'Tuition, second instalment', $3
           FROM unnest($4::uuid[]) AS t(i)
          WHERE NOT EXISTS (SELECT 1 FROM invoice_line l WHERE l.invoice_id = t.i)`,
        [tenantId, feeHead, (15000 + 1000 * grade) * 100, invoiceIds],
      );
      invoices.push(...invoiceIds);
    }

    // ------------------------------------------------- published results
    for (const exam of EXAMS) {
      await client.query(
        `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, class_id, academic_year, name) DO NOTHING`,
        [tenantId, classId, ACADEMIC_YEAR, exam.name, exam.startsOn, exam.endsOn],
      );
      const examId = await one(
        client,
        'SELECT id FROM exam WHERE tenant_id = $1 AND class_id = $2 AND academic_year = $3 AND name = $4',
        [tenantId, classId, ACADEMIC_YEAR, exam.name],
      );

      for (const subjectId of subjectIds) {
        // Drawn before the existence check, so a rerun consumes the generator
        // exactly as the first run did and later papers get the same marks.
        const marks = classStudents.map(() => {
          const absent = random() < 0.02;
          const score = Math.round((0.35 + random() * 0.65) * exam.total * 2) / 2;
          return absent ? null : Math.min(score, exam.total);
        });

        const existing = await client.query<{ id: string }>(
          `SELECT p.id FROM exam_paper p
             JOIN exam_mark_sheet s ON s.paper_id = p.id
            WHERE p.tenant_id = $1 AND p.exam_id = $2 AND p.subject_id = $3`,
          [tenantId, examId, subjectId],
        );
        if (existing.rows[0]) continue;

        // The path a real paper takes, because the triggers allow no other:
        // drafted, reviewed, sealed by an HOD; marks entered against the
        // sealed paper, submitted, signed off, published.
        const paperId = await one(
          client,
          `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (tenant_id, exam_id, subject_id, set_label, version)
             DO UPDATE SET total_marks = exam_paper.total_marks
           RETURNING id`,
          [tenantId, examId, subjectId, exam.total, exam.total >= 80 ? 180 : 45],
        );
        await client.query(
          `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
           SELECT $1, $2, 1, 'The whole paper (load model)', 'n/a', $3, 'teacher_written'
            WHERE NOT EXISTS (SELECT 1 FROM exam_paper_item WHERE paper_id = $2)`,
          [tenantId, paperId, exam.total],
        );
        await client.query(
          "UPDATE exam_paper SET status = 'in_review' WHERE id = $1 AND status = 'draft'",
          [paperId],
        );
        await client.query(
          `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'Load seed HOD',
                  signed_off_at = now(), sealed_until = current_date + 30
            WHERE id = $1 AND status = 'in_review'`,
          [paperId],
        );
        await client.query('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [
          tenantId,
          paperId,
        ]);
        await client.query(
          `INSERT INTO exam_mark
             (tenant_id, paper_id, exam_id, subject_id, student_id, marks_awarded, absent, entered_by_label)
           SELECT $1, $2, $3, $4, s, m, m IS NULL, 'Load seed teacher'
             FROM unnest($5::uuid[], $6::numeric[]) AS t(s, m)`,
          [tenantId, paperId, examId, subjectId, classStudents, marks],
        );
        await client.query(
          `UPDATE exam_mark_sheet SET status = 'submitted', submitted_by_label = 'Load seed teacher',
                  submitted_at = now() WHERE paper_id = $1`,
          [paperId],
        );
        await client.query(
          `UPDATE exam_mark_sheet SET status = 'signed_off', signed_off_by_label = 'Load seed HOD',
                  signed_off_at = now() WHERE paper_id = $1`,
          [paperId],
        );
        await client.query(
          `UPDATE exam_mark_sheet SET status = 'published', published_by_label = 'Load seed HOD',
                  published_at = now() WHERE paper_id = $1`,
          [paperId],
        );
      }
    }
  }

  const familyIds = [...parents.keys()].sort((a, b) => a - b).map((f) => parents.get(f)!);
  return { slug, tenantId, branchId, parents: familyIds, staff, invoices };
}

interface IssuedSession {
  school: number;
  refreshToken: string;
}

/**
 * Revokes what the last run left and issues `count` sessions per pool.
 *
 * One session per load-generator VU, not per person: a VU rotates its own
 * refresh token for the whole run, and two VUs sharing one would present a
 * token the other had already rotated - which the API treats, correctly, as
 * theft and answers by revoking every session that person has. Several
 * sessions for one parent is a parent with several phones, which is fine.
 */
async function issueSessions(
  client: PoolClient,
  schools: School[],
  count: number,
): Promise<{ parents: IssuedSession[]; staff: IssuedSession[] }> {
  const tokens = new TokensService();

  await client.query(
    `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'load seed reissued'
      WHERE tenant_id = ANY($1::uuid[]) AND revoked_at IS NULL`,
    [schools.map((s) => s.tenantId)],
  );

  const issue = async (
    pool: 'parents' | 'staff',
    method: 'otp' | 'password',
  ): Promise<IssuedSession[]> => {
    const issued: IssuedSession[] = [];
    const rows: { tenant: string; user: string; hash: string }[] = [];
    for (let i = 0; i < count; i += 1) {
      // Spread round-robin across schools, then across that school's people.
      const schoolIndex = i % schools.length;
      const school = schools[schoolIndex]!;
      const people = school[pool];
      const userId = people[Math.floor(i / schools.length) % people.length]!;
      const refreshToken = `${school.tenantId}.${tokens.createRefreshToken().token}`;
      rows.push({ tenant: school.tenantId, user: userId, hash: hashRefreshToken(refreshToken) });
      issued.push({ school: schoolIndex, refreshToken });
    }
    await client.query(
      `INSERT INTO auth_session (tenant_id, user_id, refresh_hash, expires_at, method, user_agent)
       SELECT t, u, h, now() + ($4::int || ' hours')::interval, $5, 'ai-school load seed'
         FROM unnest($1::uuid[], $2::uuid[], $3::text[]) AS x(t, u, h)`,
      [
        rows.map((r) => r.tenant),
        rows.map((r) => r.user),
        rows.map((r) => r.hash),
        SESSION_HOURS,
        method,
      ],
    );
    return issued;
  };

  const parents = await issue('parents', 'otp');
  const staff = await issue('staff', 'password');

  // Credentials that did not come from a sign-in are exactly what a school's
  // audit trail should show, synthetic school or not.
  for (const school of schools) {
    await writeAuditEvents(client, { tenantId: school.tenantId, actorLabel: 'Load seed (S3-OPS-02)' }, [
      {
        action: 'auth.sessions_issued',
        entityType: 'auth_session',
        summary: `Load seed issued sessions for the k6 load model, valid ${SESSION_HOURS} hours`,
        after: {
          parents: parents.filter((p) => schools[p.school] === school).length,
          staff: staff.filter((p) => schools[p.school] === school).length,
        },
      },
    ]);
  }

  return { parents, staff };
}

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('The load seed must never run against production.');
  }
  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');

  const options = parseArgs(process.argv.slice(2));
  const started = Date.now();

  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  const schools: School[] = [];
  let sessions: { parents: IssuedSession[]; staff: IssuedSession[] };
  try {
    // One transaction, as the seed: a half-built school looks like data and
    // is missing whatever the failure interrupted.
    await client.query('BEGIN');
    for (let school = 1; school <= options.schools; school += 1) {
      schools.push(await buildSchool(client, school));
    }
    sessions = await issueSessions(client, schools, options.sessions);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }

  const file = {
    $comment:
      'Live refresh tokens for the load tenants, written by the load seed. Single use, ' +
      `valid ${SESSION_HOURS} hours, consumed by a k6 run - rerun the seed before the next one. ` +
      'Not to be committed or shared.',
    generatedAt: new Date().toISOString(),
    expiresInHours: SESSION_HOURS,
    studentsPerSchool: STUDENTS_PER_SCHOOL,
    schools: schools.map((s) => ({ slug: s.slug, tenantId: s.tenantId, invoices: s.invoices })),
    parents: sessions.parents,
    staff: sessions.staff,
  };
  mkdirSync(dirname(options.out), { recursive: true });
  writeFileSync(options.out, `${JSON.stringify(file)}\n`, { mode: 0o600 });
  try {
    chmodSync(options.out, 0o600);
  } catch {
    // Windows has no mode bits to set; the directory is git-ignored either way.
  }

  const families = schools.reduce((n, s) => n + s.parents.length, 0);
  process.stdout.write(
    `\n  Load tenants  ${schools.map((s) => s.slug).join(', ')}\n` +
      `    students    ${STUDENTS_PER_SCHOOL * schools.length}\n` +
      `    families    ${families}\n` +
      `    invoices    ${schools.reduce((n, s) => n + s.invoices.length, 0)}\n` +
      `    sessions    ${sessions.parents.length} parent, ${sessions.staff.length} staff (${SESSION_HOURS}h)\n` +
      `    written to  ${options.out}\n` +
      `    in          ${((Date.now() - started) / 1000).toFixed(1)}s\n\n`,
  );
}

if (require.main === module) {
  main().catch((error: unknown) => {
    process.stderr.write(`\n  ${(error as Error).message}\n\n`);
    process.exit(1);
  });
}
