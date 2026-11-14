import { Injectable } from '@nestjs/common';
import type { Writable } from 'node:stream';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { piiKeyRing } from '../common/pii-cipher';
import { openAadhaar } from '../students/student-details';

/**
 * Everything a school has, on demand.
 *
 * A non-negotiable from the handoff, and the cheapest possible answer to a
 * DPDP portability request: "a school must be able to take everything it has,
 * at any time, without asking". Without asking is the part that matters. An
 * export somebody has to request from us is an export we could decline, and a
 * school evaluating a vendor is right to read it that way.
 *
 * Three decisions worth stating.
 *
 * **What is in it.** Every table that holds the school's records, and none
 * that holds our means of authenticating them. Password hashes, refresh
 * tokens and one-time codes are ours to verify and never theirs to keep: a
 * copy of `user_credential` in a downloads folder is a worse breach than
 * anything else in this file, and it is of no use to a school moving to
 * another system, which is what the export is for.
 *
 * **How it comes out.** Newline-delimited JSON, streamed a page at a time. A
 * school with two thousand students has hundreds of thousands of audit events;
 * building that into one array in memory would fail on exactly the schools
 * that most need to leave, and would fail after several minutes of apparently
 * working.
 *
 * **What it is not.** Not a backup and not a migration format. It is what the
 * school owns, in the shape we hold it, with a manifest saying what came from
 * where.
 */
const TABLES: readonly string[] = [
  'tenant',
  'branch',
  'role',
  'role_permission',
  'role_grant',
  'class',
  'section',
  'student',
  'student_guardian',
  'attendance_mark',
  'audit_event',
];

/**
 * Columns removed on the way out, by table.
 *
 * `app_user` is exported because a school needs to know who its people are.
 * What it does not need is anything that would let somebody sign in as them.
 */
const OMIT: Readonly<Record<string, readonly string[]>> = {
  app_user: ['password_hash', 'password_updated_at'],
  /*
   * A pupil's Aadhaar (S4-API-100). The ciphertext never leaves: it is of no
   * use without our key, and a copy of it in a downloads folder is one key
   * leak away from being the numbers. The retired plain column is empty. What
   * goes out instead is `aadhaar`, decrypted, when the person taking the
   * export may read it on the record (their student_records field mask shows
   * aadhaar) - and otherwise only aadhaar_last4, as the record would show them.
   */
  student: ['aadhaar', 'aadhaar_cipher'],
};

/** Never exported at all. Ours for verifying a person, never the school's to keep. */
const NEVER = ['user_credential', 'auth_session', 'otp_challenge'];

const PAGE = 500;

@Injectable()
export class ExportService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
  ) {}

  /**
   * Writes the whole export to `out` as newline-delimited JSON.
   *
   * The first line is a manifest: what this is, when it was taken, and which
   * tables follow. A file whose first line says what it is can be read months
   * later by somebody who was not here when it was made.
   */
  async stream(tenantId: string, out: Writable, actorLabel: string, readerUserId?: string): Promise<number> {
    let rows = 0;

    // The whole Aadhaar goes out only to somebody who may read it on the
    // record. A platform operator exporting a school has no grant there, and
    // gets the last four like any masked reader.
    const access = readerUserId
      ? await this.permissions.accessTo({ tenantId, userId: readerUserId, module: 'student_records' })
      : null;
    const opensAadhaar = access !== null && !access.deniedFields.includes('aadhaar');
    if (opensAadhaar) {
      // A missing key is said before the first byte, as a 503, rather than
      // as a file cut off at the first pupil with a number.
      const sealed = await this.db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<{ any: boolean }>(
          'SELECT EXISTS (SELECT 1 FROM student WHERE aadhaar_cipher IS NOT NULL) AS any',
        );
        return rows[0]?.any === true;
      });
      if (sealed) piiKeyRing();
    }

    const tables = ['app_user', ...TABLES].sort();
    write(out, {
      kind: 'campus-os.export',
      version: 1,
      tenantId,
      takenAt: new Date().toISOString(),
      takenBy: actorLabel,
      tables,
      omitted: {
        tables: NEVER,
        columns: OMIT,
        aadhaar: opensAadhaar
          ? 'student.aadhaar is each pupil’s whole Aadhaar, decrypted for the person who took this export.'
          : 'Only the last four digits of each pupil’s Aadhaar (student.aadhaar_last4): the person who took this export may not read the whole number.',
        why:
          'Credentials, sessions and one-time codes are how we verify a person, not records ' +
          'the school holds. A copy of them in a downloads folder is a breach and is of no ' +
          'use in moving to another system.',
      },
    });

    // app_user first and by name, because it is the one table with columns
    // removed and the removal should be visible where the table is named.
    rows += await this.copy(tenantId, out, 'app_user', OMIT['app_user'] ?? []);

    for (const table of TABLES) {
      if (table === 'student' && opensAadhaar) {
        // Read with the ciphertext, which is opened and dropped row by row.
        rows += await this.copy(tenantId, out, table, ['aadhaar'], (row) => {
          const { aadhaar_cipher: cipher, ...rest } = row;
          return {
            ...rest,
            aadhaar: typeof cipher === 'string' ? openAadhaar(cipher, tenantId, String(row['id'])) : null,
          };
        });
      } else {
        rows += await this.copy(tenantId, out, table, OMIT[table] ?? []);
      }
    }

    return rows;
  }

  /**
   * One table, paged by keyset rather than OFFSET.
   *
   * OFFSET re-reads and discards every earlier row, so the last page of a
   * large audit trail costs as much as the whole table. Keyset paging on the
   * same columns the rows are ordered by costs the same for every page - and
   * on a partitioned table it is the difference between an export that
   * finishes and one that is still going at midnight.
   */
  private async copy(
    tenantId: string,
    out: Writable,
    table: string,
    omit: readonly string[],
    shape: (row: Record<string, unknown>) => Record<string, unknown> = (row) => row,
  ): Promise<number> {
    const [columns, keys] = await Promise.all([
      this.columnsOf(tenantId, table, omit),
      this.keyOf(tenantId, table),
    ]);
    if (columns.length === 0 || keys.length === 0) {
      // Loudly, never silently. A table that cannot be paged is a table
      // missing from somebody's school, and the whole promise is that nothing
      // is missing - so this must fail the export rather than shorten it.
      throw new Error(`Cannot export ${table}: no columns, or no primary key to page by.`);
    }

    const selected = columns.map((c) => `"${c}"`).join(', ');

    let after: unknown[] | null = null;
    let count = 0;

    for (;;) {
      const page: Record<string, unknown>[] = await this.db.withTenant(tenantId, async (client) => {
        const params: unknown[] = [];
        let where = '';
        if (after) {
          // (a, b) > ($1, $2) - the row comparison, which uses the same index
          // the ORDER BY does rather than degenerating into a scan.
          const placeholders = after.map((value) => {
            params.push(value);
            return `$${params.length}`;
          });
          where = `WHERE (${keys.map((k) => `"${k}"`).join(', ')}) > (${placeholders.join(', ')})`;
        }
        params.push(PAGE);

        const result = await client.query<Record<string, unknown>>(
          `SELECT ${selected} FROM "${table}" ${where}
            ORDER BY ${keys.map((k) => `"${k}"`).join(', ')}
            LIMIT $${params.length}::int`,
          params,
        );
        return result.rows;
      });

      if (page.length === 0) break;

      for (const row of page) write(out, { table, row: shape(row) });
      count += page.length;

      const last = page.at(-1);
      if (!last || page.length < PAGE) break;
      after = keys.map((k) => last[k]);
    }

    return count;
  }

  /**
   * The table's primary key, in order, read from the catalogue.
   *
   * Written down by hand first, and wrong on the second table it reached:
   * role_permission is keyed on (role_id, module) and has no id at all, so the
   * export stopped there and silently omitted every table after it. The key is
   * what makes keyset paging stable, and a guess about it is a guess about
   * whether a school's export is complete.
   */
  private async keyOf(tenantId: string, table: string): Promise<string[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ column_name: string }>(
        `SELECT a.attname AS column_name
           FROM pg_index i
           JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
          WHERE i.indrelid = $1::regclass AND i.indisprimary
          ORDER BY array_position(i.indkey, a.attnum)`,
        [table],
      );
      return rows.map((r) => r.column_name);
    });
  }

  /**
   * The columns this table actually has, minus the omitted ones.
   *
   * Read from the catalogue rather than written down here, so a column added
   * next month is exported without anybody remembering to - which is what a
   * portability promise needs. The omissions are the list maintained by hand,
   * and it is short and sensitive enough to be worth maintaining.
   */
  private async columnsOf(
    tenantId: string,
    table: string,
    omit: readonly string[],
  ): Promise<string[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = $1
          ORDER BY ordinal_position`,
        [table],
      );
      return rows.map((r) => r.column_name).filter((c) => !omit.includes(c));
    });
  }
}

function write(out: Writable, value: unknown): void {
  out.write(`${JSON.stringify(value)}\n`);
}

export const EXPORT_OMITTED_TABLES = NEVER;
export const EXPORT_OMITTED_COLUMNS = OMIT;
