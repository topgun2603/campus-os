import type { PoolClient } from 'pg';

/**
 * The next admission number, in the school's own pattern (S4-API-141).
 *
 * Owner, 2026-12-23: "the admission number should be auto". Schools number
 * their own way, so this does not impose a format: it continues the one the
 * school already uses. The pattern is the number of the child put on the roll
 * most recently, read as a prefix and a run of digits at the end.
 *
 * Two shapes are read:
 *
 *  - A plain serial - ADM-0156, GPS/1187, 5523. The next is one past the
 *    highest number with that prefix, at the same width, so a school whose
 *    numbers came in out of order (an import, a correction) still never gets
 *    one it has used.
 *
 *  - A year, then a serial (S4-API-142) - KR20211505, ADM-2026-0042. The year
 *    is the year the child is admitted, so the next number carries this year
 *    at the school, not the latest child's. Whether the serial runs on across
 *    years or starts again each one is read from the school's own numbers:
 *    the same serial under two different years means it restarts, and the
 *    next is one past this year's highest (or 1); otherwise it is one past
 *    the highest of any year. KR School's 1,505 children hold serials 1 to
 *    1505 once each across fourteen years, so the next is KR<year>1506.
 *
 * A school with nobody on the roll, or whose latest number does not end in
 * digits, starts at ADM-<year>-0001.
 *
 * Admission numbers are unique across the school (student_admission_no_unique
 * constraint), so the search is the whole school and not a campus: a number
 * free at this campus and used at another is not free.
 */
export async function nextAdmissionNo(client: PoolClient): Promise<string> {
  const latest = await client.query<{ admission_no: string }>(
    `SELECT admission_no FROM student ORDER BY created_at DESC, id DESC LIMIT 1`,
  );
  const year = await schoolYear(client);
  const shape = readShape(latest.rows[0]?.admission_no ?? '');
  if (!shape) return `ADM-${year}-0001`;

  const { rows } = await client.query<{ admission_no: string }>(
    `SELECT admission_no FROM student WHERE left(admission_no, length($1)) = $1`,
    [shape.prefix],
  );
  return following(shape, year, rows.map((r) => r.admission_no));
}

/** How one admission number is built: what comes before the serial, and how wide it is. */
export type Shape =
  | { kind: 'serial'; prefix: string; width: number }
  | { kind: 'year'; prefix: string; separator: string; width: number };

/**
 * A year directly before the serial: 19xx or 20xx, then any non-digits, then
 * the serial. Run together (KR20211505) the serial has to be at least three
 * digits, so a plain number such as 2015 or 20150 is not read as a year.
 */
const YEAR_SHAPE = /^(.*?)((?:19|20)\d{2})(\D*)(\d+)$/;

export function readShape(admissionNo: string): Shape | null {
  const year = YEAR_SHAPE.exec(admissionNo);
  if (year && (year[3]!.length > 0 || year[4]!.length >= 3)) {
    return { kind: 'year', prefix: year[1]!, separator: year[3]!, width: year[4]!.length };
  }
  const plain = /^(.*?)(\d+)$/.exec(admissionNo);
  if (!plain) return null;
  return { kind: 'serial', prefix: plain[1]!, width: plain[2]!.length };
}

/**
 * The number after every number in `taken` of the same shape, for a child
 * admitted in `year`. Pure, so the pattern rules are tested without a school.
 */
export function following(shape: Shape, year: string, taken: readonly string[]): string {
  const pad = (n: bigint) => n.toString().padStart(shape.width, '0');

  if (shape.kind === 'serial') {
    let highest = 0n;
    for (const number of taken) {
      if (!number.startsWith(shape.prefix)) continue;
      const rest = number.slice(shape.prefix.length);
      if (/^\d+$/.test(rest) && BigInt(rest) > highest) highest = BigInt(rest);
    }
    return `${shape.prefix}${pad(highest + 1n)}`;
  }

  const yearsOf = new Map<bigint, Set<string>>();
  let highest = 0n;
  let highestThisYear = 0n;
  for (const number of taken) {
    if (!number.startsWith(shape.prefix)) continue;
    const rest = number.slice(shape.prefix.length);
    const parts = /^((?:19|20)\d{2})(\D*)(\d+)$/.exec(rest);
    if (!parts || parts[2] !== shape.separator) continue;
    const serial = BigInt(parts[3]!);
    const years = yearsOf.get(serial) ?? new Set<string>();
    years.add(parts[1]!);
    yearsOf.set(serial, years);
    if (serial > highest) highest = serial;
    if (parts[1] === year && serial > highestThisYear) highestThisYear = serial;
  }
  const restartsEachYear = [...yearsOf.values()].some((years) => years.size > 1);
  const next = (restartsEachYear ? highestThisYear : highest) + 1n;
  return `${shape.prefix}${year}${shape.separator}${pad(next)}`;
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

/** The calendar year at the school, which is the year a child admitted today is admitted in. */
async function schoolYear(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ y: string }>(
    `SELECT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY') AS y`,
  );
  return rows[0]!.y;
}
