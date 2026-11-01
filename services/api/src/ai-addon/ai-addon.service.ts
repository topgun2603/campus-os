import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import {
  CLAUDE_TIERS,
  DEFAULT_TIER,
  TIER_MODELS,
  type AddonSwitch,
  type ChooseClaudeAddon,
  type ClaudeAddon,
  type ClaudeUsage,
  type UsageDay,
  type UsageSchool,
  type UsageSlice,
  type ClaudeTier,
  type SwitchClaudeAddon,
  type TierOption,
} from './ai-addon.dto';

/** The school's cell (authz/default-matrix.json, $claude_addon_note). */
export const SCHOOL_ADDON_MODULE = 'claude_addon';
/** The platform's cell (authz/platform-preset.json). */
export const PLATFORM_ADDON_MODULE = 'platform_ai_addon';

/** A switch a few seconds in the past is "now", sent from a slow clock. */
const GRACE_MS = 60_000;
/** A contract starts within the coming year; further is a typo. */
const HORIZON_DAYS = 366;

const TIER_TEXT: Record<ClaudeTier, string> = {
  haiku: 'Haiku for everything. Cheapest; about ₹5 a student a year for reading answer sheets (ADR 0017 estimate).',
  sonnet: 'Sonnet for everything. About ₹100 a student a year for reading answer sheets (ADR 0017 estimate).',
  opus: 'Opus for everything. Best quality; about ₹200-320 a student a year for reading answer sheets (ADR 0017 estimate).',
  auto:
    'The cheapest tier that fits each task, escalating only when the cheaper one is unsure. ' +
    'About ₹20-40 a student a year for reading answer sheets (ADR 0017 estimate). Recommended.',
};

const TIERS: TierOption[] = CLAUDE_TIERS.map((key) => ({
  key,
  model: key === 'auto' ? null : TIER_MODELS[key],
  description: TIER_TEXT[key],
}));

interface SwitchRow {
  id: string;
  enabled: boolean;
  effective_from: Date;
  reason: string;
  switched_by_label: string;
  in_force: boolean;
}

interface SettingRow {
  claude_tier: ClaudeTier | null;
  monthly_cap_usd: string | null;
}

/**
 * The Claude add-on (S4-API-03).
 *
 * Two people, two halves, one row each:
 *
 * - The platform switches it on or off for a school from a moment
 *   (`ai_addon_switch`, insert-only). A billing act: the platform_ai_addon
 *   cell in the platform tenant, checked by PlatformPermissionGuard before
 *   anything here runs. The row is written inside the SCHOOL's transaction,
 *   because that is where the gateway and the gate read it (0135), and so it
 *   is audited in the school's trail under the operator's name - the same
 *   way the network refunds and commission write into the tenant they act on.
 * - The school chooses the tier and an optional monthly cap
 *   (`ai_addon_setting`), holding claude_addon A. The gate keeps the module
 *   closed until the platform has switched it on, so a school cannot reach
 *   this at all before it has bought it; and there is no field that switches
 *   anything on.
 *
 * Nothing here enforces the add-on: the gateway does, where the money is
 * spent (ADR 0016), and the gate does for the school's own routes. This file
 * writes the rows both of them read.
 */
@Injectable()
export class AiAddonService {
  constructor(private readonly db: DatabaseService) {}

  // ------------------------------------------------------------- the school

  /** The caller's own school. */
  async mine(): Promise<ClaudeAddon> {
    return this.db.withCurrentTenant((client) => readAddon(client));
  }

  async choose(body: ChooseClaudeAddon): Promise<ClaudeAddon> {
    const me = caller();
    const cap = body.monthlyCapUsd ?? null;
    await this.db.mutate(async (client, audit) => {
      // The gate already refused a school that has not bought it; this is the
      // second wall, in the transaction that writes, so a switch-off that
      // lands between the guard and here is not overtaken.
      const { rows: on } = await client.query<{ on: boolean }>(
        'SELECT app_tenant_claude_on(app_current_tenant_id()) AS on',
      );
      if (!on[0]?.on) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'addon_disabled',
          message: 'The Claude add-on is not switched on for your school, so there is no model to choose.',
        });
      }
      const before = await readSetting(client);
      const { rows } = await client.query<{ tenant_id: string }>(
        `INSERT INTO ai_addon_setting (tenant_id, claude_tier, monthly_cap_usd, updated_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3)
         ON CONFLICT (tenant_id) DO UPDATE
           SET claude_tier = EXCLUDED.claude_tier,
               monthly_cap_usd = EXCLUDED.monthly_cap_usd,
               updated_by_label = EXCLUDED.updated_by_label
         RETURNING tenant_id`,
        [body.tier, cap, me.label],
      );
      const schoolId = rows[0]?.tenant_id;
      audit({
        action: 'claude_addon.chosen',
        entityType: 'ai_addon_setting',
        entityId: schoolId,
        summary:
          `Chose ${body.tier} for the Claude add-on` +
          (cap === null ? ', with no monthly cap' : `, capped at US$${cap.toFixed(2)} a month`),
        before: before
          ? { tier: before.claude_tier, monthlyCapUsd: money(before.monthly_cap_usd) }
          : null,
        after: { tier: body.tier, monthlyCapUsd: cap },
      });
    });
    return this.mine();
  }

  // ----------------------------------------------------------- the platform

  /**
   * How much Claude every school has used, for the platform's usage page
   * (owner, 2026-11-01). The last `days` days ending today, India time, and
   * the same number of days before them for comparison.
   *
   * Read school by school in each school's own tenant - the way forSchool
   * reads one - because proposals live there under the tenant policy and the
   * platform holds no function that reaches across them. Counts and sums
   * only: no payload, no evidence, nothing a teacher wrote.
   */
  async usage(window: { from: string; to: string }): Promise<ClaudeUsage> {
    const roster = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ id: string; slug: string; name: string }>(
        'SELECT id, slug, name FROM app_platform_school_roster() ORDER BY name',
      );
      return rows;
    });
    const { from, to } = window;
    const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
    const previousFrom = addDays(from, -days);

    const schools: UsageSchool[] = [];
    const daily = new Map<string, UsageDay>();
    for (let i = 0; i < days; i += 1) {
      const day = addDays(from, i);
      daily.set(day, { day, proposals: 0, accepted: 0, rejected: 0, costUsd: 0, inputTokens: 0, outputTokens: 0 });
    }
    const byKind = new Map<string, UsageSlice>();
    const byModel = new Map<string, UsageSlice>();
    const totals = {
      proposals: 0,
      accepted: 0,
      rejected: 0,
      pending: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      previousProposals: 0,
      previousCostUsd: 0,
      schoolsOn: 0,
      schoolsUsing: 0,
    };

    for (const school of roster) {
      const read = await this.db.withTenant(school.id, async (client) => {
        const addon = await readAddon(client);
        const { rows } = await client.query<UsageRow>(
          `SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date::text AS day, kind, model, status,
                  count(*)::int AS n,
                  coalesce(sum(input_tokens), 0)::bigint AS tokens_in,
                  coalesce(sum(output_tokens), 0)::bigint AS tokens_out,
                  coalesce(sum(cost_usd), 0)::numeric AS cost,
                  max(created_at) AS last_at
             FROM ai_proposal
            WHERE tenant_id = app_current_tenant_id()
              AND (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date
            GROUP BY 1, 2, 3, 4`,
          [previousFrom, to],
        );
        return { addon, rows };
      });

      const mine: UsageSchool = {
        id: school.id,
        name: school.name,
        slug: school.slug,
        enabled: read.addon.enabled,
        tier: read.addon.tier,
        monthlyCapUsd: read.addon.monthlyCapUsd,
        spentThisMonthUsd: read.addon.spentThisMonthUsd,
        capReached: read.addon.capReached,
        proposals: 0,
        accepted: 0,
        rejected: 0,
        costUsd: 0,
        lastUsedAt: null,
      };
      if (read.addon.enabled) totals.schoolsOn += 1;

      for (const row of read.rows) {
        const cost = Number(row.cost);
        if (row.day < from) {
          totals.previousProposals += row.n;
          totals.previousCostUsd += cost;
          continue;
        }
        const accepted = row.status === 'accepted' ? row.n : 0;
        const rejected = row.status === 'rejected' ? row.n : 0;
        const tokensIn = Number(row.tokens_in);
        const tokensOut = Number(row.tokens_out);
        totals.proposals += row.n;
        totals.accepted += accepted;
        totals.rejected += rejected;
        if (row.status === 'proposed') totals.pending += row.n;
        totals.inputTokens += tokensIn;
        totals.outputTokens += tokensOut;
        totals.costUsd += cost;
        mine.proposals += row.n;
        mine.accepted += accepted;
        mine.rejected += rejected;
        mine.costUsd += cost;
        const last = row.last_at.toISOString();
        if (!mine.lastUsedAt || last > mine.lastUsedAt) mine.lastUsedAt = last;
        const day = daily.get(row.day);
        if (day) {
          day.proposals += row.n;
          day.accepted += accepted;
          day.rejected += rejected;
          day.costUsd += cost;
          day.inputTokens += tokensIn;
          day.outputTokens += tokensOut;
        }
        for (const [map, key] of [
          [byKind, row.kind],
          [byModel, row.model],
        ] as const) {
          const slice = map.get(key) ?? {
            key,
            proposals: 0,
            accepted: 0,
            rejected: 0,
            inputTokens: 0,
            outputTokens: 0,
            costUsd: 0,
          };
          slice.proposals += row.n;
          slice.accepted += accepted;
          slice.rejected += rejected;
          slice.inputTokens += tokensIn;
          slice.outputTokens += tokensOut;
          slice.costUsd += cost;
          map.set(key, slice);
        }
      }
      if (mine.proposals > 0) totals.schoolsUsing += 1;
      mine.costUsd = cents(mine.costUsd);
      schools.push(mine);
    }

    const slices = (map: Map<string, UsageSlice>) =>
      [...map.values()].map((s) => ({ ...s, costUsd: cents(s.costUsd) })).sort((a, b) => b.costUsd - a.costUsd);
    return {
      days,
      from,
      to,
      totals: { ...totals, costUsd: cents(totals.costUsd), previousCostUsd: cents(totals.previousCostUsd) },
      daily: [...daily.values()].map((d) => ({ ...d, costUsd: cents(d.costUsd) })),
      byKind: slices(byKind),
      byModel: slices(byModel),
      schools: schools.sort((a, b) => b.costUsd - a.costUsd || a.name.localeCompare(b.name)),
    };
  }

  /** One school's add-on, for the platform. The same shape the school sees. */
  async forSchool(schoolId: string): Promise<ClaudeAddon> {
    return this.db.withTenant(schoolId, async (client) => {
      await requireSchool(client);
      return readAddon(client);
    });
  }

  /**
   * Switches a school's add-on on or off from a moment.
   *
   * One transaction in the school's tenant: the lock that makes two
   * operators' switches for one school take turns, the checks, the row and
   * the audit event. Refused, in order: a moment in the past or more than a
   * year ahead (422), a school that is not one (404), a switch that changes
   * nothing at that moment (409), and a moment already taken (409).
   *
   * Switching off mid-month stops paid work from that moment: the gateway
   * reads the switch before every call. What was already spent this month
   * stays recorded on the proposals that spent it.
   */
  async switchFor(schoolId: string, body: SwitchClaudeAddon): Promise<ClaudeAddon> {
    const me = caller(' (platform)');
    const requested = body.effectiveFrom === undefined ? null : new Date(body.effectiveFrom);
    if (requested && Number.isNaN(requested.getTime())) {
      throw new UnprocessableEntityException('effectiveFrom is not a time.');
    }
    if (requested && requested.getTime() < Date.now() - GRACE_MS) {
      throw new UnprocessableEntityException('A switch cannot take effect in the past. Leave effectiveFrom out for now.');
    }
    if (requested && requested.getTime() > Date.now() + HORIZON_DAYS * 86_400_000) {
      throw new UnprocessableEntityException('A switch takes effect within a year.');
    }
    const reason = body.reason.trim();
    if (!reason) throw new UnprocessableEntityException('Say why: a switch is a billing act.');

    await this.db
      .mutateAsTenant(
        { tenantId: schoolId, actorLabel: me.label, requestId: currentRequestId() },
        async (client, audit) => {
          const school = await requireSchool(client);
          await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`claude_addon:${schoolId}`]);

          // clock_timestamp, not now(): taken after the lock, so a switch that
          // queued behind another sees it as already in force.
          const { rows: when } = await client.query<{ at: Date }>(
            'SELECT coalesce($1::timestamptz, clock_timestamp()) AS at',
            [requested],
          );
          const at = when[0]!.at;

          const { rows: current } = await client.query<{ enabled: boolean }>(
            `SELECT enabled FROM ai_addon_switch
              WHERE tenant_id = app_current_tenant_id() AND effective_from <= $1
              ORDER BY effective_from DESC LIMIT 1`,
            [at],
          );
          const wasOn = current[0]?.enabled ?? false;
          if (wasOn === body.enabled) {
            throw new ConflictException({
              statusCode: 409,
              error: 'Conflict',
              code: 'addon_unchanged',
              message: `The Claude add-on is already ${wasOn ? 'on' : 'off'} for ${school} at that moment.`,
            });
          }

          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO ai_addon_switch
               (tenant_id, enabled, effective_from, reason, switched_by, switched_by_label)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
             RETURNING id`,
            [body.enabled, at, reason, me.userId, me.label],
          );
          const made = rows[0];
          if (!made) throw new ConflictException('The switch could not be recorded.');

          audit({
            action: body.enabled ? 'claude_addon.switched_on' : 'claude_addon.switched_off',
            entityType: 'ai_addon_switch',
            entityId: made.id,
            summary: `Switched the Claude add-on ${body.enabled ? 'on' : 'off'} for ${school} from ${at.toISOString()}`,
            reason,
            before: { enabled: wasOn },
            after: { enabled: body.enabled, effectiveFrom: at.toISOString() },
          });
        },
      )
      .catch((error: unknown) => {
        if ((error as { constraint?: string }).constraint === 'ai_addon_switch_one_per_moment') {
          throw new ConflictException('Another switch already takes effect for this school at that moment.');
        }
        throw error;
      });

    return this.forSchool(schoolId);
  }
}

// ------------------------------------------------------------------- reads

async function readAddon(client: PoolClient): Promise<ClaudeAddon> {
  const { rows: who } = await client.query<{ id: string }>('SELECT app_current_tenant_id() AS id');
  const schoolId = who[0]!.id;

  const { rows: switches } = await client.query<SwitchRow>(
    `SELECT id, enabled, effective_from, reason, switched_by_label, effective_from <= now() AS in_force
       FROM ai_addon_switch
      WHERE tenant_id = app_current_tenant_id()
      ORDER BY effective_from DESC`,
  );
  const inForce = switches.find((s) => s.in_force);
  const next = [...switches].reverse().find((s) => !s.in_force);

  const setting = await readSetting(client);
  const tier = setting?.claude_tier ?? DEFAULT_TIER;
  const cap = money(setting?.monthly_cap_usd ?? null);

  const { rows: spend } = await client.query<{ spent: string; month_start: Date }>(
    `SELECT coalesce(sum(p.cost_usd), 0) AS spent, app_billing_month_start() AS month_start
       FROM ai_proposal p
      WHERE p.tenant_id = app_current_tenant_id()
        AND p.cost_usd IS NOT NULL
        AND p.created_at >= app_billing_month_start()`,
  );
  const spent = Number(spend[0]?.spent ?? 0);

  return {
    schoolId,
    enabled: inForce?.enabled ?? false,
    since: inForce ? inForce.effective_from.toISOString() : null,
    scheduled: next ? { enabled: next.enabled, effectiveFrom: next.effective_from.toISOString() } : null,
    tier,
    tierChosen: setting?.claude_tier != null,
    model: tier === 'auto' ? null : TIER_MODELS[tier],
    monthlyCapUsd: cap,
    spentThisMonthUsd: Math.round(spent * 1_000_000) / 1_000_000,
    monthStartsAt: spend[0]!.month_start.toISOString(),
    capReached: cap !== null && spent >= cap,
    switches: switches.map(toSwitch),
    tiers: TIERS,
  };
}

async function readSetting(client: PoolClient): Promise<SettingRow | undefined> {
  const { rows } = await client.query<SettingRow>(
    'SELECT claude_tier, monthly_cap_usd FROM ai_addon_setting WHERE tenant_id = app_current_tenant_id()',
  );
  return rows[0];
}

/** The school's name, or 404 when the tenant is not a school (or does not exist: the same answer). */
async function requireSchool(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ name: string; kind: string }>(
    'SELECT name, kind FROM tenant WHERE id = app_current_tenant_id()',
  );
  const school = rows[0];
  if (!school || school.kind !== 'school') throw new NotFoundException('No such school.');
  return school.name;
}

function toSwitch(row: SwitchRow): AddonSwitch {
  return {
    id: row.id,
    enabled: row.enabled,
    effectiveFrom: row.effective_from.toISOString(),
    reason: row.reason,
    switchedBy: row.switched_by_label,
    inForce: row.in_force,
  };
}

const money = (value: string | null): number | null => (value === null ? null : Number(value));

interface UsageRow {
  day: string;
  kind: string;
  model: string;
  status: string;
  n: number;
  tokens_in: string;
  tokens_out: string;
  cost: string;
  last_at: Date;
}

/** Dollars to four places: a proposal costs fractions of a cent, a month does not. */
const cents = (usd: number): number => Math.round(usd * 10_000) / 10_000;

/** A YYYY-MM-DD day plus some days. */
function addDays(day: string, n: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}

/** The last `days` days ending today in India. */
export function usageWindow(days: number, now: Date = new Date()): { from: string; to: string } {
  const to = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  return { from: addDays(to, -(days - 1)), to };
}

function caller(suffix = ''): { userId: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { userId: context.userId, label: `${context.actorLabel ?? 'Someone'}${suffix}` };
}
