import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { runInTenantContext } from '../database/tenant-context';
import { AiGatewayClient, EmbeddingUnavailableError } from '../ai/ai-gateway.client';

/**
 * Keeps question_bank_item.embedding current (S4-AI-09, ADR 0016).
 *
 * The AI gateway computes a vector for a piece of text and stores nothing: the
 * AI role writes ai_proposal and no other table, and a vector is not a
 * proposal. This service stores it, as the API's own role, so the write is
 * confined by row level security like any other and is audited in the same
 * transaction.
 *
 * What it may change is three columns - embedding, embedding_model and
 * embedded_at - and never the question. The UPDATE names exactly those, and
 * matches on the prompt the text was read from, so an edit that landed while
 * the model was running makes the write a no-op rather than putting a vector
 * of the old words on the new ones. (The database also clears a vector when
 * its prompt changes: migration 0132.)
 *
 * "Needs embedding" is `embedding IS NULL` on an approved row: never embedded,
 * edited since, or approved late. That makes the backfill idempotent and
 * resumable by construction - there is no cursor to lose, a re-run finds
 * nothing left to do, and a crash costs at most the batch in flight.
 *
 * Tenancy: one tenant per call, every statement inside that tenant's
 * transaction. The gateway is sent that school's text only, and keeps none of
 * it. No vector is looked up, shared or reused across schools.
 *
 * Audit: one `question_bank.embedded` event per batch of at most `batchSize`
 * questions, written with the vectors. It is a job event - counts, the model,
 * the id range - rather than a row per question.
 */
const ACTOR = 'Question embedding job';
const DEFAULT_BATCH = 32;
const MAX_BATCH = 64;

export interface EmbedOptions {
  /** Questions per gateway call and per transaction. */
  batchSize?: number;
  /** Stop after this many batches; the rest is for the next run. */
  maxBatches?: number;
  /** Only these questions (the approve hook); otherwise every approved, un-embedded one. */
  itemIds?: string[];
}

export interface EmbedRun {
  tenantId: string;
  /** Questions sent to the model. */
  attempted: number;
  /** Questions that now carry a vector. */
  embedded: number;
  /** Questions whose text changed while they were being embedded: left for the next run. */
  changedMeanwhile: number;
  model: string | null;
  /** Why the run stopped early, or null if it ran out of work. */
  stoppedBecause: string | null;
}

interface Pending {
  id: string;
  prompt: string;
}

@Injectable()
export class QuestionEmbeddingService {
  private readonly logger = new Logger(QuestionEmbeddingService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly gateway: AiGatewayClient,
  ) {}

  async embedPending(tenantId: string, options: EmbedOptions = {}): Promise<EmbedRun> {
    const batchSize = Math.min(Math.max(options.batchSize ?? DEFAULT_BATCH, 1), MAX_BATCH);
    const maxBatches = options.maxBatches ?? Number.POSITIVE_INFINITY;
    const runId = randomUUID();
    const result: EmbedRun = {
      tenantId,
      attempted: 0,
      embedded: 0,
      changedMeanwhile: 0,
      model: null,
      stoppedBecause: null,
    };

    // Within one run an id is looked at once, so a question the model could
    // not be asked about, or that raced an edit, cannot be re-read forever.
    let after = '00000000-0000-0000-0000-000000000000';
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const rows = await this.db.withTenant(tenantId, async (client) => {
        const { rows: found } = await client.query<Pending>(
          `SELECT id, prompt
             FROM question_bank_item
            WHERE tenant_id = $1
              AND embedding IS NULL
              AND review_state = 'approved'
              AND id > $2
              AND ($3::uuid[] IS NULL OR id = ANY($3::uuid[]))
            ORDER BY id
            LIMIT $4`,
          [tenantId, after, options.itemIds ?? null, batchSize],
        );
        return found;
      });
      if (!rows.length) break;
      after = rows[rows.length - 1]!.id;

      let vectors: number[][];
      let model: string;
      try {
        ({ vectors, model } = await this.gateway.embedPassages(
          tenantId,
          rows.map((r) => r.prompt),
        ));
      } catch (error) {
        if (!(error instanceof EmbeddingUnavailableError)) throw error;
        // The rows stay un-embedded, and retrieval keeps ranking them by chapter.
        result.stoppedBecause = error.message;
        this.logger.warn(`Embedding stopped for a school: ${error.message}`);
        break;
      }
      result.attempted += rows.length;
      result.model = model;

      const written = await runInTenantContext({ tenantId, actorLabel: ACTOR }, () =>
        this.db.mutate(async (client, audit) => {
          let wrote = 0;
          for (const [i, row] of rows.entries()) {
            // Only the three embedding columns; only if the text is still the
            // text that was embedded and nothing embedded it first.
            const { rowCount } = await client.query(
              `UPDATE question_bank_item
                  SET embedding = $3::vector, embedding_model = $4, embedded_at = now()
                WHERE tenant_id = $1 AND id = $2 AND prompt = $5 AND embedding IS NULL`,
              [tenantId, row.id, `[${vectors[i]!.join(',')}]`, model, row.prompt],
            );
            wrote += rowCount ?? 0;
          }
          audit({
            action: 'question_bank.embedded',
            entityType: 'question_bank_embedding_run',
            summary: `embedded ${wrote} of ${rows.length} question${rows.length === 1 ? '' : 's'} with ${model}`,
            after: {
              runId,
              model,
              attempted: rows.length,
              embedded: wrote,
              changedMeanwhile: rows.length - wrote,
              firstId: rows[0]!.id,
              lastId: rows[rows.length - 1]!.id,
            },
          });
          return wrote;
        }),
      );
      result.embedded += written;
      result.changedMeanwhile += rows.length - written;
    }
    return result;
  }

  /**
   * After a question is approved (or edited and re-approved): embed it now,
   * without making the person wait for it or fail because the model is down.
   * The backfill picks up whatever this misses.
   */
  embedSoon(tenantId: string, itemIds: string[]): void {
    this.embedPending(tenantId, { itemIds }).catch((error: unknown) => {
      this.logger.warn(`Could not embed approved question: ${(error as Error).message}`);
    });
  }
}
