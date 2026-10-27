import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { hashPassword } from '../auth/password';
import { applyMatrix, readMatrix } from '../authz/matrix';
import { DEFAULT_LISTS } from '../settings/lookup.defaults';

/**
 * One realistic school, so that every screen has something to render and
 * nobody has to invent test data twice.
 *
 * Three properties it has to keep:
 *
 *   Idempotent. Running it again changes nothing, so it can be part of setting
 *   up a machine rather than a thing you do once and are afraid to repeat.
 *
 *   Deterministic. The same names, the same admission numbers, the same
 *   children in the same sections every time - so that a bug report saying
 *   "ADM-0042 shows the wrong guardian" means something.
 *
 *   Refused in production. There is nothing here that should ever exist in a
 *   real school's database, and a seed that can run against one is a seed that
 *   eventually will.
 */
const TENANT_SLUG = 'greenwood-public';
const ACADEMIC_YEAR = '2026-27';
const PASSWORD = 'sandbox school password';

/**
 * A small linear congruential generator, seeded by a constant.
 *
 * Math.random would give a different school every run, and "it worked on my
 * machine" would become literally true.
 */
function rng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const FIRST_NAMES = [
  'Aarav', 'Aditi', 'Ananya', 'Arjun', 'Dhruv', 'Diya', 'Ishaan', 'Kavya',
  'Meera', 'Neha', 'Nikhil', 'Priya', 'Rahul', 'Riya', 'Rohan', 'Sanya',
  'Tara', 'Varun', 'Vikram', 'Zoya',
];
const SURNAMES = [
  'Menon', 'Iyer', 'Reddy', 'Sharma', 'Nair', 'Rao', 'Kulkarni', 'Banerjee',
  'Chatterjee', 'Desai', 'Gupta', 'Pillai',
];

const STAFF = [
  { key: 'principal', name: 'Lakshmi Raghavan', email: 'principal@greenwood.example' },
  { key: 'hod', name: 'Suresh Kamath', email: 'hod.science@greenwood.example' },
  { key: 'accounts', name: 'Fatima Sheikh', email: 'accounts@greenwood.example' },
  { key: 'transport', name: 'Joseph D Souza', email: 'transport@greenwood.example' },
];

/** Realistic enough to be worth masking: this is what field_mask hides. */
const MEDICAL_NOTES = [
  'Asthma. Inhaler kept in the front office.',
  'Peanut allergy - EpiPen with the class teacher.',
  'Wears glasses; seat near the front.',
];
const COUNSELLOR_NOTES = [
  'Settling in after a move from Pune. Check in weekly.',
  'Anxious about exams; parents aware.',
];

async function upsertUser(
  client: PoolClient,
  tenantId: string,
  person: { name: string; email?: string; phone?: string },
): Promise<string> {
  const found = await client.query<{ id: string }>(
    `SELECT id FROM app_user
      WHERE tenant_id = $1 AND (($2::text IS NOT NULL AND email = $2) OR ($3::text IS NOT NULL AND phone = $3))`,
    [tenantId, person.email ?? null, person.phone ?? null],
  );
  if (found.rows[0]) return found.rows[0].id;

  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO app_user (tenant_id, full_name, email, phone, status)
     VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
    [tenantId, person.name, person.email ?? null, person.phone ?? null],
  );
  return rows[0]!.id;
}

/**
 * A staff-register row for a seeded login.
 *
 * Chat (0044) only seats somebody as staff, or lets them moderate, when their
 * login is on the register - so a seed whose teachers had no staff record
 * would have no teacher able to open a class group. Idempotent on the
 * employee number; an existing row is left as the school has it.
 */
async function registerStaff(
  client: PoolClient,
  tenantId: string,
  branchId: string,
  employeeNo: string,
  fullName: string,
  userId: string,
): Promise<void> {
  await client.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
     VALUES ($1, $2, $3, $4, $5, DATE '2020-06-01')
     ON CONFLICT DO NOTHING`,
    [tenantId, branchId, employeeNo, fullName, userId],
  );
}

/**
 * The default lookup lists, in SQL rather than through SettingsService.
 *
 * The seed holds a raw client and no Nest context, and `mutate()`
 * rightly refuses to run without one. Written here rather than by
 * booting an application context for one insert - and idempotent by
 * `ON CONFLICT DO NOTHING` rather than by checking first, so two
 * seeds racing cannot both decide the row is missing.
 */
async function installDefaultLists(client: PoolClient, tenantId: string): Promise<number> {
  let added = 0;

  for (const list of DEFAULT_LISTS) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO lookup_list (tenant_id, key, name, description, system)
       VALUES ($1, $2, $3, $4, true)
       ON CONFLICT (tenant_id, key) DO NOTHING
       RETURNING id`,
      [tenantId, list.key, list.name, list.description],
    );

    const id = rows[0]?.id;
    // Already there, and whatever the school has done to it since is
    // theirs. Nothing below should reach an existing list.
    if (!id) continue;
    added += 1;

    for (const [ordinal, option] of list.options.entries()) {
      await client.query(
        `INSERT INTO lookup_option (tenant_id, list_id, value, label, ordinal)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, list_id, value) DO NOTHING`,
        [tenantId, id, option.value, option.label, ordinal],
      );
    }
  }

  return added;
}

async function seed(client: PoolClient): Promise<void> {
  const matrix = readMatrix();
  const random = rng(20260906);

  // ---------------------------------------------------------------- school
  await client.query(
    `INSERT INTO tenant (slug, name) VALUES ($1, 'Greenwood Public School')
     ON CONFLICT (slug) DO NOTHING`,
    [TENANT_SLUG],
  );
  const { rows: tenantRows } = await client.query<{ id: string }>(
    'SELECT id FROM tenant WHERE slug = $1',
    [TENANT_SLUG],
  );
  const tenantId = tenantRows[0]!.id;

  // Two branches, because a single-campus seed hides every bug that only shows
  // up when branch scope matters.
  const branches: Record<string, string> = {};
  for (const [code, name] of [
    ['MAIN', 'Anna Nagar Campus'],
    ['NORTH', 'Mogappair Campus'],
  ]) {
    await client.query(
      `INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, code) DO NOTHING`,
      [tenantId, code, name],
    );
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM branch WHERE tenant_id = $1 AND code = $2',
      [tenantId, code],
    );
    branches[code!] = rows[0]!.id;
  }

  // ----------------------------------------------------------------- roles
  //
  // The matrix roles, plus `parent`.
  //
  // The handoff's permission matrix is a sample of five roles; its screen map
  // lists ten, among them "Parent / student - MOBILE - own child / own record".
  // So the role exists here with no cells at all: what a parent may see is not
  // a module grant, it is guardianship, and S1-API-06 is what turns that into
  // an answer. applyMatrix leaves roles it does not know about alone, which is
  // the behaviour a school with its own roles needs anyway.
  const roleIds: Record<string, string> = {};
  for (const roleKey of [...matrix.roleKeys, 'parent']) {
    await client.query(
      `INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $3, true)
       ON CONFLICT (tenant_id, key) DO NOTHING`,
      [tenantId, roleKey, matrix.roleNames[roleKey] ?? 'Parent'],
    );
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM role WHERE tenant_id = $1 AND key = $2',
      [tenantId, roleKey],
    );
    roleIds[roleKey] = rows[0]!.id;
  }
  const applied = await applyMatrix(client, tenantId, matrix);

  /*
   * The lists every dropdown reads from.
   *
   * Without this a fresh database gets the tables and no rows, which
   * reads as the feature being broken rather than as a school that
   * has not set it up - the student form offers an empty Gender. The
   * same presets a school gets from Settings, installed the same way:
   * add what is missing and touch nothing that is already there, so
   * running the seed twice does not undo an edit.
   */
  const lists = await installDefaultLists(client, tenantId);

  // ----------------------------------------------------------------- staff
  const passwordHash = await hashPassword(PASSWORD);
  for (const person of STAFF) {
    const userId = await upsertUser(client, tenantId, person);
    await client.query(
      `INSERT INTO user_credential (user_id, tenant_id, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET password_hash = excluded.password_hash`,
      [userId, tenantId, passwordHash],
    );
    // No branch on these grants: the leadership team works across campuses,
    // which is what a NULL branch_id means.
    await client.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [tenantId, userId, roleIds[person.key]],
    );
    await registerStaff(
      client,
      tenantId,
      branches['MAIN']!,
      `GW-${person.key.toUpperCase()}`,
      person.name,
      userId,
    );
  }

  // ------------------------------------------------- classes and sections
  const sections: { id: string; branch: string; label: string }[] = [];
  for (const [code, grades] of [
    ['MAIN', [6, 7, 8, 9, 10]],
    ['NORTH', [6, 7, 8]],
  ] as [string, number[]][]) {
    for (const grade of grades) {
      await client.query(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (branch_id, academic_year, name) DO NOTHING`,
        [tenantId, branches[code], ACADEMIC_YEAR, `Grade ${grade}`, grade],
      );
      const { rows: classRows } = await client.query<{ id: string }>(
        'SELECT id FROM class WHERE branch_id = $1 AND academic_year = $2 AND name = $3',
        [branches[code], ACADEMIC_YEAR, `Grade ${grade}`],
      );
      const classId = classRows[0]!.id;

      for (const letter of code === 'MAIN' ? ['A', 'B'] : ['A']) {
        // A class teacher per section, which is what S1-API-06's scope points
        // at - a seed with no class teachers cannot exercise it.
        const teacherName = `${FIRST_NAMES[(grade + letter.charCodeAt(0)) % FIRST_NAMES.length]} ${
          SURNAMES[(grade * 2 + letter.charCodeAt(0)) % SURNAMES.length]
        }`;
        const teacherId = await upsertUser(client, tenantId, {
          name: teacherName,
          email: `teacher.${code.toLowerCase()}.${grade}${letter.toLowerCase()}@greenwood.example`,
        });
        await client.query(
          `INSERT INTO user_credential (user_id, tenant_id, password_hash) VALUES ($1, $2, $3)
           ON CONFLICT (user_id) DO UPDATE SET password_hash = excluded.password_hash`,
          [teacherId, tenantId, passwordHash],
        );
        // Scoped to the sections they are class teacher of, rather than to
        // the campus. Without the scope a class teacher would reach every
        // child at their branch, which is the bug S1-API-06 exists to prevent
        // and the one a seed should demonstrate rather than hide.
        await client.query(
          `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
           VALUES ($1, $2, $3, $4, '{"own_sections": true}'::jsonb)
           ON CONFLICT DO NOTHING`,
          [tenantId, teacherId, roleIds['class_teacher'], branches[code]],
        );
        await registerStaff(
          client,
          tenantId,
          branches[code]!,
          `GW-T-${code}-${grade}${letter}`,
          teacherName,
          teacherId,
        );

        await client.query(
          `INSERT INTO section (tenant_id, class_id, name, class_teacher_id, room, capacity)
           VALUES ($1, $2, $3, $4, $5, 40)
           ON CONFLICT (class_id, name) DO UPDATE SET class_teacher_id = excluded.class_teacher_id`,
          [tenantId, classId, letter, teacherId, `${grade}0${letter === 'A' ? 1 : 2}`],
        );
        const { rows } = await client.query<{ id: string }>(
          'SELECT id FROM section WHERE class_id = $1 AND name = $2',
          [classId, letter],
        );
        sections.push({ id: rows[0]!.id, branch: code, label: `Grade ${grade} ${letter}` });
      }
    }
  }

  // -------------------------------------------------- students and parents
  let admission = 0;
  let students = 0;
  let guardians = 0;
  let pupils = 0;

  for (const section of sections) {
    for (let i = 0; i < 12; i += 1) {
      admission += 1;
      const admissionNo = `ADM-${String(admission).padStart(4, '0')}`;
      const first = FIRST_NAMES[Math.floor(random() * FIRST_NAMES.length)]!;
      const surname = SURNAMES[Math.floor(random() * SURNAMES.length)]!;

      // About one child in six carries a note, so the masking is visible in
      // the seed rather than only in a test.
      const medical = random() < 0.17 ? MEDICAL_NOTES[Math.floor(random() * MEDICAL_NOTES.length)]! : null;
      const counsellor = random() < 0.1 ? COUNSELLOR_NOTES[Math.floor(random() * COUNSELLOR_NOTES.length)]! : null;

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO student
           (tenant_id, branch_id, admission_no, full_name, section_id, medical_notes, counsellor_notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (tenant_id, admission_no) DO UPDATE SET section_id = excluded.section_id
         RETURNING id`,
        [
          tenantId,
          branches[section.branch],
          admissionNo,
          `${first} ${surname}`,
          section.id,
          medical,
          counsellor,
        ],
      );
      const studentId = rows[0]!.id;
      students += 1;

      // A guardian per family, and every fourth family has two children - so
      // the child switcher in the parent app has something to switch between.
      const familyNo = Math.ceil(admission / (admission % 4 === 0 ? 2 : 1));
      const parentPhone = `+9190000${String(10000 + familyNo).slice(-5)}`;
      const parentId = await upsertUser(client, tenantId, {
        name: `${SURNAMES[familyNo % SURNAMES.length]} parent`,
        phone: parentPhone,
      });
      // Scoped to their own children. Without the scope the grant has no
      // narrowing, and no narrowing means the whole campus - every parent
      // reading every child's record.
      await client.query(
        `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
         VALUES ($1, $2, $3, $4, '{"own_children": true}'::jsonb)
         ON CONFLICT DO NOTHING`,
        [tenantId, parentId, roleIds['parent'], branches[section.branch]],
      );
      const link = await client.query(
        `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary)
         VALUES ($1, $2, $3, 'Mother', true)
         ON CONFLICT (student_id, user_id) DO NOTHING`,
        [tenantId, studentId, parentId],
      );
      guardians += link.rowCount ?? 0;

      /*
       * Pupils with a login of their own: the Grade 10 sections on the main
       * campus, old enough for a phone. Everybody else's learning is their
       * parent's to record, as most schools will have it.
       *
       * The link is student.user_id (0044), and the grant is the pupil
       * preset narrowed to {"own_record": true} - without the scope it would
       * fall back to the campus, and a pupil would reach every child on it.
       * Real schools give these from the student record (S3-API-23,
       * PUT /students/:id/login), the way parents get theirs (S3-API-13).
       */
      if (section.branch === 'MAIN' && section.label.startsWith('Grade 10 ')) {
        const pupilId = await upsertUser(client, tenantId, {
          name: `${first} ${surname}`,
          phone: `+9190002${String(admission).padStart(5, '0')}`,
        });
        await client.query(
          'UPDATE student SET user_id = $1 WHERE id = $2 AND user_id IS DISTINCT FROM $1',
          [pupilId, studentId],
        );
        await client.query(
          `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
           VALUES ($1, $2, $3, $4, '{"own_record": true}'::jsonb)
           ON CONFLICT DO NOTHING`,
          [tenantId, pupilId, roleIds['pupil'], branches[section.branch]],
        );
        pupils += 1;
      }
    }
  }

  process.stdout.write(
    `\n  Greenwood Public School (${TENANT_SLUG})\n` +
      `    branches   ${Object.keys(branches).length}\n` +
      `    roles      ${matrix.roleKeys.length}  (${applied.written} permission rows written, ${applied.removed} removed)\n` +
      `    lists      ${lists} installed\n` +
      `    sections   ${sections.length}\n` +
      `    students   ${students}\n` +
      `    guardians  ${guardians}\n` +
      `    pupils     ${pupils} with a login of their own\n\n` +
      `  Sign in as staff:   principal@greenwood.example / ${PASSWORD}\n` +
      `  Sign in as a parent: any +9190000xxxxx number, code from the API log\n` +
      `  Sign in as a pupil:  a Grade 10 child at Anna Nagar, +91900020xxxx, likewise\n\n`,
  );
}

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('The seed must never run against production.');
  }

  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');

  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    // One transaction. A half-seeded school is worse than an empty one: it
    // looks like data and is missing whatever the failure interrupted.
    await client.query('BEGIN');
    await seed(client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`\n  ${(error as Error).message}\n\n`);
  process.exit(1);
});


