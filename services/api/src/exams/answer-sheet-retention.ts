import { Injectable, Logger, Module } from '@nestjs/common';
import type { BeforeApplicationShutdown, OnApplicationBootstrap } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { UnauditedMutationError } from '../database/audit';
import { FileStore, tenantOf } from '../storage/storage.service';
import { registerJob, runJob } from '../common/job-runs';

/**
 * How long a scanned answer sheet is kept after its reads are settled, in days.
 *
 * 0150 names the rule - kept while the mark can be questioned: the exam's
 * academic year and the appeal window after results - and no number. 180 days
 * is the platform's default and its maximum (0182). A school choosing a
 * shorter period is an open owner question, not built.
 */
export const SCAN_RETENTION_DAYS = 180;

/**
 * At most this many scans per school per sweep: one transaction, one audit
 * event. A school with more is finished by the next sweep.
 */
export const PURGE_PER_SWEEP = 500;

export type PurgeReason = 'retention' | 'consent_withdrawn';

export interface SchoolPurge {
  /** Scans purged, bytes and row, in this sweep. */
  purged: number;
  /** Scans due whose purge failed (the file store, mostly); left for the next sweep. */
  failed: number;
}

export interface SweepOutcome {
  purged: number;
  failed: number;
  /** Schools whose sweep failed outright; the rest were still swept. */
  failedSchools: number;
}

export interface SweepOptions {
  /** The moment the period is measured to. Now, unless a test says otherwise. */
  asOf?: Date;
  /** Only this pupil's scans: the purge a consent withdrawal runs at once. */
  studentId?: string;
}

interface DueScan {
  id: string;
  branch_id: string;
  paper_id: string;
  student_id: string;
  object_key: string;
  created_at: Date;
  settled_at: Date | null;
  withdrawn: boolean;
}

/** The latest decision on any read of the scan; NULL while it has none. */
const SETTLED = `(SELECT max(coalesce(p.confirmed_at, p.rejected_at, p.updated_at))
                    FROM ai_proposal p
                   WHERE p.tenant_id = s.tenant_id AND p.kind = 'ocr' AND p.entity_type = 'exam_paper'
                     AND p.entity_id = s.paper_id AND p.payload ->> 'scanId' = s.id::text
                     AND p.status <> 'proposed')`;
const WITHDRAWN = 'answer_sheet_consent_withdrawn(s.tenant_id, s.student_id)';
const PENDING = 'answer_sheet_scan_read_pending(s.tenant_id, s.paper_id, s.id)';

/**
 * Purges scanned answer sheets when their retention ends. S4-API-20.
 *
 * A scan (0150) is a child's handwriting and marks, kept while the mark read
 * from it can be questioned. This deletes, per school and under its tenant
 * policy:
 *
 *   retention          a scan SCAN_RETENTION_DAYS after its reads were
 *                      settled (the latest decision on any read of it; its
 *                      upload if never read) - never one whose read is
 *                      still waiting for a teacher;
 *   consent_withdrawn  every scan of a pupil whose guardian withdrew consent
 *                      to AI reading (ADR-0018), at once. The consent route
 *                      calls purgePupil after the withdrawal commits; the
 *                      sweep catches any it missed.
 *
 * Purging a scan writes its tombstone (answer_sheet_scan_purge), redacts the
 * model's raw read of it on its proposals (0183), deletes the row, and then
 * removes the bytes - in a savepoint, so a file store that fails leaves that
 * scan whole for the next sweep and the rest of the batch goes on. The
 * confirmed mark, the decision on the read and the audit trail stay.
 *
 * One transaction per school per sweep, with one audit event naming every
 * scan it purged. A crash rolls the rows back; any bytes already removed are
 * a missing file the next sweep removes again without complaint. A school is
 * swept by one task at a time (a transaction-scoped advisory lock); a second
 * task finds it taken and moves on.
 * The database refuses a DELETE without a tombstone, and a retention purge
 * of a scan whose read is pending (0182), whatever this code does.
 */
@Injectable()
export class AnswerSheetRetention implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(AnswerSheetRetention.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
  ) {}

  onApplicationBootstrap(): void {
    // Hourly by default; ANSWER_SHEET_SWEEP_MS=0 turns the in-process timer off
    // (a scheduled task calling sweep() instead).
    const every = Number(process.env['ANSWER_SHEET_SWEEP_MS'] ?? 3_600_000);
    if (!process.env['DATABASE_URL'] || !(every > 0)) return;
    registerJob('answer_sheets', 'Answer sheet retention', every);
    this.timer = setInterval(() => void runJob('answer_sheets', () => this.sweep()), every);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Every school, one after another; a school that fails does not stop the rest.
   * Whatever it holds: a retention rule outlives the module being switched off
   * (ADR-0029), and these are children's scans.
   */
  async sweep(options: SweepOptions = {}): Promise<SweepOutcome> {
    const outcome: SweepOutcome = { purged: 0, failed: 0, failedSchools: 0 };
    if (this.running) return outcome;
    this.running = true;
    try {
      for (const school of await this.db.listSchools()) {
        try {
          const done = await this.sweepSchool(school.id, options);
          outcome.purged += done.purged;
          outcome.failed += done.failed;
        } catch (error) {
          outcome.failedSchools++;
          this.logger.error(`Answer sheet purge failed for one school: ${(error as Error).message}`);
        }
      }
    } finally {
      this.running = false;
    }
    return outcome;
  }

  /** A pupil's scans, now: their guardian has withdrawn consent to AI reading. */
  purgePupil(tenantId: string, studentId: string): Promise<SchoolPurge> {
    return this.sweepSchool(tenantId, { studentId });
  }

  /** One school: one transaction, one audit event, at most PURGE_PER_SWEEP scans. */
  async sweepSchool(tenantId: string, options: SweepOptions = {}): Promise<SchoolPurge> {
    const asOf = options.asOf ?? new Date();
    let failed = 0;
    try {
      const purged = await this.db.mutateAsTenant(
        { tenantId, actorLabel: 'System: answer sheet retention' },
        async (client, audit) => {
          // One sweep per school at a time; another already at it finishes the work. (Row
          // locks would need UPDATE on answer_sheet_scan, which the API is never given.)
          const { rows: lock } = await client.query<{ ok: boolean }>(
            "SELECT pg_try_advisory_xact_lock(hashtext('answer_sheet_scan_purge:' || $1::text)) AS ok",
            [tenantId],
          );
          if (!lock[0]?.ok) return 0;

          const params: unknown[] = [tenantId, asOf, SCAN_RETENTION_DAYS];
          if (options.studentId) params.push(options.studentId);
          const { rows } = await client.query<DueScan>(
            `SELECT s.id, s.branch_id, s.paper_id, s.student_id, s.object_key, s.created_at,
                    ${SETTLED} AS settled_at, ${WITHDRAWN} AS withdrawn
               FROM answer_sheet_scan s
              WHERE s.tenant_id = $1
                ${options.studentId ? 'AND s.student_id = $4' : ''}
                AND (${WITHDRAWN}
                     OR (NOT ${PENDING}
                         AND coalesce(${SETTLED}, s.created_at)
                             <= $2::timestamptz - make_interval(days => $3::int)))
              ORDER BY s.created_at, s.id
              LIMIT ${PURGE_PER_SWEEP}`,
            params,
          );

          const done: { scan: DueScan; reason: PurgeReason }[] = [];
          for (const scan of rows) {
            const reason: PurgeReason = scan.withdrawn ? 'consent_withdrawn' : 'retention';
            await client.query('SAVEPOINT purge_scan');
            try {
              await client.query(
                `INSERT INTO answer_sheet_scan_purge
                   (tenant_id, scan_id, branch_id, paper_id, student_id, reason, scanned_at, settled_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 ON CONFLICT (tenant_id, scan_id) DO NOTHING`,
                [tenantId, scan.id, scan.branch_id, scan.paper_id, scan.student_id, reason, scan.created_at, scan.settled_at],
              );
              await client.query(
                `UPDATE ai_proposal
                    SET payload = ai_proposal_read_redacted(payload), evidence = ai_proposal_purged_evidence()
                  WHERE kind = 'ocr' AND entity_type = 'exam_paper' AND entity_id = $1
                    AND payload ->> 'scanId' = $2 AND NOT (payload ? 'purged')`,
                [scan.paper_id, scan.id],
              );
              const gone = await client.query('DELETE FROM answer_sheet_scan WHERE id = $1', [scan.id]);
              if (gone.rowCount !== 1) {
                // Already purged by a purge that committed since the query: nothing of ours to do.
                await client.query('ROLLBACK TO SAVEPOINT purge_scan');
                continue;
              }
              // Last, so a store that fails rolls this scan back and keeps it for the next sweep.
              // The key names the school (0150's CHECK); one that did not would be no file of ours.
              if (tenantOf(scan.object_key) === tenantId) await this.files.remove(scan.object_key);
              await client.query('RELEASE SAVEPOINT purge_scan');
              done.push({ scan, reason });
            } catch (error) {
              await client.query('ROLLBACK TO SAVEPOINT purge_scan');
              failed++;
              this.logger.warn(`An answer sheet scan was not purged; the next sweep retries: ${(error as Error).message}`);
            }
          }

          if (done.length) {
            const withdrawn = done.filter((d) => d.reason === 'consent_withdrawn').length;
            audit({
              action: 'answer_sheet_scan.purged',
              entityType: 'answer_sheet_scan',
              // Counts and ids, never a pupil's name: the trail is read by other people.
              summary:
                `${done.length} scanned answer sheet(s) purged: ${done.length - withdrawn} after the ` +
                `${SCAN_RETENTION_DAYS}-day retention, ${withdrawn} on withdrawn consent`,
              reason: withdrawn === done.length ? 'consent_withdrawn' : 'retention',
              after: {
                retentionDays: SCAN_RETENTION_DAYS,
                asOf: asOf.toISOString(),
                failed,
                scans: done.map((d) => ({
                  scanId: d.scan.id,
                  paperId: d.scan.paper_id,
                  studentId: d.scan.student_id,
                  reason: d.reason,
                })),
              },
            });
          }
          return done.length;
        },
      );
      return { purged, failed };
    } catch (error) {
      // Nothing purged: mutateAsTenant refuses a transaction with nothing to say.
      if (error instanceof UnauditedMutationError) return { purged: 0, failed };
      throw error;
    }
  }
}

/** The purge on its own, so the consent route can call it without importing exams. */
@Module({
  providers: [AnswerSheetRetention],
  exports: [AnswerSheetRetention],
})
export class AnswerSheetRetentionModule {}
