import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { createClient } from 'redis';
import { jobRuns, jobState, registerJob, runJob } from '../common/job-runs';
import { vitals, type Vitals } from '../common/request-vitals';
import { DatabaseService } from '../database/database.service';

/**
 * System health that tells the truth, remembers, and raises its hand (owner,
 * 2026-11-02, S4-PLT-24).
 *
 * Every check is a real one: Redis is pinged, a job is judged by when it last
 * ran, the database says how full its connections are and which migration it
 * is on. The work that hurts schools when it piles up - notifications past
 * their retry, texts not sent, payments Razorpay never answered, videos stuck,
 * proposals nobody decided - is counted per school.
 *
 * A sampler looks every minute and writes a platform_health_event only when a
 * check changes state (0222), so history is a list of changes and a quiet week
 * is a handful of rows. A check down for five minutes is an alert.
 */
export const CHECK_NAMES: Record<string, string> = {
  database: 'Database',
  ai: 'Claude service',
  api: 'API',
  cache: 'Cache and live updates',
  jobs: 'Background jobs',
  work: 'Stuck work',
  backups: 'Backups',
  errors: 'Error reporting',
};

export const ALERT_AFTER_MS = 5 * 60_000;
type State = 'ok' | 'warn' | 'down' | 'unknown';

export class HealthCheck {
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['ok', 'warn', 'down', 'unknown'] }) state!: State;
  @ApiProperty() detail!: string;
  @ApiProperty({ nullable: true, type: Number, description: 'How long the check took, where it is a round trip.' }) ms!: number | null;
}

export class JobStatus {
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['ok', 'warn', 'down'] }) state!: 'ok' | 'warn' | 'down';
  @ApiProperty({ description: 'How often it runs.' }) everyMs!: number;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) lastRunAt!: string | null;
  @ApiProperty({ nullable: true, type: Boolean }) lastOk!: boolean | null;
  @ApiProperty({ nullable: true, type: String }) lastError!: string | null;
  @ApiProperty() runs!: number;
  @ApiProperty() failures!: number;
}

export class WorkSchool {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() stuck!: number;
  @ApiProperty() failed!: number;
}

export class WorkQueue {
  @ApiProperty({ enum: ['notifications', 'sms', 'payments', 'videos', 'proposals'] }) key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ description: 'What counts as stuck here, in words.' }) rule!: string;
  @ApiProperty() stuck!: number;
  @ApiProperty({ description: 'Failed in the last 24 hours.' }) failed!: number;
  @ApiProperty({ type: [WorkSchool], description: 'The schools it is stuck at, most first.' }) schools!: WorkSchool[];
}

export class VitalsMinute {
  @ApiProperty({ format: 'date-time' }) at!: string;
  @ApiProperty() requests!: number;
  @ApiProperty() errors!: number;
  @ApiProperty({ nullable: true, type: Number }) p95Ms!: number | null;
}

export class ApiVitals {
  @ApiProperty() windowMinutes!: number;
  @ApiProperty() requests!: number;
  @ApiProperty({ description: 'Responses with a 5xx status.' }) errors!: number;
  @ApiProperty({ description: '0 to 1.' }) errorRate!: number;
  @ApiProperty({ nullable: true, type: Number }) p50Ms!: number | null;
  @ApiProperty({ nullable: true, type: Number }) p95Ms!: number | null;
  @ApiProperty({ type: [VitalsMinute] }) perMinute!: VitalsMinute[];
}

export class DatabaseFacts {
  @ApiProperty() sizeBytes!: number;
  @ApiProperty() connections!: number;
  @ApiProperty() maxConnections!: number;
  @ApiProperty({ nullable: true, type: String, description: 'The newest migration applied.' }) migration!: string | null;
}

export class HealthAlert {
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ format: 'date-time', description: 'Down since.' }) since!: string;
  @ApiProperty() detail!: string;
}

export class HealthAlerts {
  @ApiProperty() count!: number;
  @ApiProperty({ type: [HealthAlert] }) items!: HealthAlert[];
}

export class HealthSegment {
  @ApiProperty({ enum: ['ok', 'warn', 'down', 'unknown'] }) state!: State;
  @ApiProperty({ format: 'date-time' }) from!: string;
  @ApiProperty({ format: 'date-time' }) to!: string;
  @ApiProperty() detail!: string;
}

export class CheckHistory {
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: Number, description: 'Share of the recorded time it was not down, 0 to 100.' }) uptimePct!: number | null;
  @ApiProperty({ description: 'How many times it went down in the range.' }) outages!: number;
  @ApiProperty({ type: [HealthSegment] }) segments!: HealthSegment[];
}

export class HealthHistory {
  @ApiProperty({ format: 'date-time' }) from!: string;
  @ApiProperty({ format: 'date-time' }) to!: string;
  @ApiProperty({ type: [CheckHistory] }) checks!: CheckHistory[];
}

export interface Snapshot {
  health: HealthCheck[];
  jobs: JobStatus[];
  work: WorkQueue[];
  vitals: Vitals;
  database: DatabaseFacts | null;
}

const QUEUES: Record<string, { name: string; rule: string }> = {
  notifications: { name: 'Notifications', rule: 'Waiting more than 10 minutes past their retry time.' },
  sms: { name: 'Text messages', rule: 'Queued more than 10 minutes and not sent.' },
  payments: { name: 'Payments', rule: 'No answer from Razorpay after 30 minutes.' },
  videos: { name: 'Videos', rule: 'Processing for more than an hour.' },
  proposals: { name: 'AI proposals', rule: 'Waiting more than 7 days for a person to decide.' },
};

const WORST: State[] = ['down', 'warn', 'unknown', 'ok'];
export const worst = (states: State[]): State => WORST.find((s) => states.includes(s)) ?? 'ok';

export function uptime(seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

const ago = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 3_600_000)} h`);
const set = (name: string): boolean => Boolean(process.env[name]?.trim());

/** The jobs check, from what each job last did. */
export function jobsCheck(jobs: JobStatus[], now: Date = new Date()): HealthCheck {
  if (jobs.length === 0) {
    return { key: 'jobs', name: CHECK_NAMES['jobs']!, state: 'unknown', detail: 'No background job runs in this process.', ms: null };
  }
  const late = jobs.filter((j) => j.state === 'down');
  const failing = jobs.filter((j) => j.state === 'warn');
  const said = [
    ...late.map((j) => `${j.name} is late: ${j.lastRunAt ? `last ran ${ago(now.getTime() - Date.parse(j.lastRunAt))} ago` : 'it has not run'}.`),
    ...failing.map((j) => `${j.name} failed its last run: ${j.lastError ?? 'no reason given'}.`),
  ];
  return {
    key: 'jobs',
    name: CHECK_NAMES['jobs']!,
    state: worst(jobs.map((j) => j.state)),
    detail: said.length ? said.join(' ') : `All ${jobs.length} jobs ran on time.`,
    ms: null,
  };
}

/** The stuck-work check: a warning, never "down" - schools are waiting, the platform is up. */
export function workCheck(work: WorkQueue[]): HealthCheck {
  const stuck = work.filter((q) => q.stuck > 0);
  const failed = work.filter((q) => q.failed > 0);
  const said = [
    ...stuck.map((q) => `${q.stuck} ${q.name.toLowerCase()} stuck at ${q.schools.filter((s) => s.stuck > 0).length} school(s)`),
    ...failed.map((q) => `${q.failed} ${q.name.toLowerCase()} failed today`),
  ];
  return {
    key: 'work',
    name: CHECK_NAMES['work']!,
    state: stuck.length || failed.length ? 'warn' : 'ok',
    detail: said.length ? `${said.join('; ')}.` : 'Nothing is stuck and nothing failed today.',
    ms: null,
  };
}

/** The API check: memory, and how many of the last 15 minutes' requests failed on our side. */
export function apiCheck(v: Vitals, rssMb: number, upSeconds: number): HealthCheck {
  const rate = v.errorRate;
  const enough = v.requests >= 20;
  const state: State = enough && rate > 0.25 ? 'down' : rssMb > 1024 || (enough && rate > 0.05) ? 'warn' : 'ok';
  const traffic = v.requests
    ? `${v.requests} requests in ${v.windowMinutes} min, ${(rate * 100).toFixed(1)}% failed, p95 ${v.p95Ms ?? 0} ms.`
    : `No requests in the last ${v.windowMinutes} min.`;
  return {
    key: 'api',
    name: CHECK_NAMES['api']!,
    state,
    detail: `Up ${uptime(upSeconds)}, using ${rssMb.toFixed(0)} MB, on Node ${process.versions.node}. ${traffic}`,
    ms: null,
  };
}

/**
 * Turns the changes recorded in a range into a strip per check: the state at
 * the start is the last change before it, and each change starts a segment.
 */
export function buildHistory(
  events: { check_key: string; state: State; detail: string; at: Date }[],
  from: Date,
  to: Date,
): CheckHistory[] {
  const end = Math.min(to.getTime(), Date.now());
  return Object.entries(CHECK_NAMES).map(([key, name]) => {
    const mine = events.filter((e) => e.check_key === key).sort((a, b) => a.at.getTime() - b.at.getTime());
    const segments: HealthSegment[] = [];
    let current: { state: State; detail: string; since: number } | null = null;
    let outages = 0;
    for (const e of mine) {
      const at = Math.max(e.at.getTime(), from.getTime());
      if (at >= end) break;
      if (current && at > current.since) {
        segments.push({ state: current.state, detail: current.detail, from: new Date(current.since).toISOString(), to: new Date(at).toISOString() });
      }
      if (e.state === 'down' && e.at.getTime() >= from.getTime() && current?.state !== 'down') outages += 1;
      current = { state: e.state, detail: e.detail, since: at };
    }
    if (current && end > current.since) {
      segments.push({ state: current.state, detail: current.detail, from: new Date(current.since).toISOString(), to: new Date(end).toISOString() });
    }
    const span = (s: HealthSegment) => Date.parse(s.to) - Date.parse(s.from);
    const known = segments.filter((s) => s.state !== 'unknown').reduce((n, s) => n + span(s), 0);
    const down = segments.filter((s) => s.state === 'down').reduce((n, s) => n + span(s), 0);
    return {
      key,
      name,
      uptimePct: known > 0 ? Math.round(((known - down) / known) * 10_000) / 100 : null,
      outages,
      segments,
    };
  });
}

@Injectable()
export class HealthService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('SystemHealth');
  private timers: NodeJS.Timeout[] = [];
  /** Swapped by the tests. */
  pingRedis: (url: string) => Promise<void> = async (url) => {
    const client = createClient({ url, socket: { connectTimeout: 2_000, reconnectStrategy: false } });
    client.on('error', () => undefined);
    try {
      await client.connect();
      await client.ping();
    } finally {
      await client.disconnect().catch(() => undefined);
    }
  };

  constructor(private readonly db: DatabaseService) {}

  onModuleInit(): void {
    const fallback = process.env['NODE_ENV'] === 'test' ? 0 : 60_000;
    const every = Number(process.env['HEALTH_SAMPLE_MS'] ?? fallback);
    if (!(every > 0) || !process.env['DATABASE_URL']) return;
    registerJob('health_sampler', 'Health sampler', every);
    const first = setTimeout(() => void runJob('health_sampler', () => this.sample()), 10_000);
    const next = setInterval(() => void runJob('health_sampler', () => this.sample()), every);
    first.unref();
    next.unref();
    this.timers = [first, next];
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearTimeout(t);
  }

  private async platform(): Promise<string> {
    const id = await this.db.platformTenantId();
    if (!id) throw new Error('There is no platform tenant.');
    return id;
  }

  async snapshot(): Promise<Snapshot> {
    const platform = await this.platform();
    const out: HealthCheck[] = [];
    let database: DatabaseFacts | null = null;
    let work: WorkQueue[] = [];

    const started = Date.now();
    try {
      const facts = await this.db.withTenant(platform, async (client) => {
        const { rows } = await client.query<{ bytes: string; connections: string; max: string; migration: string | null }>(
          `SELECT pg_database_size(current_database())::text AS bytes,
                  (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())::text AS connections,
                  current_setting('max_connections') AS max,
                  app_schema_version() AS migration`,
        );
        return rows[0]!;
      });
      const ms = Date.now() - started;
      database = { sizeBytes: Number(facts.bytes), connections: Number(facts.connections), maxConnections: Number(facts.max), migration: facts.migration };
      const full = database.connections / Math.max(1, database.maxConnections);
      out.push({
        key: 'database',
        name: CHECK_NAMES['database']!,
        state: ms > 500 || full > 0.8 ? 'warn' : 'ok',
        detail:
          `PostgreSQL answered; ${(database.sizeBytes / 1_048_576).toFixed(0)} MB, ` +
          `${database.connections} of ${database.maxConnections} connections in use, migration ${database.migration ?? 'unknown'}.`,
        ms,
      });
      work = await this.stuckWork(platform);
    } catch (error) {
      out.push({ key: 'database', name: CHECK_NAMES['database']!, state: 'down', detail: `PostgreSQL did not answer: ${(error as Error).message}.`, ms: Date.now() - started });
    }

    const ai = process.env['AI_SERVICE_URL'];
    if (ai) {
      const at = Date.now();
      try {
        const response = await fetch(`${ai.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(2500) });
        out.push({
          key: 'ai',
          name: CHECK_NAMES['ai']!,
          state: response.ok ? 'ok' : 'warn',
          detail: response.ok ? 'The AI gateway answered.' : `The AI gateway answered ${response.status}.`,
          ms: Date.now() - at,
        });
      } catch {
        out.push({ key: 'ai', name: CHECK_NAMES['ai']!, state: 'down', detail: 'The AI gateway did not answer within 2.5 seconds.', ms: Date.now() - at });
      }
    } else {
      out.push({ key: 'ai', name: CHECK_NAMES['ai']!, state: 'unknown', detail: 'AI_SERVICE_URL is not set on this deployment.', ms: null });
    }

    const v = vitals();
    out.push(apiCheck(v, process.memoryUsage().rss / 1_048_576, process.uptime()));

    const redis = process.env['REDIS_URL']?.trim();
    if (!redis) {
      out.push({ key: 'cache', name: CHECK_NAMES['cache']!, state: 'warn', detail: 'No REDIS_URL: live updates work on one server only.', ms: null });
    } else {
      const at = Date.now();
      try {
        await this.pingRedis(redis);
        out.push({ key: 'cache', name: CHECK_NAMES['cache']!, state: 'ok', detail: 'Redis answered a ping: live bus tracking and chat reach every server.', ms: Date.now() - at });
      } catch (error) {
        out.push({
          key: 'cache',
          name: CHECK_NAMES['cache']!,
          state: 'down',
          detail: `Redis did not answer (${(error as Error).message}): live updates stay on the server they arrived at.`,
          ms: Date.now() - at,
        });
      }
    }

    const now = new Date();
    const jobs: JobStatus[] = jobRuns().map((j) => ({
      key: j.key,
      name: j.name,
      state: jobState(j, now),
      everyMs: j.everyMs,
      lastRunAt: j.lastFinishedAt?.toISOString() ?? null,
      lastOk: j.lastOk,
      lastError: j.lastError,
      runs: j.runs,
      failures: j.failures,
    }));
    out.push(jobsCheck(jobs, now));
    if (database) out.push(workCheck(work));
    else out.push({ key: 'work', name: CHECK_NAMES['work']!, state: 'unknown', detail: 'Not counted: the database did not answer.', ms: null });

    out.push({
      key: 'backups',
      name: CHECK_NAMES['backups']!,
      state: process.env['NODE_ENV'] === 'production' ? 'unknown' : 'warn',
      detail:
        process.env['NODE_ENV'] === 'production'
          ? 'Taken by the database host (RDS snapshots); not visible from here yet.'
          : 'This deployment is not backed up. The database is a local container.',
      ms: null,
    });
    out.push({
      key: 'errors',
      name: CHECK_NAMES['errors']!,
      state: set('SENTRY_DSN') ? 'ok' : 'warn',
      detail: set('SENTRY_DSN') ? 'Errors are sent to Sentry.' : 'Errors go to the log only: no SENTRY_DSN.',
      ms: null,
    });

    return { health: out, jobs, work, vitals: v, database };
  }

  private async stuckWork(platform: string): Promise<WorkQueue[]> {
    const rows = await this.db.withTenant(platform, async (client) =>
      (
        await client.query<{ tenant_id: string; tenant_name: string; queue: string; stuck: string; failed: string }>(
          'SELECT * FROM app_platform_stuck_work()',
        )
      ).rows,
    );
    return Object.entries(QUEUES).map(([key, q]) => {
      const mine = rows
        .filter((r) => r.queue === key)
        .map((r) => ({ id: r.tenant_id, name: r.tenant_name, stuck: Number(r.stuck), failed: Number(r.failed) }))
        .sort((a, b) => b.stuck - a.stuck || b.failed - a.failed);
      return {
        key,
        name: q.name,
        rule: q.rule,
        stuck: mine.reduce((n, s) => n + s.stuck, 0),
        failed: mine.reduce((n, s) => n + s.failed, 0),
        schools: mine,
      };
    });
  }

  /** One look: record each check whose state changed since the last look. */
  async sample(): Promise<number> {
    const platform = await this.platform();
    const { health } = await this.snapshot();
    const latest = await this.db.withTenant(platform, async (client) =>
      (
        await client.query<{ check_key: string; state: State }>(
          'SELECT DISTINCT ON (check_key) check_key, state FROM platform_health_event ORDER BY check_key, at DESC',
        )
      ).rows,
    );
    const was = new Map(latest.map((r) => [r.check_key, r.state]));
    const changed = health.filter((h) => was.get(h.key) !== h.state);
    if (!changed.length) return 0;
    await this.db.mutateAsTenant({ tenantId: platform, actorLabel: 'System health' }, async (client, audit) => {
      for (const h of changed) {
        await client.query(
          `INSERT INTO platform_health_event (tenant_id, branch_id, check_key, state, detail)
           SELECT app_current_tenant_id(), b.id, $1, $2, $3
             FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1`,
          [h.key, h.state, h.detail.slice(0, 500)],
        );
        audit({
          action: 'health.changed',
          entityType: 'platform_health_event',
          summary: `${h.name}: ${was.get(h.key) ?? 'first look'} to ${h.state}`,
          before: was.has(h.key) ? { state: was.get(h.key) } : undefined,
          after: { key: h.key, state: h.state, detail: h.detail },
        });
      }
    });
    if (changed.some((h) => h.state === 'down')) {
      this.logger.warn(`Down: ${changed.filter((h) => h.state === 'down').map((h) => `${h.name} - ${h.detail}`).join('; ')}`);
    }
    return changed.length;
  }

  /** Checks that have been down for five minutes or more, by what was last recorded. */
  async alerts(): Promise<HealthAlerts> {
    const rows = await this.db.withCurrentTenant(async (client) =>
      (
        await client.query<{ check_key: string; state: State; detail: string; at: Date }>(
          'SELECT DISTINCT ON (check_key) check_key, state, detail, at FROM platform_health_event ORDER BY check_key, at DESC',
        )
      ).rows,
    );
    const cutoff = Date.now() - ALERT_AFTER_MS;
    const items = rows
      .filter((r) => r.state === 'down' && r.at.getTime() <= cutoff)
      .map((r) => ({ key: r.check_key, name: CHECK_NAMES[r.check_key] ?? r.check_key, since: r.at.toISOString(), detail: r.detail }));
    return { count: items.length, items };
  }

  async history(fromRaw?: string, toRaw?: string): Promise<HealthHistory> {
    const to = toRaw ? endOf(toRaw) : new Date();
    const from = fromRaw ? startOf(fromRaw) : new Date(to.getTime() - 24 * 3_600_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new BadRequestException('from and to are dates, as 2026-11-02.');
    if (from >= to) throw new BadRequestException('from must be before to.');
    if (to.getTime() - from.getTime() > 92 * 86_400_000) throw new BadRequestException('A range is at most 92 days.');
    const events = await this.db.withCurrentTenant(async (client) =>
      (
        await client.query<{ check_key: string; state: State; detail: string; at: Date }>(
          `SELECT check_key, state, detail, at FROM platform_health_event WHERE at >= $1 AND at < $2
           UNION ALL
           SELECT DISTINCT ON (check_key) check_key, state, detail, at FROM platform_health_event WHERE at < $1
           ORDER BY 4`,
          [from, to],
        )
      ).rows,
    );
    return { from: from.toISOString(), to: to.toISOString(), checks: buildHistory(events, from, to) };
  }
}

/** A bare day means the start of that day in India; a full timestamp is taken as given. */
function startOf(raw: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00+05:30`) : new Date(raw);
}

function endOf(raw: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(new Date(`${raw}T00:00:00+05:30`).getTime() + 86_400_000) : new Date(raw);
}
