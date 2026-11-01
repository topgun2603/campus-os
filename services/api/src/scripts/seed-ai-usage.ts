import { Pool } from 'pg';
import type { PoolClient } from 'pg';

/**
 * Demo Claude usage for the sandbox school (owner, 2026-11-01: "an analytics
 * page, how much Claude add-on usage and insights").
 *
 * A fresh database has no AI proposals, so the platform's usage page would
 * open on zeros. This switches the add-on on for the demo school and writes
 * sixty days of proposals in the shapes the gateway files them - answer
 * sheets read, papers drafted, notes and quizzes, risk flags - each with its
 * model, tokens and list-price cost, and most of them decided by a teacher.
 *
 * Development only, and as the migration owner: the rows carry past dates
 * and decisions already made, which no route can write (a proposal is born
 * proposed, today). Triggers are off for this transaction alone; every CHECK
 * on the table still holds each row. Deterministic, and replaces its own rows
 * (request_id seed-ai-*) on each run.
 */

const SCHOOL = 'greenwood-public';
const DAYS = 60;

/** US$ per million tokens, input and output, at list price. */
const MODELS = {
  'claude-haiku-4-5': { in: 1, out: 5 },
  'claude-sonnet-4-5': { in: 3, out: 15 },
  'claude-opus-4-1': { in: 15, out: 75 },
} as const;
type Model = keyof typeof MODELS;

/** What each kind of work looks like: its share, subject, size and models. */
const KINDS: {
  kind: string;
  share: number;
  entity: string;
  tokensIn: [number, number];
  tokensOut: [number, number];
  models: [Model, number][];
  rejectRate: number;
}[] = [
  { kind: 'ocr', share: 34, entity: 'answer_sheet', tokensIn: [2500, 4500], tokensOut: [500, 1100], models: [['claude-haiku-4-5', 80], ['claude-sonnet-4-5', 20]], rejectRate: 0.08 },
  { kind: 'paper', share: 16, entity: 'exam_paper', tokensIn: [9000, 15000], tokensOut: [3000, 5500], models: [['claude-sonnet-4-5', 75], ['claude-opus-4-1', 25]], rejectRate: 0.22 },
  { kind: 'notes', share: 14, entity: 'lesson', tokensIn: [5000, 9000], tokensOut: [2000, 3500], models: [['claude-sonnet-4-5', 70], ['claude-haiku-4-5', 30]], rejectRate: 0.15 },
  { kind: 'quiz', share: 12, entity: 'lesson', tokensIn: [3000, 6000], tokensOut: [1200, 2400], models: [['claude-haiku-4-5', 60], ['claude-sonnet-4-5', 40]], rejectRate: 0.18 },
  { kind: 'risk', share: 10, entity: 'student', tokensIn: [1500, 3000], tokensOut: [200, 500], models: [['claude-haiku-4-5', 100]], rejectRate: 0.3 },
  { kind: 'nudge', share: 8, entity: 'student', tokensIn: [800, 1500], tokensOut: [150, 350], models: [['claude-haiku-4-5', 100]], rejectRate: 0.12 },
  { kind: 'practice', share: 6, entity: 'student', tokensIn: [2000, 4000], tokensOut: [800, 1600], models: [['claude-haiku-4-5', 70], ['claude-sonnet-4-5', 30]], rejectRate: 0.1 },
];

/** A small seeded generator, so a run is the same run every time. */
function generator(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

function pick<T>(random: () => number, weighted: [T, number][]): T {
  const total = weighted.reduce((sum, [, w]) => sum + w, 0);
  let at = random() * total;
  for (const [value, w] of weighted) {
    at -= w;
    if (at <= 0) return value;
  }
  return weighted[weighted.length - 1]![0];
}

const between = (random: () => number, [lo, hi]: [number, number]) => Math.round(lo + random() * (hi - lo));

async function seedAiUsage(client: PoolClient): Promise<number> {
  const { rows: school } = await client.query<{ id: string }>('SELECT id FROM tenant WHERE slug = $1', [SCHOOL]);
  const tenantId = school[0]?.id;
  if (!tenantId) throw new Error(`No school ${SCHOOL}. Run pnpm seed first.`);
  const { rows: people } = await client.query<{ id: string; full_name: string }>(
    'SELECT id, full_name FROM app_user WHERE tenant_id = $1 ORDER BY created_at LIMIT 4',
    [tenantId],
  );
  if (people.length === 0) throw new Error(`No users in ${SCHOOL}.`);

  await client.query("SET LOCAL session_replication_role = 'replica'");
  await client.query("DELETE FROM ai_proposal WHERE tenant_id = $1 AND request_id LIKE 'seed-ai-%'", [tenantId]);

  // On since before the first proposal, with the school's choice and a cap.
  await client.query(
    `INSERT INTO ai_addon_switch (tenant_id, enabled, effective_from, reason, switched_by, switched_by_label)
     SELECT $1, true, now() - interval '75 days', 'Demo: the sandbox school bought the Claude add-on', NULL, 'seed'
      WHERE NOT EXISTS (SELECT 1 FROM ai_addon_switch WHERE tenant_id = $1)`,
    [tenantId],
  );
  await client.query(
    `INSERT INTO ai_addon_setting (tenant_id, claude_tier, monthly_cap_usd, updated_by_label)
     VALUES ($1, 'auto', 20, 'seed')
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId],
  );

  const random = generator(20261101);
  let made = 0;
  for (let back = DAYS - 1; back >= 0; back -= 1) {
    // Use grows over the two months, and a school week is busier than its weekend.
    const date = new Date(Date.now() - back * 86_400_000);
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const base = 6 + ((DAYS - back) / DAYS) * 22;
    const count = Math.max(1, Math.round(base * (weekend ? 0.3 : 1) * (0.75 + random() * 0.5)));

    for (let n = 0; n < count; n += 1) {
      const spec = pick(random, KINDS.map((k) => [k, k.share] as [(typeof KINDS)[number], number]));
      const model = pick(random, spec.models);
      const tokensIn = between(random, spec.tokensIn);
      const tokensOut = between(random, spec.tokensOut);
      const price = MODELS[model];
      const cost = (tokensIn * price.in + tokensOut * price.out) / 1_000_000;
      const at = new Date(date);
      at.setHours(8 + Math.floor(random() * 10), Math.floor(random() * 60), Math.floor(random() * 60), 0);
      if (at.getTime() > Date.now()) at.setTime(Date.now() - Math.floor(random() * 3_600_000));

      // The last two days are still waiting on a teacher; older work is decided.
      const decided = back > 1 || random() < 0.4;
      const rejected = decided && random() < spec.rejectRate;
      const who = people[Math.floor(random() * people.length)]!;
      const decidedAt = new Date(at.getTime() + (20 + random() * 600) * 60_000);

      await client.query(
        `INSERT INTO ai_proposal
           (tenant_id, kind, entity_type, entity_id, payload, evidence, confidence, model, request_id,
            status, input_tokens, output_tokens, cost_usd, created_at,
            confirmed_by, confirmed_by_label, confirmed_at,
            rejected_by, rejected_by_label, rejected_at, decision_reason)
         VALUES ($1, $2, $3, uuid_generate_v7(), $4, $5, $6, $7, $8,
                 $9, $10, $11, $12, $13,
                 $14, $15, $16, $17, $18, $19, $20)`,
        [
          tenantId,
          spec.kind,
          spec.entity,
          JSON.stringify({ demo: true }),
          JSON.stringify([{ signal: 'demo seed', weight: 1 }]),
          Math.round((0.6 + random() * 0.39) * 10_000) / 10_000,
          model,
          `seed-ai-${back}-${n}`,
          !decided ? 'proposed' : rejected ? 'rejected' : 'accepted',
          tokensIn,
          tokensOut,
          cost.toFixed(6),
          at,
          decided && !rejected ? who.id : null,
          decided && !rejected ? who.full_name : null,
          decided && !rejected ? decidedAt : null,
          rejected ? who.id : null,
          rejected ? who.full_name : null,
          rejected ? decidedAt : null,
          rejected ? 'Not right for this class' : null,
        ],
      );
      made += 1;
    }
  }
  return made;
}

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('seed-ai-usage writes demo proposals and is for development only.');
  }
  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const made = await seedAiUsage(client);
    await client.query('COMMIT');
    console.log(`Seeded ${made} Claude proposals over ${DAYS} days for ${SCHOOL}.`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
