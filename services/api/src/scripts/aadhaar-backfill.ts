import { DatabaseService } from '../database/database.service';
import { piiKeyRing } from '../common/pii-cipher';
import { sealAadhaar } from '../students/student-details';

/**
 * Seals every plain-text Aadhaar left from before 0295 (S4-API-100).
 *
 *   pnpm --filter @campus-os/api aadhaar:backfill
 *
 * Needs DATABASE_URL (campus_os_app - the API's own role, under row level
 * security, school by school) and CAMPUS_OS_PII_KEYS. Never the owner: it
 * reads and writes nothing the API could not.
 *
 * For each school, in batches of BATCH, in one transaction per batch: read the
 * rows whose student.aadhaar is still set, seal each number to its pupil, set
 * aadhaar_cipher and aadhaar_last4, and null student.aadhaar. One audit event
 * per pupil, actor "system", naming the key and never the number - written in
 * the same transaction, so a batch that cannot be audited is not written.
 *
 * Idempotent. A sealed row has no plain number and is not read again; a run
 * that stops half way is finished by running it again. A row that somehow
 * holds both (it cannot through the API) keeps its sealed value and loses the
 * plain one.
 *
 * This and 0295 are the only code that names student.aadhaar. A later
 * migration drops the column once every environment has run this.
 */
const BATCH = 200;
const ACTOR = 'Aadhaar encryption (S4-API-100)';

interface PlainRow {
  id: string;
  branch_id: string;
  aadhaar: string;
  sealed: boolean;
}

export interface BackfillReport {
  schools: number;
  sealed: number;
  /** Rows that already had a sealed value: their plain copy was only removed. */
  cleared: number;
}

export async function backfillAadhaar(
  db: DatabaseService,
  log: (line: string) => void = () => undefined,
): Promise<BackfillReport> {
  // Before touching anything: a run without a usable key changes nothing.
  const ring = piiKeyRing();
  const report: BackfillReport = { schools: 0, sealed: 0, cleared: 0 };

  for (const school of await db.listSchools()) {
    report.schools += 1;
    let forSchool = 0;
    for (;;) {
      const done = await db.mutateAsTenant({ tenantId: school.id, actorLabel: ACTOR }, async (client, audit) => {
        const { rows } = await client.query<PlainRow>(
          `SELECT id, branch_id, aadhaar, aadhaar_cipher IS NOT NULL AS sealed
             FROM student
            WHERE aadhaar IS NOT NULL
            ORDER BY id
            LIMIT $1
              FOR UPDATE`,
          [BATCH],
        );
        for (const row of rows) {
          if (row.sealed) {
            await client.query('UPDATE student SET aadhaar = NULL WHERE id = $1', [row.id]);
            report.cleared += 1;
          } else {
            const { cipher, last4 } = sealAadhaar(row.aadhaar, school.id, row.id);
            await client.query(
              `UPDATE student
                  SET aadhaar_cipher = $2, aadhaar_last4 = $3, aadhaar = NULL
                WHERE id = $1`,
              [row.id, cipher, last4],
            );
            report.sealed += 1;
          }
          audit({
            action: 'student.aadhaar_encrypted',
            entityType: 'student',
            entityId: row.id,
            branchId: row.branch_id,
            summary: 'Aadhaar number encrypted at rest',
            // Which key, never which number.
            after: { aadhaar: row.sealed ? 'plain copy removed' : 'encrypted', key: ring.current },
          });
        }
        // mutate() refuses a transaction that audited nothing, rightly; an
        // empty batch is not a mutation, so it unwinds and ends the school.
        if (rows.length === 0) throw new NothingLeft();
        return rows.length;
      }).catch((error: unknown) => {
        if (error instanceof NothingLeft) return 0;
        throw error;
      });
      forSchool += done;
      if (done < BATCH) break;
    }
    if (forSchool > 0) log(`  ${school.slug}  ${forSchool} sealed`);
  }
  return report;
}

/** Unwinds an empty batch's transaction, which has nothing to commit or audit. */
class NothingLeft extends Error {}

async function main(): Promise<void> {
  const db = new DatabaseService();
  try {
    const write = (line: string) => process.stdout.write(`${line}\n`);
    write(`\n  Sealing plain Aadhaar numbers under key "${piiKeyRing().current}"`);
    const report = await backfillAadhaar(db, write);
    write(`\n  schools  ${report.schools}\n  sealed   ${report.sealed}\n  cleared  ${report.cleared}\n`);
  } finally {
    await db.onModuleDestroy();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
