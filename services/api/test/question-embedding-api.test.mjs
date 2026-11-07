import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Embedding the question bank (S4-AI-09, ADR 0016, migration 0132).
 *
 * The model is never loaded: the gateway is a stand-in HTTP server speaking
 * POST /v1/embeddings/passages with a deterministic hash "embedder". What is
 * proved is the API's half - what it writes, what it refuses to, how it audits
 * and what it does when the model is not there:
 *
 *   * a mixed bank: approved un-embedded rows get a vector; drafts, retired
 *     rows and rows already embedded are left alone; no question content moves
 *   * a re-run is a no-op (no gateway call, no audit)
 *   * an edit makes the vector stale (the database clears it) and it is re-embedded
 *   * model unavailable: rows stay un-embedded, nothing is audited, the next run recovers
 *   * an edit that lands while the model runs is not overwritten with the old words' vector
 *   * resumable in batches, one audit event per batch and not per question
 *   * another school: its text is never sent with this one's, its rows never touched,
 *     and a tenant-scoped read sees zero of its embeddings
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const MIGRATIONS = join(ROOT, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_embed_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const TOKEN = 'gateway-token-for-the-embedding-tests';
const MODEL = 'fake/test-embedder';
const DIMS = 768;

let owner;
let gateway;
let service;
const stub = { calls: [], down: false, beforeAnswer: null };

/** Deterministic: the same text always gives the same 768 numbers. */
function vectorOf(text) {
  const out = [];
  for (let counter = 0; out.length < DIMS; counter += 1) {
    for (const b of createHash('sha256').update(`${counter}:${text}`).digest()) out.push((b - 127.5) / 127.5);
  }
  const v = out.slice(0, DIMS);
  const norm = Math.sqrt(v.reduce((a, n) => a + n * n, 0));
  return v.map((n) => n / norm);
}

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  gateway = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', async () => {
      const reply = (status, payload) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return reply(401, { error: 'unauthorised' });
      const body = JSON.parse(raw || '{}');
      stub.calls.push(body);
      if (stub.down) return reply(503, { error: 'embedder_unavailable', message: 'no weights' });
      if (stub.beforeAnswer) await stub.beforeAnswer(body);
      return reply(200, { model: MODEL, dimensions: DIMS, vectors: body.texts.map(vectorOf) });
    });
  });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${gateway.address().port}`;
  process.env.AI_SERVICE_TOKEN = TOKEN;
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  const { DatabaseService } = await import('../dist/database/index.js');
  const { AiGatewayClient } = await import('../dist/ai/ai-gateway.client.js');
  const { QuestionEmbeddingService } = await import('../dist/exams/question-embedding.service.js');
  service = new QuestionEmbeddingService(new DatabaseService(), new AiGatewayClient());
});

test.after(async () => {
  await new Promise((resolve) => (gateway ? gateway.close(resolve) : resolve()));
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test.beforeEach(() => {
  stub.calls = [];
  stub.down = false;
  stub.beforeAnswer = null;
});

async function school(slug) {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const tenant = (await q('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).id;
  const branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenant])
  ).id;
  const subject = (
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, '2026-27', 'MATH', 'Mathematics') RETURNING id`,
      [tenant, branch],
    )
  ).id;
  return { tenant, branch, subject };
}

async function item(s, prompt, state = 'approved') {
  const approved = state === 'approved' || state === 'retired';
  return (
    await owner.query(
      `INSERT INTO question_bank_item
         (tenant_id, subject_id, chapter, question_type, difficulty, marks, prompt, answer_key, origin,
          review_state, approved_by_label, approved_at, retired_at, retired_reason)
       VALUES ($1, $2, 'Quadratics', 'short', 'medium', 3, $3, 'key', 'school_authored', $4,
               $5, $6, $7, $8)
       RETURNING id`,
      [
        s.tenant,
        s.subject,
        prompt,
        state,
        approved ? 'HOD' : null,
        approved ? new Date() : null,
        state === 'retired' ? new Date() : null,
        state === 'retired' ? 'old' : null,
      ],
    )
  ).rows[0].id;
}

async function row(id) {
  return (
    await owner.query(
      `SELECT id, prompt, chapter, answer_key, marks, review_state, embedding_model, embedded_at,
              embedding IS NOT NULL AS embedded, embedding::text AS vector
         FROM question_bank_item WHERE id = $1`,
      [id],
    )
  ).rows[0];
}

async function jobEvents(s) {
  return (
    await owner.query(
      "SELECT * FROM audit_event WHERE tenant_id = $1 AND action = 'question_bank.embedded' ORDER BY occurred_at, id",
      [s.tenant],
    )
  ).rows;
}

async function similarity(id, text) {
  return Number(
    (await owner.query('SELECT 1 - (embedding <=> $2::vector) AS s FROM question_bank_item WHERE id = $1', [id, asVector(text)]))
      .rows[0].s,
  );
}

const asVector = (text) => `[${vectorOf(text).join(',')}]`;

test('a mixed bank: only approved, un-embedded rows are embedded, and only the embedding changes', async () => {
  const s = await school('embed-mixed');
  const a = await item(s, 'Solve x^2 - 5x + 6 = 0.');
  const b = await item(s, 'State the discriminant formula.');
  const draft = await item(s, 'A draft nobody approved.', 'draft');
  const retired = await item(s, 'Retired question.', 'retired');
  const done = await item(s, 'Already embedded elsewhere.');
  await owner.query(
    "UPDATE question_bank_item SET embedding = $2::vector, embedding_model = 'older/model', embedded_at = now() WHERE id = $1",
    [done, asVector('something else')],
  );
  const before = { a: await row(a), b: await row(b), draft: await row(draft), done: await row(done) };

  const run = await service.embedPending(s.tenant);

  assert.equal(run.attempted, 2);
  assert.equal(run.embedded, 2);
  assert.equal(run.model, MODEL);
  assert.equal(run.stoppedBecause, null);
  assert.deepEqual(stub.calls.map((c) => c.texts.slice().sort()), [
    ['Solve x^2 - 5x + 6 = 0.', 'State the discriminant formula.'].sort(),
  ]);

  const after = { a: await row(a), b: await row(b) };
  assert.equal(after.a.embedded, true);
  assert.equal(after.a.embedding_model, MODEL);
  assert.ok(after.a.embedded_at);
  assert.ok((await similarity(a, 'Solve x^2 - 5x + 6 = 0.')) > 0.999, "the stored vector is the text's");
  // The content did not move: only the three embedding columns changed.
  for (const key of ['prompt', 'chapter', 'answer_key', 'marks', 'review_state']) {
    assert.equal(after.a[key], before.a[key]);
    assert.equal(after.b[key], before.b[key]);
  }
  // Drafts, retired rows and rows already embedded are left exactly as they were.
  assert.deepEqual(await row(draft), before.draft);
  assert.deepEqual(await row(done), before.done);
  assert.equal((await row(retired)).embedded, false);
});

test('a re-run is a no-op: no gateway call, no new audit event', async () => {
  const s = await school('embed-rerun');
  await item(s, 'First.');
  await item(s, 'Second.');
  await service.embedPending(s.tenant);
  const events = (await jobEvents(s)).length;
  stub.calls = [];

  const again = await service.embedPending(s.tenant);

  assert.equal(again.attempted, 0);
  assert.equal(again.embedded, 0);
  assert.equal(stub.calls.length, 0);
  assert.equal((await jobEvents(s)).length, events);
});

test('an edit makes the vector stale, and the next run re-embeds it', async () => {
  const s = await school('embed-edit');
  const id = await item(s, 'The original wording.');
  await service.embedPending(s.tenant);
  const first = await row(id);
  assert.equal(first.embedded, true);

  await owner.query('UPDATE question_bank_item SET prompt = $2 WHERE id = $1', [id, 'The edited wording.']);
  const stale = await row(id);
  assert.equal(stale.embedded, false, 'a vector of words that are gone must not stay');
  assert.equal(stale.embedding_model, null);
  assert.equal(stale.embedded_at, null);

  await service.embedPending(s.tenant);
  const second = await row(id);
  assert.equal(second.embedded, true);
  assert.notEqual(second.vector, first.vector);
  assert.equal(second.prompt, 'The edited wording.');
});

test('editing something other than the prompt keeps the vector', async () => {
  const s = await school('embed-keep');
  const id = await item(s, 'Words that stay.');
  await service.embedPending(s.tenant);
  await owner.query("UPDATE question_bank_item SET marks = 4, chapter = 'Surds' WHERE id = $1", [id]);
  assert.equal((await row(id)).embedded, true);
});

test('model unavailable: rows stay un-embedded, nothing is audited, and the next run recovers', async () => {
  const s = await school('embed-down');
  const id = await item(s, 'Needs a model.');
  stub.down = true;

  const run = await service.embedPending(s.tenant);

  assert.equal(run.embedded, 0);
  assert.match(run.stoppedBecause, /503/);
  assert.equal((await row(id)).embedded, false);
  assert.equal((await jobEvents(s)).length, 0);

  stub.down = false;
  const recovered = await service.embedPending(s.tenant);
  assert.equal(recovered.embedded, 1);
  assert.equal((await row(id)).embedded, true);
});

test('an edit that lands while the model runs is not given the old words\' vector', async () => {
  const s = await school('embed-race');
  const id = await item(s, 'Before the edit.');
  stub.beforeAnswer = async () => {
    await owner.query("UPDATE question_bank_item SET prompt = 'After the edit.' WHERE id = $1", [id]);
  };

  const run = await service.embedPending(s.tenant);

  assert.equal(run.embedded, 0);
  assert.equal(run.changedMeanwhile, 1);
  assert.equal((await row(id)).embedded, false);

  stub.beforeAnswer = null;
  const next = await service.embedPending(s.tenant);
  assert.equal(next.embedded, 1);
  assert.ok((await similarity(id, 'After the edit.')) > 0.999);
});

test('resumable in batches, with one audit event per batch rather than per question', async () => {
  const s = await school('embed-batches');
  for (let i = 0; i < 5; i += 1) await item(s, `Batch question ${i}.`);

  const first = await service.embedPending(s.tenant, { batchSize: 2, maxBatches: 1 });
  assert.equal(first.embedded, 2);
  assert.equal((await jobEvents(s)).length, 1);

  const rest = await service.embedPending(s.tenant, { batchSize: 2 });
  assert.equal(rest.embedded, 3);
  const events = await jobEvents(s);
  assert.equal(events.length, 3, 'two batches for the rest: 2 + 1, plus the first');
  assert.deepEqual(
    events.map((e) => e.after.embedded),
    [2, 2, 1],
  );
  assert.ok(events.every((e) => e.entity_type === 'question_bank_embedding_run' && e.actor_kind === 'system'));
  assert.equal(events[0].actor_label, 'Question embedding job');
  assert.equal(
    (await owner.query('SELECT count(*)::int AS n FROM question_bank_item WHERE tenant_id = $1 AND embedding IS NULL', [s.tenant]))
      .rows[0].n,
    0,
  );
});

test('another school: its text is never sent, its rows never touched, its embeddings read as zero rows', async () => {
  const a = await school('embed-tenant-a');
  const b = await school('embed-tenant-b');
  const same = 'The very same question text in both schools.';
  const aOnly = await item(a, 'Only school A has this.');
  const aSame = await item(a, same);
  const bSame = await item(b, same);
  const bOnly = await item(b, 'Only school B has this.');

  await service.embedPending(a.tenant);

  assert.equal(stub.calls.length, 1);
  assert.equal(stub.calls[0].tenantId, a.tenant);
  assert.deepEqual(stub.calls[0].texts.slice().sort(), ['Only school A has this.', same].sort());
  assert.equal((await row(aOnly)).embedded, true);
  assert.equal((await row(aSame)).embedded, true);
  assert.equal((await row(bSame)).embedded, false, 'identical text in another school is not reused');
  assert.equal((await row(bOnly)).embedded, false);

  // Embedding B is its own call, its own work: nothing is shared or cached.
  await service.embedPending(b.tenant);
  assert.equal(stub.calls.length, 2);
  assert.equal(stub.calls[1].tenantId, b.tenant);
  assert.equal(stub.calls[1].texts.includes(same), true);

  // And the API's role, inside school A's transaction, sees none of B's vectors.
  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  try {
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [a.tenant]);
    const seen = await app.query('SELECT tenant_id FROM question_bank_item WHERE embedding IS NOT NULL');
    assert.equal(seen.rowCount, 2);
    assert.ok(seen.rows.every((r) => r.tenant_id === a.tenant));
    const theirs = await app.query('SELECT 1 FROM question_bank_item WHERE tenant_id = $1', [b.tenant]);
    assert.equal(theirs.rowCount, 0);
    await app.query('ROLLBACK');
  } finally {
    await app.end();
  }
  assert.equal((await jobEvents(a)).length, 1);
  assert.equal((await jobEvents(b)).length, 1);
});

test('the gateway answering with something that is not a vector is treated as unavailable', async () => {
  const s = await school('embed-garbage');
  const id = await item(s, 'Garbage in the answer.');
  const { AiGatewayClient } = await import('../dist/ai/ai-gateway.client.js');
  const original = AiGatewayClient.prototype.embedPassages;
  const { EmbeddingUnavailableError } = await import('../dist/ai/ai-gateway.client.js');
  AiGatewayClient.prototype.embedPassages = async () => {
    throw new EmbeddingUnavailableError('bad shape');
  };
  try {
    const run = await service.embedPending(s.tenant);
    assert.equal(run.stoppedBecause, 'bad shape');
  } finally {
    AiGatewayClient.prototype.embedPassages = original;
  }
  assert.equal((await row(id)).embedded, false);
});
