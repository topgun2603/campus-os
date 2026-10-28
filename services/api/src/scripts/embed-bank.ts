import { Pool } from 'pg';
import { DatabaseService } from '../database/database.service';
import { AiGatewayClient } from '../ai/ai-gateway.client';
import { QuestionEmbeddingService } from '../exams/question-embedding.service';

/**
 * Backfills question embeddings across every school (S4-AI-09).
 *
 *   pnpm --filter @ai-school/api embed:bank              every active school
 *   pnpm --filter @ai-school/api embed:bank <tenant-id>  one school
 *
 * Safe to run any time, as often as you like, and to stop: it embeds the
 * approved questions that have no embedding, a batch per transaction, and
 * a re-run finds nothing left to do. It lists schools as the database owner
 * (DATABASE_MIGRATION_URL, as sync:prune does) and then does all the work as
 * the API's own role (DATABASE_URL) one school at a time, under row level
 * security. Needs the AI gateway (AI_SERVICE_URL, AI_SERVICE_TOKEN).
 */
async function main(): Promise<void> {
  const only = process.argv[2];
  let tenants: string[];
  if (only) {
    tenants = [only];
  } else {
    const url = process.env['DATABASE_MIGRATION_URL'];
    if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
    const pool = new Pool({ connectionString: url });
    try {
      const { rows } = await pool.query<{ id: string }>(
        "SELECT id FROM tenant WHERE status = 'active' ORDER BY id",
      );
      tenants = rows.map((r) => r.id);
    } finally {
      await pool.end();
    }
  }

  const db = new DatabaseService();
  const service = new QuestionEmbeddingService(db, new AiGatewayClient());
  try {
    for (const tenantId of tenants) {
      const run = await service.embedPending(tenantId);
      if (run.attempted || run.stoppedBecause) {
        process.stdout.write(
          `${tenantId}  embedded ${run.embedded}/${run.attempted}` +
            `${run.stoppedBecause ? `  STOPPED: ${run.stoppedBecause}` : ''}\n`,
        );
      }
    }
  } finally {
    await db.onModuleDestroy();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
