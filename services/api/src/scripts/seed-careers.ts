import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { PRODUCT_KEYS } from '../platform/products';
import { showsSandboxSchools } from '../careers/careers-network.service';

/**
 * Puts the demo school on the careers network, for looking at the portal on a
 * laptop (S4-API-49). Run `seed` and `platform:bootstrap` first. Idempotent, and
 * refused in production like the seed it follows.
 *
 * Holding one product gates a school by its products alone, which would shut
 * every other module Greenwood has. So this holds all five, as the demo school
 * in effect already does.
 */
const SCHOOL_SLUG = 'greenwood-public';

interface DemoJob {
  key: string;
  title: string;
  role: string;
  family: string;
  subject: string | null;
  level: string | null;
  type: string;
  salary: [number, number];
  experience: [number, number | null];
  openings: number;
  perks: string[];
  urgent?: boolean;
  summary: string;
  mediums?: string[];
  training?: string[];
  campus?: string;
  pupils?: string;
  perkKeys: string[];
}

const JOBS: DemoJob[] = [
  { key: 'pgt-physics', title: 'PGT Physics', role: 'pgt', family: 'teaching', subject: 'Physics', level: 'Classes 11-12', type: 'full_time', salary: [52000, 68000], experience: [3, 8], openings: 1, perks: ['PF', 'Fee waiver'], urgent: true, perkKeys: ['pf', 'gratuity', 'child_fee_waiver'], training: ['bed'], campus: 'residential', summary: 'Teach physics to Classes 11 and 12, and run the senior lab.' },
  { key: 'tgt-mathematics', title: 'TGT Mathematics', role: 'tgt', family: 'teaching', subject: 'Mathematics', level: 'Classes 6-10', type: 'full_time', salary: [38000, 50000], experience: [2, 6], openings: 2, perks: ['PF', 'Medical cover'], perkKeys: ['pf', 'medical'], training: ['bed', 'ctet_2'], summary: 'Teach mathematics to the middle and secondary years.' },
  { key: 'prt-english', title: 'PRT English', role: 'prt', family: 'teaching', subject: 'English', level: 'Classes 1-5', type: 'full_time', salary: [28000, 38000], experience: [0, 3], openings: 2, perks: ['Fee waiver'], perkKeys: ['child_fee_waiver'], training: ['deled', 'ctet_1'], pupils: 'girls', summary: 'Freshers welcome. Teach English to the primary years.' },
  { key: 'pre-primary', title: 'Pre-primary teacher', role: 'pre-primary', family: 'teaching', subject: null, level: 'Pre-primary', type: 'full_time', salary: [24000, 32000], experience: [1, 4], openings: 1, perks: ['Fee waiver'], perkKeys: ['child_fee_waiver', 'meals'], training: ['ntt', 'montessori'], mediums: ['english', 'hindi'], pupils: 'girls', summary: 'Look after our youngest learners, Nursery to UKG.' },
  { key: 'counsellor', title: 'School counsellor', role: 'counsellor', family: 'support', subject: null, level: null, type: 'full_time', salary: [40000, 55000], experience: [3, null], openings: 1, perks: ['PF', 'Medical cover'], perkKeys: ['pf', 'medical', 'paid_leave'], mediums: ['hindi'], summary: 'Support pupils and families across both campuses.' },
  { key: 'librarian', title: 'Librarian', role: 'librarian', family: 'support', subject: null, level: null, type: 'part_time', salary: [18000, 24000], experience: [1, 5], openings: 1, perks: [], perkKeys: [], summary: 'Run the senior school library, four days a week.' },
  { key: 'accountant', title: 'School accountant', role: 'accountant', family: 'operations', subject: null, level: null, type: 'full_time', salary: [32000, 42000], experience: [4, 10], openings: 1, perks: ['PF'], perkKeys: ['pf', 'esi'], mediums: ['english', 'regional'], summary: 'Keep the school’s fee and vendor accounts.' },
  { key: 'vice-principal', title: 'Vice principal', role: 'vice-principal', family: 'leadership', subject: null, level: null, type: 'full_time', salary: [90000, 130000], experience: [10, null], openings: 1, perks: ['PF', 'Housing'], perkKeys: ['pf', 'gratuity', 'housing', 'meals'], training: ['bed', 'med'], campus: 'residential', summary: 'Lead academics at the Anna Nagar campus.' },
];

async function seedCareers(client: PoolClient): Promise<number> {
  const platform = await client.query<{ id: string; branch_id: string | null }>(
    `SELECT t.id, b.id AS branch_id FROM tenant t LEFT JOIN branch b ON b.tenant_id = t.id WHERE t.kind = 'platform' LIMIT 1`,
  );
  if (!platform.rows[0]?.branch_id) throw new Error('No platform tenant yet. Run `pnpm platform:bootstrap` first.');
  const { id: platformId, branch_id: platformBranch } = platform.rows[0];

  const school = await client.query<{ id: string; branch_id: string }>(
    `SELECT t.id, b.id AS branch_id FROM tenant t JOIN branch b ON b.tenant_id = t.id
      WHERE t.slug = $1 ORDER BY b.code LIMIT 1`,
    [SCHOOL_SLUG],
  );
  if (!school.rows[0]) throw new Error('No demo school yet. Run `pnpm seed` first.');
  const { id: tenantId, branch_id: branchId } = school.rows[0];

  await client.query(
    `INSERT INTO tenant_product_change
       (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
     SELECT $1, $2, $3, key, true, now() - interval '1 minute', 'Demo school holds every product', gen_random_uuid(), 'Seed'
       FROM unnest($4::text[]) AS key
      WHERE NOT EXISTS (SELECT 1 FROM tenant_product_change c WHERE c.school_id = $3 AND c.product_key = key)`,
    [platformId, platformBranch, tenantId, PRODUCT_KEYS],
  );

  await client.query(
    `UPDATE tenant
        SET city = coalesce(city, 'Chennai'), board = coalesce(board, 'cbse'),
            modules_enabled = CASE WHEN modules_enabled IS NULL OR modules_enabled ? 'careers' THEN modules_enabled
                                   ELSE modules_enabled || '["careers"]'::jsonb END
      WHERE id = $1`,
    [tenantId],
  );

  await client.query(
    `INSERT INTO careers_school_profile (tenant_id, tagline, about, founded, students, staff, classes, address, state, facts)
     VALUES ($1, 'Curious children, and teachers who stay.',
             ARRAY['A CBSE school of two campuses in Chennai.', 'This is the sandbox school: every job here is invented.'],
             1998, 156, 24, 'Nursery to XII', 'Anna Nagar, Chennai', 'Tamil Nadu',
             '[{"label":"Campuses","value":"2"},{"label":"Board","value":"CBSE"}]'::jsonb)
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId],
  );

  let added = 0;
  for (const [index, job] of JOBS.entries()) {
    const made = await client.query(
      `INSERT INTO careers_posting
         (tenant_id, branch_id, slug, status, title, role, family, subject, level, job_type, salary_min, salary_max,
          experience_min, experience_max, openings, perks, urgent, summary, about, responsibilities, requirements,
          benefits, hours, start_date, published_at, mediums, required_training, campus_kind, pupils, perk_keys)
       VALUES ($1, $2, $3, 'published', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
               ARRAY['Greenwood is a sandbox school: this job is invented, for trying the portal.'],
               ARRAY['Plan and teach well', 'Work with parents and colleagues'],
               ARRAY['A relevant degree', 'A love of the work'],
               ARRAY['Paid holidays', 'Staff development days'],
               '8:00 am to 3:30 pm, Monday to Saturday', 'June 2027',
               now() - ($18::int * interval '20 hours'), $19, $20, $21, $22, $23)
       ON CONFLICT (slug) DO NOTHING`,
      [
        tenantId,
        branchId,
        `greenwood-${job.key}`,
        job.title,
        job.role,
        job.family,
        job.subject,
        job.level,
        job.type,
        job.salary[0],
        job.salary[1],
        job.experience[0],
        job.experience[1],
        job.openings,
        job.perks,
        job.urgent ?? false,
        job.summary,
        index,
        job.mediums ?? ['english'],
        job.training ?? [],
        job.campus ?? 'day',
        job.pupils ?? 'co_ed',
        job.perkKeys,
      ],
    );
    added += made.rowCount ?? 0;
  }
  return added;
}

async function main(): Promise<void> {
  if (!showsSandboxSchools()) throw new Error('The careers demo is refused in production.');
  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const added = await seedCareers(client);
    await client.query('COMMIT');
    process.stdout.write(`\n  Careers demo: ${added} new postings at Greenwood, on the board at /jobs.\n  Run \`pnpm authz:sync\` so the principal holds careers W.\n\n`);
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
