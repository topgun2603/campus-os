import type { PoolClient } from 'pg';

/**
 * The next admission number, in the school's own pattern (S4-API-141).
 *
 * Owner, 2026-12-23: "the admission number should be auto". Schools number
 * their own way, so this does not impose a format: it continues the one the
 * school already uses. The pattern is the number of the child put on the roll
 * most recently - ADM-2026-0041, or GPS/1187, or 5523 - read as a prefix and a
 * run of digits at the end. The next number is one past the highest number
 * with that same prefix, at the same width, so a school whose numbers came in
 * out of order (an import, a correction) still never gets one it has used.
 *
 * A school with nobody on the roll, or whose latest number does not end in
 * digits, starts at ADM-<year>-0001, the year being today's at the school.
 *
 * Admission numbers are unique across the school (student_admission_no_unique
 * constraint), so the search is the whole school and not a campus: a number free at
 * this campus and used at another is not free.
 */
export async function nextAdmissionNo(client: PoolClient): Promise<string> {
  const latest = await client.query<{ admission_no: string }>(
    `SELECT admission_no FROM student ORDER BY created_at DESC, id DESC LIMIT 1`,
  );
  const match = /^(.*?)(\d+)$/.exec(latest.rows[0]?.admission_no ?? '');
  const prefix = match ? match[1]! : `ADM-${await schoolYear(client)}-`;
  const width = match ? match[2]!.length : 4;

  const highest = await client.query<{ n: string | null }>(
    `SELECT max(substr(admission_no, length($1) + 1)::numeric) AS n
       FROM student
      WHERE left(admission_no, length($1)) = $1
        AND substr(admission_no, length($1) + 1) ~ '^[0-9]+$'`,
    [prefix],
  );
  const next = BigInt(highest.rows[0]?.n ?? '0') + 1n;
  return `${prefix}${next.toString().padStart(width, '0')}`;
}

/**
 * Taken for the rest of the transaction, so two registrars enrolling at the
 * same moment cannot both be handed the same next number: the second waits,
 * and then sees the first one's student. Per school - two schools never share
 * a number, so never need to wait for each other.
 */
export async function lockAdmissionNumbers(client: PoolClient): Promise<void> {
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtextextended('admission_no:' || app_current_tenant_id()::text, 0))`,
  );
}

async function schoolYear(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ y: string }>(
    `SELECT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY') AS y`,
  );
  return rows[0]!.y;
}
