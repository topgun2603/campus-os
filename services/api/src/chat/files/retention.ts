import { Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, BeforeApplicationShutdown } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { UnauditedMutationError } from '../../database/audit';
import { FileStore } from '../../storage/storage.service';
import { registerJob, runJob } from '../../common/job-runs';

/** D17: an upload never sent is deleted after seven days. */
export const UNSENT_RETENTION_DAYS = 7;

const BATCH = 200;

export interface SweepOutcome {
  /** Uploads deleted, across every school. */
  deleted: number;
  /** Schools that failed; the rest were still swept. */
  failedSchools: number;
}

/**
 * Tidies chat uploads nobody sent. S3-OPS-04 (D17).
 *
 * A photo is uploaded the moment it is picked, and the message that carries it
 * is sent a step later - or never. 0060 kept the orphan for ever. This deletes
 * an upload that belongs to no message once it is a week old, bytes and row,
 * and writes one audit_event per file in the same transaction.
 *
 * What it cannot reach is the point: 0089's trigger refuses DELETE on any
 * upload attached to a message, so a file in a sent, held or withdrawn message
 * is untouchable whatever this code does (D16). The sweep is a query the
 * database would refuse if it were wrong.
 *
 * The bytes go inside the transaction, before COMMIT: a failed removal rolls
 * the row back and the next sweep tries again; a file already gone is not an
 * error. Rows are taken FOR UPDATE SKIP LOCKED, so two tasks sweeping at once
 * share the work rather than repeat it.
 */
@Injectable()
export class ChatFileRetention implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(ChatFileRetention.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
  ) {}

  onApplicationBootstrap(): void {
    // Hourly by default; CHAT_FILE_SWEEP_MS=0 turns the in-process timer off
    // (a scheduled task calling sweepUnsent() instead).
    const every = Number(process.env['CHAT_FILE_SWEEP_MS'] ?? 3_600_000);
    if (!process.env['DATABASE_URL'] || !(every > 0)) return;
    registerJob('chat_files', 'Chat file retention', every);
    this.timer = setInterval(() => void runJob('chat_files', () => this.sweepUnsent()), every);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Every school, whatever it holds: a retention rule outlives the module being switched off (ADR-0029). */
  async sweepUnsent(retentionDays = UNSENT_RETENTION_DAYS): Promise<SweepOutcome> {
    const outcome: SweepOutcome = { deleted: 0, failedSchools: 0 };
    if (this.running) return outcome;
    this.running = true;
    try {
      for (const school of await this.db.listSchools()) {
        try {
          outcome.deleted += await this.sweepSchool(school.id, retentionDays);
        } catch (error) {
          outcome.failedSchools++;
          this.logger.error(`Chat file sweep failed for one school: ${(error as Error).message}`);
        }
      }
    } finally {
      this.running = false;
    }
    return outcome;
  }

  /** One school, in batches, until nothing old and unsent is left. */
  async sweepSchool(tenantId: string, retentionDays = UNSENT_RETENTION_DAYS): Promise<number> {
    let total = 0;
    for (;;) {
      const deleted = await this.sweepBatch(tenantId, retentionDays);
      total += deleted;
      if (deleted < BATCH) return total;
    }
  }

  private async sweepBatch(tenantId: string, retentionDays: number): Promise<number> {
    try {
      return await this.db.mutateAsTenant(
        { tenantId, actorLabel: 'System: chat file retention' },
        async (client, audit) => {
          const { rows } = await client.query<{
            id: string;
            channel_id: string;
            object_key: string;
            kind: string;
            scan_status: string;
            byte_size: string;
            created_at: Date;
            branch_id: string;
          }>(
            `WITH gone AS (
               DELETE FROM chat_attachment
                WHERE tenant_id = $1
                  AND id IN (SELECT id FROM chat_attachment
                              WHERE tenant_id = $1
                                AND message_id IS NULL
                                AND created_at < now() - make_interval(days => $2::int)
                              ORDER BY created_at
                              LIMIT ${BATCH}
                                FOR UPDATE SKIP LOCKED)
                RETURNING id, channel_id, object_key, kind, scan_status, byte_size, created_at)
             SELECT g.*, c.branch_id
               FROM gone g
               JOIN chat_channel c ON c.tenant_id = $1 AND c.id = g.channel_id`,
            [tenantId, retentionDays],
          );

          for (const row of rows) {
            await this.files.remove(row.object_key);
            audit({
              action: 'chat_attachment.swept',
              entityType: 'chat_attachment',
              entityId: row.id,
              branchId: row.branch_id,
              summary: `An unsent ${row.kind} upload was deleted after ${retentionDays} days`,
              reason: 'retention',
              before: {
                channelId: row.channel_id,
                kind: row.kind,
                bytes: Number(row.byte_size),
                scanStatus: row.scan_status,
                uploadedAt: row.created_at.toISOString(),
              },
            });
          }
          // mutateAsTenant refuses a transaction with nothing to say.
          if (rows.length === 0) throw new UnauditedMutationError();
          return rows.length;
        },
      );
    } catch (error) {
      if (error instanceof UnauditedMutationError) return 0;
      throw error;
    }
  }
}
