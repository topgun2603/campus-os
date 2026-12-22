import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { hashPassword } from '../auth/password';
import { writeAuditEvents } from '../database/audit';
import type { AuditEvent } from '../database/audit';
import { applyPlatformPreset, readPlatformPreset } from '../authz/platform-preset';
import { DEMO_PASSWORD } from '../seed/demo-school';

/**
 * S3-DAT-07: the sandbox school lives a real year.
 *
 * `seed.ts` makes people and classes and stops there, so every other console
 * screen opened empty. This script lays one connected story on top of it:
 *
 *   fee structure -> invoices (paid, part-paid, overdue) -> payments, receipts
 *   and a settlement; a bell schedule, a timetable and eight school days of
 *   attendance; an exam with marks, published; payroll and a pending leave
 *   request; a course, a library, a hostel, an event; and the roles the
 *   sandbox lacked - a group director, a platform operator and an LMS operator.
 *
 * How it writes, and why:
 *
 *   Through the running API wherever the API has a route (fee structures,
 *   timetable, attendance, exams, payroll, leave, courses, library, hostel,
 *   events). Those routes carry the permission checks, the state machines
 *   and the audit rows, so this script cannot drift from them: if a rule
 *   changes, the seed fails rather than quietly writing a state the product
 *   could never reach.
 *
 *   Directly in SQL, with the audit row written by the same writeAuditEvents
 *   the API uses and in the same transaction, only where the product has no
 *   route yet: invoices and their payments (nothing issues a bill - see
 *   S3-API-59), the lookup rows payroll and leave hang off (S3-API-62), and the two
 *   extra roles. If the audit insert fails, the transaction rolls back.
 *
 *   Idempotent. Every step looks before it writes and a second run changes
 *   nothing. Deterministic: one seeded generator, so the same family is
 *   overdue on every machine.
 *
 *   Refused in production, like the seed it extends.
 *
 * Needs `pnpm seed` first, and the API up (API_URL, default
 * http://localhost:3000).
 */

const SLUG = 'greenwood-public';
const YEAR = '2026-27';
const FY = '2026-27';
const PASSWORD = DEMO_PASSWORD;
const API = process.env['API_URL'] ?? 'http://localhost:3000';
/** "Today" for the story. Dates in it are relative to this, so a re-run next month still reads right. */
const TODAY = new Date(process.env['SEED_TODAY'] ?? new Date().toISOString().slice(0, 10) + 'T00:00:00Z');

// ------------------------------------------------------------------ helpers

function rng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * 86_400_000);
const log = (line: string): void => void process.stdout.write(`  ${line}\n`);

type Json = Record<string, unknown>;

class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly method: string,
    readonly path: string,
    readonly body: string,
  ) {
    super(`${method} ${path} -> ${status}: ${body.slice(0, 400)}`);
  }
}

async function call<T = Json>(token: string, method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) throw new ApiError(response.status, method, path, text);
  return (text ? JSON.parse(text) : {}) as T;
}

async function signIn(email: string, slug = SLUG): Promise<string> {
  const response = await fetch(`${API}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
  });
  if (!response.ok) throw new Error(`Cannot sign in as ${email}: ${response.status} ${await response.text()}`);
  return ((await response.json()) as { accessToken: string }).accessToken;
}

interface World {
  tenantId: string;
  branches: Record<string, string>;
  sections: {
    id: string;
    classId: string;
    branch: string;
    grade: number;
    letter: string;
    room: string | null;
    teacherUserId: string;
    teacherEmail: string;
    teacherStaffId: string;
  }[];
  principalId: string;
  tokens: { principal: string; accounts: string; hod: string };
}

async function loadWorld(client: PoolClient): Promise<World> {
  const tenant = await client.query<{ id: string }>('SELECT id FROM tenant WHERE slug = $1', [SLUG]);
  if (!tenant.rows[0]) throw new Error(`No tenant ${SLUG}. Run \`pnpm seed\` first.`);
  const tenantId = tenant.rows[0].id;
  const branches: Record<string, string> = {};
  for (const row of (await client.query<{ id: string; code: string }>('SELECT id, code FROM branch WHERE tenant_id = $1', [tenantId])).rows) {
    branches[row.code] = row.id;
  }
  const sections = (
    await client.query<{
      id: string; class_id: string; code: string; ordinal: number; name: string; room: string | null;
      user_id: string; email: string; staff_id: string;
    }>(
      `SELECT s.id, s.class_id, b.code, c.ordinal, s.name, s.room, u.id AS user_id, u.email, st.id AS staff_id
         FROM section s
         JOIN class c ON c.id = s.class_id AND c.academic_year = $2
         JOIN branch b ON b.id = c.branch_id
         JOIN app_user u ON u.id = s.class_teacher_id
         JOIN staff st ON st.user_id = u.id
        WHERE s.tenant_id = $1
        ORDER BY b.code, c.ordinal, s.name`,
      [tenantId, YEAR],
    )
  ).rows.map((r) => ({
    id: r.id, classId: r.class_id, branch: r.code, grade: r.ordinal, letter: r.name, room: r.room,
    teacherUserId: r.user_id, teacherEmail: r.email, teacherStaffId: r.staff_id,
  }));
  const principal = await client.query<{ id: string }>(
    "SELECT id FROM app_user WHERE tenant_id = $1 AND email = 'principal@greenwood.example'",
    [tenantId],
  );
  return {
    tenantId,
    branches,
    sections,
    principalId: principal.rows[0]!.id,
    tokens: {
      principal: await signIn('principal@greenwood.example'),
      accounts: await signIn('accounts@greenwood.example'),
      hod: await signIn('hod.science@greenwood.example'),
    },
  };
}

/** One audited SQL transaction: the change and its audit rows commit together or not at all. */
async function audited(
  pool: Pool,
  world: World,
  actor: { userId?: string; label: string; role: string; tenantId?: string },
  work: (client: PoolClient, audit: (e: AuditEvent) => void) => Promise<void>,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const tenantId = actor.tenantId ?? world.tenantId;
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const events: AuditEvent[] = [];
    await work(client, (e) => events.push(e));
    for (let i = 0; i < events.length; i += 500) {
      await writeAuditEvents(
        client,
        { tenantId, userId: actor.userId, actorLabel: actor.label, actorRole: actor.role, requestId: 'seed-year' },
        events.slice(i, i + 500),
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// -------------------------------------------------------------------- steps

/** Subjects, grading scale and the bell schedule: what the grid and the mark sheets stand on. */
async function academics(world: World): Promise<{ subjects: Record<string, string[]>; periods: Record<string, string[]> }> {
  const t = world.tokens.principal;
  const names: [string, string][] = [
    ['MATH', 'Mathematics'], ['ENG', 'English'], ['SCI', 'Science'], ['SST', 'Social Science'], ['HIN', 'Hindi'],
  ];
  const subjects: Record<string, string[]> = {};
  for (const [code, branchId] of Object.entries(world.branches)) {
    const view = await call<{ subjects: { id: string; code: string; branchId: string }[] }>(
      t, 'GET', `/academic?academicYear=${YEAR}&branchId=${branchId}`,
    ).catch(() => ({ subjects: [] as { id: string; code: string; branchId: string }[] }));
    const have = new Map(view.subjects.filter((s) => s.branchId === branchId).map((s) => [s.code, s.id]));
    const classIds = [...new Set(world.sections.filter((s) => s.branch === code).map((s) => s.classId))];
    for (const [i, [subjectCode, name]] of names.entries()) {
      let id = have.get(subjectCode);
      if (!id) {
        const created = await call<{ subjects: { id: string; code: string; branchId: string }[] }>(
          t, 'POST', '/academic/subjects', { academicYear: YEAR, branchId, code: subjectCode, name, ordinal: i },
        );
        id = created.subjects.find((s) => s.code === subjectCode && s.branchId === branchId)!.id;
        await call(t, 'PUT', `/academic/subjects/${id}/classes`, { classIds });
      }
      (subjects[code] ??= []).push(id);
    }
  }

  // The scale the mark sheets grade against.
  const scales = await call<{ id: string }[] | { items: { id: string }[] }>(t, 'GET', `/settings/grading-scales?academicYear=${YEAR}`);
  const scaleList = Array.isArray(scales) ? scales : scales.items;
  if (!scaleList.length) {
    await call(t, 'POST', '/settings/grading-scales', { academicYear: YEAR, name: 'CBSE nine-point', preset: 'cbse_9_point' });
    log('grading scale: CBSE nine-point');
  }

  // Bell schedule: five lessons around a break, per campus.
  const bells: [string, string, string, 'teaching' | 'break'][] = [
    ['Period 1', '08:30', '09:10', 'teaching'], ['Period 2', '09:10', '09:50', 'teaching'],
    ['Interval', '09:50', '10:10', 'break'], ['Period 3', '10:10', '10:50', 'teaching'],
    ['Period 4', '10:50', '11:30', 'teaching'], ['Period 5', '11:30', '12:10', 'teaching'],
  ];
  const periods: Record<string, string[]> = {};
  for (const [code, branchId] of Object.entries(world.branches)) {
    const have = await call<{ items: { id: string; ordinal: number; kind: string }[] }>(
      t, 'GET', `/timetable/periods?branchId=${branchId}&academicYear=${YEAR}`,
    );
    const byOrdinal = new Map(have.items.map((p) => [p.ordinal, p]));
    const teaching: string[] = [];
    for (const [i, [name, startsAt, endsAt, kind]] of bells.entries()) {
      let p = byOrdinal.get(i + 1);
      if (!p) {
        p = await call<{ id: string; ordinal: number; kind: string }>(t, 'POST', '/timetable/periods', {
          academicYear: YEAR, branchId, name, startsAt, endsAt, kind, ordinal: i + 1,
        });
      }
      if (p.kind === 'teaching') teaching.push(p.id);
    }
    periods[code] = teaching;
  }
  return { subjects, periods };
}

/** A Monday-to-Friday grid for every section. Teachers rotate so nobody is in two rooms at once. */
async function timetable(world: World, subjects: Record<string, string[]>, periods: Record<string, string[]>): Promise<void> {
  const t = world.tokens.principal;
  let added = 0;
  for (const [code, branchId] of Object.entries(world.branches)) {
    const mine = world.sections.filter((s) => s.branch === code);
    const have = await call<{ entries: { sectionId: string; dayOfWeek: number; periodId: string }[] }>(
      t, 'GET', `/timetable?branchId=${branchId}&academicYear=${YEAR}`,
    );
    const taken = new Set(have.entries.map((e) => `${e.sectionId}:${e.dayOfWeek}:${e.periodId}`));
    for (const [si, section] of mine.entries()) {
      for (let day = 1; day <= 5; day += 1) {
        for (const [pi, periodId] of periods[code]!.entries()) {
          if (taken.has(`${section.id}:${day}:${periodId}`)) continue;
          // For a fixed day and period, this is a bijection from sections to teachers.
          const teacher = mine[(si + pi + 2 * day) % mine.length]!;
          await call(t, 'POST', '/timetable/entries', {
            sectionId: section.id,
            dayOfWeek: day,
            periodId,
            subjectId: subjects[code]![(si + pi + day) % subjects[code]!.length],
            teacherStaffId: teacher.teacherStaffId,
            ...(section.room ? { room: section.room } : {}),
          });
          added += 1;
        }
      }
    }
  }
  log(`timetable: ${added} lessons placed`);
}

/** Eight school days of attendance, marked by each class teacher for their own section. */
async function attendance(world: World): Promise<void> {
  const random = rng(20261028);
  const days: string[] = [];
  for (let back = 0; days.length < 8; back += 1) {
    const d = addDays(TODAY, -back);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) days.push(iso(d));
  }
  days.reverse();
  let created = 0;
  let refused = 0;
  for (const section of world.sections) {
    const token = await signIn(section.teacherEmail);
    const kids = (await ownPool!.query<{ id: string }>('SELECT id FROM student WHERE section_id = $1 ORDER BY admission_no', [section.id])).rows;
    for (const date of days) {
      // Draw before anything else so a re-run consumes the generator identically.
      const marks = kids.map((kid) => {
        const r = random();
        return { studentId: kid.id, state: r < 0.06 ? 'absent' : r < 0.1 ? 'late' : 'present' };
      });
      const result = await call<{ created: number; refused: number }>(token, 'POST', '/attendance/batch', {
        date,
        source: 'teacher',
        marks: marks.map((m) => ({
          studentId: m.studentId,
          state: m.state,
          clientTs: `${date}T03:15:00.000Z`,
          idempotencyKey: `seed-year:${date}:${m.studentId}`,
        })),
      });
      created += result.created;
      refused += result.refused;
    }
  }
  log(`attendance: ${created} new marks over ${days.length} days (${refused} refused)`);
}

let ownPool: Pool | undefined;

/**
 * What each class is charged, then the bills.
 *
 * Structures go through the fees API. Nothing in the product issues an
 * invoice yet (S3-API-59, S3-API-60), so the bills and the money against them are
 * written here, audited, using the real invoice numbering function and the
 * database's own totals trigger - the ledger cannot disagree with the lines.
 */
async function fees(world: World, pool: Pool): Promise<void> {
  const t = world.tokens.accounts;
  const heads = [
    { key: 'tuition', name: 'Tuition', concessionable: true },
    { key: 'activity', name: 'Activities and laboratory', concessionable: false },
  ];
  let have = await call<{ id: string; key: string }[]>(t, 'GET', '/fees/heads');
  for (const head of heads) {
    if (!have.some((h) => h.key === head.key)) have = await call(t, 'POST', '/fees/heads', head);
  }
  const headId = new Map(have.map((h) => [h.key, h.id]));

  // Three instalments a year; the third is not due yet, so it has no bills.
  const DUE = ['2026-06-10', '2026-09-10', '2027-01-10'];
  const classes = await call<{ id: string; ordinal: number; name: string }[]>(t, 'GET', `/fees/classes`);
  const structures = await call<{ id: string; classId?: string; status: string; academicYear: string }[]>(
    t, 'GET', `/fees/structures?academicYear=${YEAR}`,
  );
  let made = 0;
  for (const cls of classes) {
    let structure = structures.find((s) => s.classId === cls.id);
    if (!structure) {
      const branchId = (await pool.query<{ branch_id: string }>('SELECT branch_id FROM class WHERE id = $1', [cls.id])).rows[0]!.branch_id;
      structure = await call(t, 'POST', '/fees/structures', {
        academicYear: YEAR, branchId, classId: cls.id, name: `${cls.name} fees ${YEAR}`, instalments: 3,
      });
      made += 1;
    }
    if (structure!.status === 'draft') {
      const tuition = (16000 + 2500 * (cls.ordinal - 6)) * 100;
      const lines = DUE.flatMap((dueOn, i) => [
        { feeHeadId: headId.get('tuition')!, instalmentNo: i + 1, amountPaise: tuition, dueOn },
        { feeHeadId: headId.get('activity')!, instalmentNo: i + 1, amountPaise: 150_000, dueOn },
      ]);
      await call(t, 'POST', `/fees/structures/${structure!.id}/lines`, { lines });
      await call(world.tokens.principal, 'POST', `/fees/structures/${structure!.id}/status`, { status: 'active' });
    }
  }
  log(`fee structures: ${made} new`);

  // One exempt-supply series per campus: a school's tuition is not taxable.
  const prefixes: Record<string, string> = { MAIN: 'AN', NORTH: 'MG' };
  const series = await call<{ items: { id: string; branchId: string; supply: string; financialYear: string }[] }>(
    t, 'GET', '/settings/invoice-series',
  );
  const seriesFor = new Map<string, string>();
  for (const [code, branchId] of Object.entries(world.branches)) {
    let s = series.items.find((x) => x.branchId === branchId && x.supply === 'exempt' && x.financialYear === FY);
    if (!s) {
      s = await call(world.tokens.principal, 'POST', '/settings/invoice-series', {
        branchId, financialYear: FY, prefix: prefixes[code] ?? code.slice(0, 2), supply: 'exempt', width: 5,
      });
    }
    seriesFor.set(branchId, s!.id);
  }

  // ------------------------------------------------------- bills and money
  const students = (
    await pool.query<{ id: string; branch_id: string; section_id: string; admission_no: string; guardian: string; class_id: string }>(
      `SELECT s.id, s.branch_id, s.section_id, s.admission_no, g.user_id AS guardian, sec.class_id
         FROM student s
         JOIN section sec ON sec.id = s.section_id
         JOIN student_guardian g ON g.student_id = s.id AND g.is_primary
        WHERE s.tenant_id = $1 ORDER BY s.admission_no`,
      [world.tenantId],
    )
  ).rows;
  const accounts = (await pool.query<{ id: string }>("SELECT id FROM app_user WHERE tenant_id = $1 AND email = 'accounts@greenwood.example'", [world.tenantId])).rows[0]!.id;

  // A family's standing, drawn once so that siblings share it.
  const random = rng(20261001);
  const standing = new Map<string, 'clear' | 'partial' | 'overdue' | 'behind' | 'arrears'>();
  for (const student of students) {
    if (standing.has(student.guardian)) continue;
    const r = random();
    standing.set(student.guardian, r < 0.55 ? 'clear' : r < 0.7 ? 'partial' : r < 0.9 ? 'overdue' : r < 0.95 ? 'behind' : 'arrears');
  }

  const METHODS = ['upi', 'upi', 'cash', 'cheque', 'card'] as const;
  let invoices = 0;
  let payments = 0;
  let collected = 0;
  await audited(pool, world, { userId: accounts, label: 'Fatima Sheikh', role: 'accounts' }, async (client, audit) => {
    let receipt = Number(
      (await client.query<{ n: string }>("SELECT count(*) AS n FROM payment WHERE tenant_id = $1 AND receipt_no LIKE 'RCT/%'", [world.tenantId])).rows[0]!.n,
    );
    for (const student of students) {
      const structure = (
        await client.query<{ id: string }>(
          `SELECT id FROM fee_structure WHERE tenant_id = $1 AND class_id = $2 AND academic_year = $3 AND status = 'active'`,
          [world.tenantId, student.class_id, YEAR],
        )
      ).rows[0];
      if (!structure) continue;
      for (const instalment of [1, 2]) {
        const exists = await client.query(
          'SELECT 1 FROM invoice WHERE tenant_id = $1 AND student_id = $2 AND academic_year = $3 AND instalment_no = $4',
          [world.tenantId, student.id, YEAR, instalment],
        );
        if (exists.rowCount) continue;
        const lines = (
          await client.query<{ fee_head_id: string; amount_paise: string; due_on: string; name: string }>(
            `SELECT l.fee_head_id, l.amount_paise, l.due_on::text, h.name
               FROM fee_structure_line l JOIN fee_head h ON h.id = l.fee_head_id
              WHERE l.structure_id = $1 AND l.instalment_no = $2 ORDER BY h.ordinal, h.name`,
            [structure.id, instalment],
          )
        ).rows;
        const net = lines.reduce((sum, l) => sum + Number(l.amount_paise), 0);
        const issuedOn = instalment === 1 ? '2026-05-25' : '2026-08-25';
        const numbered = (
          await client.query<{ serial: number; number: string }>('SELECT * FROM invoice_next_number($1)', [seriesFor.get(student.branch_id)])
        ).rows[0]!;
        const inserted = (
          await client.query<{ id: string }>(
            `INSERT INTO invoice
               (tenant_id, branch_id, student_id, number, structure_id, academic_year, instalment_no,
                issued_on, due_on, status, series_id, serial)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'issued', $10, $11) RETURNING id`,
            [world.tenantId, student.branch_id, student.id, numbered.number, structure.id, YEAR, instalment,
              issuedOn, lines[0]!.due_on, seriesFor.get(student.branch_id), numbered.serial],
          )
        ).rows[0]!;
        for (const line of lines) {
          await client.query(
            `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
             VALUES ($1, $2, $3, $4, $5)`,
            [world.tenantId, inserted.id, line.fee_head_id, `${line.name}, instalment ${instalment}`, line.amount_paise],
          );
        }
        invoices += 1;
        audit({
          action: 'invoice.issued',
          entityType: 'invoice',
          entityId: inserted.id,
          branchId: student.branch_id,
          summary: `Invoice ${numbered.number} issued for instalment ${instalment}`,
          after: { number: numbered.number, instalmentNo: instalment, netPaise: net },
        });

        // What the family has paid against it.
        const how = standing.get(student.guardian)!;
        const pay =
          how === 'clear' ? net
          : how === 'partial' ? (instalment === 1 ? net : Math.round(net / 2 / 100) * 100)
          : how === 'overdue' ? (instalment === 1 ? net : 0)
          : how === 'behind' ? (instalment === 1 ? Math.round((net * 0.6) / 100) * 100 : 0)
          : 0;
        if (pay <= 0) continue;
        // Cleared instalment 1 in the first fortnight of June, instalment 2 in the first of September.
        const day = 1 + Math.floor(random() * 12);
        // Some of the second instalment comes in late, this month, so that today's collection is not empty.
        const thisMonth = instalment === 2 && random() < 0.3;
        const paidAt = thisMonth
          ? `${iso(TODAY).slice(0, 7)}-${String(1 + Math.floor(random() * TODAY.getUTCDate())).padStart(2, '0')}T11:15:00+05:30`
          : instalment === 1 ? `2026-06-${String(day).padStart(2, '0')}T10:30:00+05:30` : `2026-09-${String(day).padStart(2, '0')}T11:15:00+05:30`;
        const method = METHODS[Math.floor(random() * METHODS.length)]!;
        const online = method === 'upi' || method === 'card';
        receipt += 1;
        const receiptNo = `RCT/${FY.slice(2, 4)}${FY.slice(5, 7)}/${String(receipt).padStart(5, '0')}`;
        const paymentId = (
          await client.query<{ id: string }>(
            `INSERT INTO payment
               (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state, provider, provider_ref,
                transfer_account_ref, receipt_no, paid_at, idempotency_key)
             VALUES ($1, $2, $3, $4, $5, 'succeeded', 'held', $6, $7, $8, $9, $10, $11)
             ON CONFLICT (tenant_id, idempotency_key) DO NOTHING RETURNING id`,
            [world.tenantId, student.branch_id, inserted.id, pay, method,
              online ? 'razorpay' : null, online ? `pay_seed_${numbered.serial}_${student.branch_id.slice(-4)}` : null,
              online ? 'acc_greenwood_seed' : null, receiptNo, paidAt, `seed-year:pay:${numbered.number}`],
          )
        ).rows[0];
        if (!paymentId) continue;
        payments += 1;
        collected += pay;
        audit({
          action: 'payment.recorded',
          entityType: 'payment',
          entityId: paymentId.id,
          branchId: student.branch_id,
          summary: `${method === 'cash' || method === 'cheque' ? 'Counter payment' : 'Online payment'} against ${numbered.number}, receipt ${receiptNo}`,
          after: { invoiceId: inserted.id, amountPaise: pay, method, receiptNo },
        });
      }
    }

    // Money that has reached the bank. Online payments older than two weeks were
    // swept into a monthly payout; the newest are still held in escrow.
    const cutoff = iso(addDays(TODAY, -14));
    const unsettled = await client.query<{ id: string; amount_paise: string; month: string }>(
      `SELECT id, amount_paise, to_char(paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month
         FROM payment
        WHERE tenant_id = $1 AND provider = 'razorpay' AND status = 'succeeded' AND settlement_id IS NULL
          AND invoice_id IS NOT NULL AND paid_at < $2::date AND provider_ref LIKE 'pay_seed_%'`,
      [world.tenantId, cutoff],
    );
    const byMonth = new Map<string, { ids: string[]; gross: number }>();
    for (const p of unsettled.rows) {
      const m = byMonth.get(p.month) ?? { ids: [], gross: 0 };
      m.ids.push(p.id);
      m.gross += Number(p.amount_paise);
      byMonth.set(p.month, m);
    }
    for (const [month, batch] of byMonth) {
      const fee = Math.round(batch.gross * 0.02);
      const tax = Math.round(fee * 0.18);
      const settledOn = `${month}-28`;
      const settlementId = (
        await client.query<{ id: string }>(
          `INSERT INTO settlement (tenant_id, provider, provider_ref, gross_paise, fee_paise, tax_paise, net_paise, settled_on, status)
           VALUES ($1, 'razorpay', $2, $3, $4, $5, $6, $7, 'processed')
           ON CONFLICT (tenant_id, provider, provider_ref) DO NOTHING RETURNING id`,
          [world.tenantId, `setl_seed_${month}`, batch.gross, fee, tax, batch.gross - fee - tax, settledOn],
        )
      ).rows[0];
      if (!settlementId) continue;
      await client.query(
        `UPDATE payment SET escrow_state = 'settled', settled_at = $2::date, settlement_id = $3 WHERE id = ANY($1::uuid[])`,
        [batch.ids, settledOn, settlementId.id],
      );
      audit({
        action: 'settlement.imported',
        entityType: 'settlement',
        entityId: settlementId.id,
        summary: `Payout setl_seed_${month} of ${batch.ids.length} payments reached the bank`,
        after: { grossPaise: batch.gross, feePaise: fee, taxPaise: tax, payments: batch.ids.length },
      });
    }
  });
  log(`invoices: ${invoices} new, payments: ${payments} (Rs ${(collected / 100).toLocaleString('en-IN')})`);
}

/** Salary components and leave types: the rows payroll and leave hang off, which no route creates yet. */
async function hrLookups(world: World, pool: Pool): Promise<void> {
  await audited(pool, world, { userId: world.principalId, label: 'Lakshmi Raghavan', role: 'principal' }, async (client, audit) => {
    const components: [string, string, 'earning' | 'deduction', boolean][] = [
      ['basic', 'Basic', 'earning', false], ['hra', 'House rent allowance', 'earning', false],
      ['da', 'Dearness allowance', 'earning', false], ['pf', 'Provident fund', 'deduction', true],
      ['pt', 'Professional tax', 'deduction', true],
    ];
    for (const [i, [key, name, kind, statutory]] of components.entries()) {
      const r = await client.query<{ id: string }>(
        `INSERT INTO salary_component (tenant_id, key, name, kind, statutory, ordinal) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, key) DO NOTHING RETURNING id`,
        [world.tenantId, key, name, kind, statutory, i],
      );
      if (r.rows[0]) audit({ action: 'salary_component.added', entityType: 'salary_component', entityId: r.rows[0].id, summary: `Salary component ${name} added`, after: { key, kind } });
    }
    const leaveTypes: [string, string, boolean, number | null][] = [
      ['casual', 'Casual leave', false, 12], ['sick', 'Sick leave', false, 10], ['earned', 'Earned leave', false, 15], ['lop', 'Loss of pay', true, null],
    ];
    for (const [key, name, unpaid, days] of leaveTypes) {
      const r = await client.query<{ id: string }>(
        `INSERT INTO leave_type (tenant_id, key, name, unpaid, annual_days) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, key) DO NOTHING RETURNING id`,
        [world.tenantId, key, name, unpaid, days],
      );
      if (r.rows[0]) audit({ action: 'leave_type.added', entityType: 'leave_type', entityId: r.rows[0].id, summary: `Leave type ${name} added`, after: { key, unpaid, annualDays: days } });
    }
  });
}

/**
 * Gives each seeded staff member a designation, category and department
 * (S3-API-61), so the register's Role column is not "Not recorded" for
 * everybody. Fills only what is still empty, so a record the school has since
 * edited is left as they have it and a second run changes nothing.
 */
async function staffRoles(world: World, pool: Pool): Promise<void> {
  const named: Record<string, [string, string, string]> = {
    'GW-PRINCIPAL': ['Principal', 'administration', 'Administration'],
    'GW-HOD': ['Head of Science', 'teaching', 'Science'],
    'GW-ACCOUNTS': ['Accounts Officer', 'administration', 'Accounts'],
    'GW-TRANSPORT': ['Transport In-charge', 'support', 'Transport'],
  };
  await audited(pool, world, { userId: world.principalId, label: 'Lakshmi Raghavan', role: 'principal' }, async (client, audit) => {
    const rows = (await client.query<{ id: string; employee_no: string; full_name: string }>(
      'SELECT id, employee_no, full_name FROM staff WHERE tenant_id = $1 AND designation IS NULL', [world.tenantId])).rows;
    for (const row of rows) {
      const section = /^GW-T-[A-Z]+-(\d+[A-Z])$/.exec(row.employee_no)?.[1];
      const [designation, category, department] = named[row.employee_no] ?? (section ? [`Class Teacher, ${section}`, 'teaching', 'Academics'] : ['Staff', 'support', 'Operations']);
      await client.query(
        `UPDATE staff SET designation = $2, category = COALESCE(category, $3), department = COALESCE(department, $4) WHERE id = $1`,
        [row.id, designation, category, department],
      );
      audit({ action: 'staff.updated', entityType: 'staff', entityId: row.id, summary: `${row.full_name}: ${designation}`, after: { designation, category, department } });
    }
  });
}

/** Standing salaries, one payroll run per campus for last month (paid), and a pending leave request. */
async function payrollAndLeave(world: World, pool: Pool): Promise<void> {
  const t = world.tokens.principal;
  const staff = (await call<{ items: { id: string; fullName: string; designation?: string }[] }>(t, 'GET', '/staff?pageSize=100')).items;
  const components = await call<{ id: string; key: string }[]>(t, 'GET', '/staff/salary-components');
  const component = new Map(components.map((c) => [c.key, c.id]));
  const rows = (await pool.query<{ id: string; branch_id: string; employee_no: string }>('SELECT id, branch_id, employee_no FROM staff WHERE tenant_id = $1', [world.tenantId])).rows;
  const branchOf = new Map(rows.map((r) => [r.id, r.branch_id]));
  const empNo = new Map(rows.map((r) => [r.id, r.employee_no]));
  const leaders = new Set(['GW-PRINCIPAL', 'GW-HOD', 'GW-ACCOUNTS', 'GW-TRANSPORT']);

  // ------------------------------------------------------ standing pay
  const lineFor = new Map<string, { componentId: string; amountPaise: number }[]>();
  for (const person of staff) {
    const leader = leaders.has(empNo.get(person.id) ?? '');
    const basic = (leader ? 85_000 : 42_000) * 100;
    const wanted = [
      { componentId: component.get('basic')!, amountPaise: basic },
      { componentId: component.get('hra')!, amountPaise: Math.round(basic * 0.2) },
      { componentId: component.get('da')!, amountPaise: Math.round(basic * 0.1) },
      { componentId: component.get('pf')!, amountPaise: Math.round(basic * 0.12) },
      { componentId: component.get('pt')!, amountPaise: 20_000 },
    ];
    lineFor.set(person.id, wanted);
    const have = await call<unknown[]>(t, 'GET', `/staff/${person.id}/salary`);
    if (have.length) continue;
    for (const w of wanted) {
      await call(t, 'POST', `/staff/${person.id}/salary`, { ...w, effectiveFrom: '2026-04-01' });
    }
  }

  // ------------------------------------------------------ last month's run
  const first = new Date(Date.UTC(TODAY.getUTCFullYear(), TODAY.getUTCMonth() - 1, 1));
  const period = iso(first);
  let runs = 0;
  for (const branchId of Object.values(world.branches)) {
    const existing = await pool.query<{ id: string; status: string }>(
      'SELECT id, status FROM payroll_run WHERE tenant_id = $1 AND branch_id = $2 AND period = $3',
      [world.tenantId, branchId, period],
    );
    let runId = existing.rows[0]?.id;
    let status = existing.rows[0]?.status ?? 'none';
    if (!runId) {
      const run = await call<{ id: string }>(t, 'POST', '/staff/payroll', { branchId, period });
      runId = run.id;
      status = 'draft';
      runs += 1;
    }
    if (status === 'draft') {
      for (const person of staff.filter((s) => branchOf.get(s.id) === branchId)) {
        await call(t, 'POST', `/staff/payroll/${runId}/payslips`, { staffId: person.id, lines: lineFor.get(person.id), lopDays: 0 });
      }
      await call(t, 'POST', `/staff/payroll/${runId}/status`, { status: 'approved' });
      status = 'approved';
    }
    if (status === 'approved') await call(world.tokens.accounts, 'POST', `/staff/payroll/${runId}/status`, { status: 'paid' });
  }
  log(`payroll: ${runs} new runs for ${period.slice(0, 7)}, ${staff.length} staff on standing pay`);

  // ------------------------------------------------------ one pending leave
  const types = await call<{ id: string; key: string }[]>(t, 'GET', '/staff/leave-types');
  const teacher = world.sections.find((s) => s.branch === 'MAIN' && s.grade === 8 && s.letter === 'A')!;
  const pending = await call<{ staffId: string }[]>(t, 'GET', '/staff/leave?status=pending');
  if (!pending.some((p) => p.staffId === teacher.teacherStaffId)) {
    let start = addDays(TODAY, 7);
    while (start.getUTCDay() === 0 || start.getUTCDay() === 6) start = addDays(start, 1);
    await call(t, 'POST', '/staff/leave', {
      staffId: teacher.teacherStaffId, leaveTypeId: types.find((x) => x.key === 'casual')!.id,
      startsOn: iso(start), endsOn: iso(addDays(start, 1)), reason: 'A family wedding in Coimbatore',
    });
    log('leave: one pending request for the principal to decide');
  }
}

/** An exam with two papers, marks entered by the class teacher, signed off by the HOD, published by the principal. */
async function exam(world: World, subjects: Record<string, string[]>, pool: Pool): Promise<void> {
  const section = world.sections.find((s) => s.branch === 'MAIN' && s.grade === 10 && s.letter === 'A')!;
  const principal = world.tokens.principal;
  const name = 'Mid-term Examination';
  const exams = await call<{ id: string; name: string }[]>(principal, 'GET', `/exams?classId=${section.classId}`);
  let examId = exams.find((e) => e.name === name)?.id;
  if (!examId) {
    examId = (await call<{ id: string }>(principal, 'POST', '/exams', {
      classId: section.classId, name, termLabel: 'Term 1', startsOn: iso(addDays(TODAY, -21)), endsOn: iso(addDays(TODAY, -16)),
    })).id;
  }
  const kids = (await pool.query<{ id: string }>('SELECT id FROM student WHERE section_id = $1 ORDER BY admission_no', [section.id])).rows;
  const random = rng(20261012);
  const detail = await call<{ papers?: { id: string; subjectId: string; marksStatus: string; status: string }[] }>(principal, 'GET', `/exams/${examId}`);
  for (const [index, subjectName] of ['Mathematics', 'Science'].entries()) {
    const subjectId = subjects['MAIN']![index === 0 ? 0 : 2]!;
    // Drawn before the existence check so a re-run consumes the generator identically.
    const entries = kids.map((k) => {
      const absent = random() < 0.05;
      return absent ? { studentId: k.id, absent: true } : { studentId: k.id, marks: Math.round((0.35 + random() * 0.62) * 50 * 2) / 2 };
    });
    let paper = detail.papers?.find((p) => p.subjectId === subjectId);
    if (!paper) {
      paper = await call(principal, 'POST', `/exams/${examId}/papers`, { subjectId, totalMarks: 50, durationMinutes: 90 });
      for (const [label, marks] of [['Section A, objective questions', 20], ['Section B, short answers', 20], ['Section C, long answer', 10]] as const) {
        await call(principal, 'POST', `/exams/papers/${paper!.id}/items`, { prompt: `${subjectName}: ${label}`, answerKey: 'As per the marking scheme', marks });
      }
      paper!.status = 'draft';
    }
    if (paper!.status === 'draft') {
      await call(principal, 'POST', `/exams/papers/${paper!.id}/submit`);
      paper!.status = 'in_review';
    }
    if (paper!.status === 'in_review') {
      await call(world.tokens.hod, 'POST', `/exams/papers/${paper!.id}/sign-off`, { sealedUntil: iso(TODAY) });
      paper!.marksStatus = 'entering';
    }
    if (paper!.marksStatus === 'published') continue;
    if (!paper!.marksStatus || paper!.marksStatus === 'entering') {
      await call(principal, 'PUT', `/exams/papers/${paper!.id}/marks`, { entries });
      await call(principal, 'POST', `/exams/papers/${paper!.id}/marks/submit`);
      paper!.marksStatus = 'submitted';
    }
    if (paper!.marksStatus !== 'signed_off') await call(world.tokens.hod, 'POST', `/exams/papers/${paper!.id}/marks/sign-off`, { note: 'Checked against the answer sheets.' });
    await call(principal, 'POST', `/exams/papers/${paper!.id}/marks/publish`);
  }
  log(`exam: ${name} for Grade 10 A, 2 papers, ${kids.length} pupils marked and published`);
}

/** A course with three lessons, a library with a loan out and one overdue, a hostel block, a published event. */
async function campusLife(world: World, subjects: Record<string, string[]>, pool: Pool): Promise<void> {
  const t = world.tokens.principal;
  const main = world.branches['MAIN']!;
  const section = world.sections.find((s) => s.branch === 'MAIN' && s.grade === 10 && s.letter === 'A')!;

  // ----------------------------------------------------------------- course
  const title = 'Grade 10 Mathematics: Quadratic equations';
  const courses = await call<{ items: { id: string; title: string }[] }>(t, 'GET', `/learning/courses?branchId=${main}&academicYear=${YEAR}`);
  if (!courses.items.some((c) => c.title === title)) {
    const lessons = ['Standard form and roots', 'Solving by factorisation', 'The quadratic formula and the discriminant'];
    const items: { contentItemId: string; sectionTitle: string }[] = [];
    for (const lesson of lessons) {
      const item = await call<{ id: string }>(t, 'POST', '/learning/content', {
        kind: 'notes', title: lesson, branchId: main, classId: section.classId, subjectId: subjects['MAIN']![0], language: 'en',
        description: `Notes for the lesson: ${lesson}.`,
      });
      await call(world.tokens.hod, 'POST', `/learning/content/${item.id}/review`, { decision: 'approve', note: 'Matches the syllabus.' });
      items.push({ contentItemId: item.id, sectionTitle: 'Unit 4' });
    }
    const course = await call<{ id: string }>(t, 'POST', '/learning/courses', {
      academicYear: YEAR, branchId: main, classId: section.classId, subjectId: subjects['MAIN']![0], title,
      summary: 'Three short lessons on quadratics, with the board-exam pattern in mind.',
    });
    await call(t, 'PUT', `/learning/courses/${course.id}/playlist`, { items });
    await call(t, 'POST', `/learning/courses/${course.id}/publish`);
    await call(t, 'POST', `/learning/courses/${course.id}/enrolments`, { sectionId: section.id, source: 'section' });
    log('course: published with 3 lessons, Grade 10 A enrolled');
  }

  // ----------------------------------------------------------------- library
  await call(t, 'PUT', '/library/policy', { branchId: main, loanDays: 14, finePerDayPaise: 200, maxOpenLoans: 3 });
  const books: [string, string, string, string][] = [
    ['Wings of Fire', 'A. P. J. Abdul Kalam', 'Biography', '9788173711466'],
    ['The Discovery of India', 'Jawaharlal Nehru', 'History', '9780143031031'],
    ['Malgudi Days', 'R. K. Narayan', 'Fiction', '9780143039655'],
    ['Concepts of Physics, Part 1', 'H. C. Verma', 'Science', '9788177091878'],
    ['A Brief History of Time', 'Stephen Hawking', 'Science', '9780553380163'],
  ];
  const have = await call<{ items: { title: string }[] }>(t, 'GET', `/library/titles?branchId=${main}&pageSize=100`);
  for (const [i, [bookTitle, author, subject, isbn]] of books.entries()) {
    if (have.items.some((x) => x.title === bookTitle)) continue;
    await call(t, 'POST', '/library/titles', {
      branchId: main, title: bookTitle, author, subject, isbn, language: 'English',
      copies: [1, 2, 3].map((n) => ({ accessionNo: `GW-LIB-${i + 1}${n}`, pricePaise: 29_900 })),
    });
  }
  const loans = await call<{ items: { id: string; accessionNo: string }[] }>(t, 'GET', `/library/loans?branchId=${main}&status=all`);
  const pupils = (await pool.query<{ id: string }>('SELECT id FROM student WHERE section_id = $1 ORDER BY admission_no LIMIT 2', [section.id])).rows;
  if (!loans.items.some((l) => l.accessionNo === 'GW-LIB-11')) await call(t, 'POST', '/library/loans', { accessionNo: 'GW-LIB-11', studentId: pupils[0]!.id });
  // Both are current. A loan cannot be made late on purpose: the API will not issue a book already
  // due and the database fixes the issue date, so the overdue and fine screens fill only with time.
  if (!loans.items.some((l) => l.accessionNo === 'GW-LIB-41')) {
    await call(t, 'POST', '/library/loans', { accessionNo: 'GW-LIB-41', studentId: pupils[1]!.id, dueOn: iso(addDays(TODAY, 3)) });
  }
  log('library: 5 titles, 15 copies, 2 loans out');

  // ----------------------------------------------------------------- hostel
  type Grid = { blocks: { id: string; name: string; rooms: { id: string; beds: { id: string; occupant?: unknown }[] }[] }[] };
  const grid = await call<Grid>(t, 'GET', `/hostel/grid?branchId=${main}`);
  let block = grid.blocks.find((b) => b.name === 'Sunrise Hostel');
  if (!block) {
    const created = await call<{ id: string }>(t, 'POST', '/hostel/blocks', { branchId: main, name: 'Sunrise Hostel', kind: 'mixed' });
    for (const [floor, label] of [[1, 'G-01'], [1, 'G-02'], [2, 'F-01']] as [number, string][]) {
      await call(t, 'POST', `/hostel/blocks/${created.id}/rooms`, { floor, label, beds: ['A', 'B', 'C', 'D'] });
    }
    block = (await call<Grid>(t, 'GET', `/hostel/grid?branchId=${main}`)).blocks.find((b) => b.name === 'Sunrise Hostel')!;
  }
  const beds = block.rooms.flatMap((r) => r.beds);
  if (!beds.some((b) => b.occupant)) {
    const pupils = (await pool.query<{ id: string }>(
      'SELECT id FROM student WHERE section_id = $1 ORDER BY admission_no OFFSET 4 LIMIT 3',
      [section.id],
    )).rows;
    for (const [i, pupil] of pupils.entries()) await call(t, 'POST', '/hostel/allotments', { bedId: beds[i]!.id, studentId: pupil.id });
    log(`hostel: Sunrise Hostel with ${beds.length} beds, ${pupils.length} allotted`);
  }

  // ------------------------------------------------------------------ event
  const sports = 'Annual Sports Day';
  const events = await call<{ events: { title: string }[] }>(t, 'GET', `/events?from=${iso(addDays(TODAY, -30))}&to=${iso(addDays(TODAY, 120))}&branchId=${main}`);
  if (!events.events.some((e) => e.title === sports)) {
    const e = await call<{ id: string }>(t, 'POST', '/events', {
      branchId: main, title: sports, startsOn: iso(addDays(TODAY, 21)), startsAt: '09:00', endsAt: '15:30',
      location: 'School ground', description: 'Track and field events, house relay and the march past. Parents are welcome from 10 am.',
    });
    await call(t, 'POST', `/events/${e.id}/publish`);
    log('event: Annual Sports Day published to the apps');
  }
}


/** An upsert for a login with a password, audited. Returns the user id. */
async function login(
  client: PoolClient,
  audit: (e: AuditEvent) => void,
  tenantId: string,
  person: { name: string; email: string },
  hash: string,
): Promise<string> {
  let row = (await client.query<{ id: string }>('SELECT id FROM app_user WHERE tenant_id = $1 AND email = $2', [tenantId, person.email])).rows[0];
  if (!row) {
    row = (await client.query<{ id: string }>(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, person.name, person.email],
    )).rows[0]!;
    audit({ action: 'user.created', entityType: 'user', entityId: row.id, summary: `${person.name} was given a login`, after: { email: person.email } });
  }
  await client.query(
    `INSERT INTO user_credential (user_id, tenant_id, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO NOTHING`,
    [row.id, tenantId, hash],
  );
  return row.id;
}

/**
 * The two roles the sandbox lacked: a group director, who compares campuses
 * and reads no child record (the matrix leaves that role for a school to
 * author, so it is authored here), and the operator of the platform itself.
 */
async function extraRoles(world: World, pool: Pool): Promise<void> {
  const hash = await hashPassword(PASSWORD);

  await audited(pool, world, { userId: world.principalId, label: 'Lakshmi Raghavan', role: 'principal' }, async (client, audit) => {
    const role = await client.query<{ id: string }>(
      `INSERT INTO role (tenant_id, key, name, description, is_system) VALUES ($1, 'group_director', 'Group director',
         'Compares the campuses on attendance, fee collection and marks. Aggregates only; no pupil record.', false)
       ON CONFLICT (tenant_id, key) DO NOTHING RETURNING id`,
      [world.tenantId],
    );
    let roleId = role.rows[0]?.id;
    if (roleId) {
      audit({ action: 'role.created', entityType: 'role', entityId: roleId, summary: 'Role Group director authored', after: { key: 'group_director' } });
    } else {
      roleId = (await client.query<{ id: string }>("SELECT id FROM role WHERE tenant_id = $1 AND key = 'group_director'", [world.tenantId])).rows[0]!.id;
    }
    const cell = await client.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'group_benchmarking', 'R')
       ON CONFLICT (role_id, module) DO NOTHING`,
      [world.tenantId, roleId],
    );
    if (cell.rowCount) audit({ action: 'role.permission_set', entityType: 'role', entityId: roleId, summary: 'Group director may read group_benchmarking', after: { module: 'group_benchmarking', level: 'R' } });
    const userId = await login(client, audit, world.tenantId, { name: 'Ramesh Iyengar', email: 'group.director@greenwood.example' }, hash);
    const grant = await client.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [world.tenantId, userId, roleId],
    );
    if (grant.rowCount) audit({ action: 'role_grant.created', entityType: 'user', entityId: userId, summary: 'Group director granted across every campus', after: { role: 'group_director' } });
  });

  // The platform tenant, as `pnpm platform:bootstrap` makes it, then somebody to sign in as.
  const platformSlug = process.env['PLATFORM_SLUG'] ?? 'platform';
  const platform = await pool.connect();
  let platformId: string;
  try {
    await platform.query('BEGIN');
    await platform.query("INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, 'platform') ON CONFLICT DO NOTHING", [platformSlug, process.env['PLATFORM_NAME'] ?? 'Realtime Schools']);
    platformId = (await platform.query<{ id: string }>("SELECT id FROM tenant WHERE kind = 'platform'")).rows[0]!.id;
    await platform.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform') ON CONFLICT (tenant_id, code) DO NOTHING", [platformId]);
    await applyPlatformPreset(platform, platformId, readPlatformPreset());
    await platform.query('COMMIT');
  } catch (error) {
    await platform.query('ROLLBACK');
    throw error;
  } finally {
    platform.release();
  }
  await audited(pool, world, { label: 'Seed (S3-DAT-07)', role: 'system', tenantId: platformId }, async (client, audit) => {
    const userId = await login(client, audit, platformId, { name: 'Priya Venkatesh', email: 'operator@platform.example' }, hash);
    const roleId = (await client.query<{ id: string }>("SELECT id FROM role WHERE tenant_id = $1 AND key = 'platform_operator'", [platformId])).rows[0]!.id;
    const grant = await client.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [platformId, userId, roleId]);
    if (grant.rowCount) audit({ action: 'role_grant.created', entityType: 'user', entityId: userId, summary: 'Platform operator granted', after: { role: 'platform_operator' } });
    // The Learn marketplace's own staff (S4-PLT-06, ADR-0025): a person of their own, who sees that section and no school.
    const lmsUserId = await login(client, audit, platformId, { name: 'Kavya Raman', email: 'lms@platform.example' }, hash);
    const lmsRoleId = (await client.query<{ id: string }>("SELECT id FROM role WHERE tenant_id = $1 AND key = 'lms_operator'", [platformId])).rows[0]!.id;
    const lmsGrant = await client.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [platformId, lmsUserId, lmsRoleId]);
    if (lmsGrant.rowCount) audit({ action: 'role_grant.created', entityType: 'user', entityId: lmsUserId, summary: 'LMS operator granted', after: { role: 'lms_operator' } });
  });
  log('roles: group director, platform operator and LMS operator can sign in');
}

function printLogins(world: World): void {
  const teacher = world.sections[0]!;
  const rows: [string, string, string, string][] = [
    ['Principal', SLUG, 'principal@greenwood.example', PASSWORD],
    ['HOD (science)', SLUG, 'hod.science@greenwood.example', PASSWORD],
    ['Accounts', SLUG, 'accounts@greenwood.example', PASSWORD],
    ['Transport manager', SLUG, 'transport@greenwood.example', PASSWORD],
    ['Class teacher (6 A, Anna Nagar)', SLUG, teacher.teacherEmail, PASSWORD],
    ['Group director', SLUG, 'group.director@greenwood.example', PASSWORD],
    ['Platform operator', process.env['PLATFORM_SLUG'] ?? 'platform', 'operator@platform.example', PASSWORD],
    ['LMS operator', process.env['PLATFORM_SLUG'] ?? 'platform', 'lms@platform.example', PASSWORD],
    ['Parent (mobile)', SLUG, '+9190000xxxxx, e.g. +919000010001', 'one-time code in the API log'],
    ['Pupil (mobile)', SLUG, '+91900020xxxx, Grade 10 Anna Nagar', 'one-time code in the API log'],
  ];
  process.stdout.write('\n  Logins (role, school code, who, secret)\n');
  for (const [role, school, who, secret] of rows) {
    process.stdout.write(`    ${role.padEnd(32)} ${school.padEnd(18)} ${who.padEnd(44)} ${secret}\n`);
  }
  process.stdout.write('\n');
}

// ---------------------------------------------------------------------- main

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') throw new Error('The seed must never run against production.');
  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
  const pool = new Pool({ connectionString: url });
  ownPool = pool;
  const only = process.argv.slice(2);
  const want = (step: string): boolean => !only.length || only.includes(step);
  try {
    const client = await pool.connect();
    let world: World;
    try {
      world = await loadWorld(client);
    } finally {
      client.release();
    }
    const { subjects, periods } = await academics(world);
    if (want('timetable')) await timetable(world, subjects, periods);
    if (want('attendance')) await attendance(world);
    if (want('fees')) await fees(world, pool);
    if (want('hr')) {
      await hrLookups(world, pool);
      await staffRoles(world, pool);
      await payrollAndLeave(world, pool);
    }
    if (want('exam')) await exam(world, subjects, pool);
    if (want('life')) await campusLife(world, subjects, pool);
    if (want('roles')) await extraRoles(world, pool);
    printLogins(world);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`\n  ${(error as Error).message}\n\n`);
  process.exit(1);
});
