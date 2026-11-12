import { randomBytes } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { hashPassword } from '../auth/password';
import { applyMatrix, readMatrix } from '../authz/matrix';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { DEFAULT_LISTS } from '../settings/lookup.defaults';
import { PlansService } from './plans.service';
import { TemplatesService } from './templates';
import type { CreateSchool, CreatedSchool, PlatformAuditEntry, SchoolProfile, SchoolState, SetSchoolStatus } from './schools.dto';

interface ProfileRow {
  id: string;
  slug: string;
  name: string;
  status: SchoolProfile['status'];
  created_at: Date;
  state_code: string | null;
  board: SchoolProfile['board'];
  city: string | null;
  trial_ends_at: Date | null;
  is_sandbox: boolean;
}

/**
 * The platform opens, reads, suspends and reopens schools (S4-PLT-10, 11, 12).
 *
 * Opening is three transactions, each audited where it happened:
 *
 * 1. In the platform tenant, migration 0213's door inserts the school's
 *    tenant row and nothing else, and the platform's trail says who opened it.
 * 2. In the platform tenant, the school is put on its package (ADR-0033):
 *    the plan change and the product holdings and switches it brings.
 * 3. In the new school's own tenant, as campus_os_app under its policies: the
 *    campus, the roles and the permission matrix every school starts from, the
 *    lookup lists, the principal's account, and the school's own audit event.
 *
 * (2) is skipped when the school is already on a plan and every write in (3)
 * is idempotent, so a failure part way leaves a school that a retry finishes
 * rather than a slug nobody can reuse.
 */
@Injectable()
export class SchoolsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly plans: PlansService,
    private readonly templates: TemplatesService,
  ) {}

  async open(body: CreateSchool): Promise<CreatedSchool> {
    const me = caller();
    const name = body.name.trim();
    const trialDays = body.trialDays ?? 30;
    // Every school is on a package (ADR-0033). A plan that cannot take it is
    // refused before anything is opened.
    await this.plans.assertAssignable(body.planId);

    const opened = await this.db
      .mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          'SELECT app_platform_open_school($1, $2, $3, $4, $5, $6) AS id',
          [body.slug, name, body.stateCode ?? null, body.board ?? null, body.city?.trim() || null, trialDays],
        );
        const id = rows[0]!.id;
        audit({
          action: 'school.opened',
          entityType: 'tenant',
          entityId: id,
          summary: `Opened ${name} (${body.slug})` + (trialDays > 0 ? ` with a ${trialDays}-day trial` : ''),
          after: { slug: body.slug, name, board: body.board ?? null, city: body.city ?? null, trialDays },
        });
        return id;
      })
      .catch(async (error: unknown) => {
        if ((error as { code?: string }).code !== '23505') throw error;
        // Opened before and never set up - the second transaction failed - is
        // finished now rather than leaving an address nobody can use.
        const unfinished = await this.unfinished(body.slug);
        if (unfinished) return unfinished;
        throw new ConflictException(`The address ${body.slug} is taken. Choose another.`);
      });

    // The package before anything inside the school: from its first moment
    // the school opens what its products open, and nothing it has not bought.
    // A school half-opened and retried is already on it.
    if ((await this.plans.planInForce(opened)) === null) {
      await this.plans.assign(opened, { planId: body.planId, reason: `Opened on this plan by ${me.label}` });
    }

    const password = body.adminEmail ? temporaryPassword() : null;
    await this.provision(opened, body, password, me.label);

    // The board's classes, subjects and scale, and the state's holidays
    // (S4-PLT-38), in the school's own trail. Only adds, so a retry of a
    // half-opened school does not double anything.
    if (body.board && body.applyTemplate !== false) {
      await this.templates.apply(opened, { board: body.board, ...(body.stateCode ? { stateCode: body.stateCode } : {}) }, me.label);
    }

    const profile = await this.profile(opened);
    return {
      id: opened,
      slug: profile.slug,
      name: profile.name,
      adminLogin: body.adminEmail?.toLowerCase() ?? body.adminPhone,
      temporaryPassword: password,
      trialEndsAt: profile.trialEndsAt,
    };
  }

  /** A school at this address with no campus yet: opened, never set up. */
  private async unfinished(slug: string): Promise<string | null> {
    const school = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ id: string }>('SELECT id FROM app_platform_school_roster() WHERE slug = $1', [slug]);
      return rows[0]?.id ?? null;
    });
    if (!school) return null;
    const campuses = await this.db.withTenant(school, async (client) =>
      Number((await client.query<{ n: string }>('SELECT count(*) AS n FROM branch')).rows[0]?.n ?? 0),
    );
    return campuses === 0 ? school : null;
  }

  /** Everything inside a newly opened school, in its own tenant. Idempotent. */
  private async provision(schoolId: string, body: CreateSchool, password: string | null, label: string): Promise<void> {
    await this.db.mutateAsTenant(
      { tenantId: schoolId, actorLabel: `${label} (platform)`, requestId: currentRequestId() },
      async (client, audit) => {
        const campus = body.campusName?.trim() || 'Main Campus';
        await client.query(
          `INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', $2)
           ON CONFLICT (tenant_id, code) DO NOTHING`,
          [schoolId, campus],
        );

        const matrix = readMatrix();
        for (const roleKey of matrix.roleKeys) {
          await client.query(
            `INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $3, true)
             ON CONFLICT (tenant_id, key) DO NOTHING`,
            [schoolId, roleKey, matrix.roleNames[roleKey] ?? roleKey],
          );
        }
        await applyMatrix(client, schoolId, matrix);
        await installLists(client, schoolId);

        const email = body.adminEmail?.toLowerCase() ?? null;
        const { rows: found } = await client.query<{ id: string }>(
          `SELECT id FROM app_user WHERE tenant_id = $1 AND (phone = $2 OR ($3::text IS NOT NULL AND email = $3))`,
          [schoolId, body.adminPhone, email],
        );
        let adminId = found[0]?.id;
        if (!adminId) {
          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO app_user (tenant_id, full_name, email, phone, status)
             VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
            [schoolId, body.adminName.trim(), email, body.adminPhone],
          );
          adminId = rows[0]!.id;
        }
        if (password) {
          await client.query(
            `INSERT INTO user_credential (user_id, tenant_id, password_hash) VALUES ($1, $2, $3)
             ON CONFLICT (user_id) DO UPDATE SET password_hash = excluded.password_hash`,
            [adminId, schoolId, await hashPassword(password)],
          );
        }
        await client.query(
          `INSERT INTO role_grant (tenant_id, user_id, role_id)
           SELECT $1, $2, r.id FROM role r WHERE r.tenant_id = $1 AND r.key = 'principal'
           ON CONFLICT DO NOTHING`,
          [schoolId, adminId],
        );

        audit({
          action: 'school.provisioned',
          entityType: 'tenant',
          entityId: schoolId,
          summary: `Set up by the platform: ${campus}, the standard roles, and ${body.adminName.trim()} as principal`,
          after: { campus, roles: matrix.roleKeys, principal: body.adminName.trim() },
        });
      },
    );
  }

  /**
   * What the platform did over the last `days` days (S4-PLT-14): its own
   * trail - plans, openings, suspensions, roles, sign-ins - and, from each
   * school's trail, what a platform operator did there: a Claude switch, an
   * act-as session, a suspension recorded on the school's side. Token
   * refreshes are left out; they are every half hour and say nothing.
   */
  async trail(window: { since: Date; until: Date }, withSignIns: boolean): Promise<PlatformAuditEntry[]> {
    const { since, until } = window;
    const schools = await this.states();
    const names = new Map(schools.map((s) => [s.id, s.name]));
    const read = (client: PoolClient, where: string) =>
      client.query<{
        id: string;
        occurred_at: Date;
        action: string;
        summary: string | null;
        reason: string | null;
        actor_label: string | null;
        entity_type: string;
        entity_id: string | null;
        impersonated_by_label: string | null;
      }>(
        `SELECT id, occurred_at, action, summary, reason, actor_label, entity_type, entity_id, impersonated_by_label
           FROM audit_event
          WHERE occurred_at >= $1 AND occurred_at < $2 AND ${where}
          ORDER BY occurred_at DESC
          LIMIT 500`,
        [since, until],
      );
    const out: PlatformAuditEntry[] = [];
    const own = await this.db.withCurrentTenant((client) =>
      read(client, withSignIns ? "action <> 'auth.refreshed'" : "action NOT LIKE 'auth.%'"),
    );
    for (const r of own.rows) {
      const school = r.entity_type === 'tenant' && r.entity_id && names.has(r.entity_id) ? r.entity_id : null;
      out.push({
        id: r.id,
        at: r.occurred_at.toISOString(),
        action: r.action,
        summary: r.summary ?? r.action,
        reason: r.reason,
        actor: r.actor_label ?? 'Someone',
        trail: 'platform',
        schoolId: school,
        schoolName: school ? (names.get(school) ?? null) : null,
      });
    }
    for (const school of schools) {
      const theirs = await this.db.withTenant(school.id, (client) =>
        read(client, "(actor_label LIKE '% (platform)' OR impersonated_by_label IS NOT NULL) AND action <> 'auth.refreshed'"),
      );
      for (const r of theirs.rows) {
        out.push({
          id: r.id,
          at: r.occurred_at.toISOString(),
          action: r.action,
          summary: r.summary ?? r.action,
          reason: r.reason,
          actor: r.impersonated_by_label ? `${r.impersonated_by_label} as ${r.actor_label ?? 'a user'}` : (r.actor_label ?? 'Someone'),
          trail: 'school',
          schoolId: school.id,
          schoolName: school.name,
        });
      }
    }
    return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 500);
  }

  /**
   * A school's full export is about to stream (S4-PLT-12): recorded first,
   * in the platform's trail and the school's own, so an export cut off half
   * way is still on record.
   */
  async exportStarted(schoolId: string): Promise<{ slug: string; label: string }> {
    const me = caller();
    const school = await this.profile(schoolId);
    await this.db.mutate(async (_client, audit) => {
      audit({
        action: 'school.exported',
        entityType: 'tenant',
        entityId: schoolId,
        summary: `Started a full export of ${school.name}`,
      });
    });
    await this.db.mutateAsTenant(
      { tenantId: schoolId, actorLabel: `${me.label} (platform)`, requestId: currentRequestId() },
      async (_client, audit) => {
        audit({
          action: 'tenant.exported',
          entityType: 'tenant',
          entityId: schoolId,
          summary: 'The platform started a full export of this school',
        });
      },
    );
    return { slug: school.slug, label: `${me.label} (platform)` };
  }

  /** Every school's status and trial, for the platform home. */
  async states(): Promise<SchoolState[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        id: string;
        name: string;
        status: SchoolState['status'];
        created_at: Date;
        trial_ends_at: Date | null;
      }>('SELECT * FROM app_platform_school_states()');
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        status: r.status,
        createdAt: r.created_at.toISOString(),
        trialEndsAt: r.trial_ends_at?.toISOString() ?? null,
      }));
    });
  }

  /** One school, for the platform's school page. Its tenant row and counts; nobody's details but its principals'. */
  async profile(schoolId: string): Promise<SchoolProfile> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<ProfileRow>('SELECT * FROM app_platform_school_profile($1)', [schoolId]);
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such school.');

    const inside = await this.db.withTenant(schoolId, async (client) => {
      const count = async (sql: string) => Number((await client.query<{ n: string }>(sql)).rows[0]?.n ?? 0);
      const counts = {
        students: await count("SELECT count(*) AS n FROM student WHERE status = 'enrolled'"),
        staff: await count('SELECT count(*) AS n FROM staff'),
        users: await count("SELECT count(*) AS n FROM app_user WHERE status <> 'disabled'"),
        campuses: await count('SELECT count(*) AS n FROM branch'),
        classes: await count('SELECT count(*) AS n FROM class'),
      };
      const { rows: admins } = await client.query<{ full_name: string; email: string | null; phone: string | null }>(
        `SELECT DISTINCT u.full_name, u.email, u.phone
           FROM role_grant g JOIN role r ON r.id = g.role_id JOIN app_user u ON u.id = g.user_id
          WHERE r.key = 'principal' AND u.status <> 'disabled'
          ORDER BY u.full_name`,
      );
      const { rows: last } = await client.query<{ at: Date | null }>('SELECT max(occurred_at) AS at FROM audit_event');
      return { counts, admins, lastAt: last[0]?.at ?? null };
    });

    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      status: row.status,
      createdAt: row.created_at.toISOString(),
      board: row.board,
      city: row.city,
      stateCode: row.state_code,
      trialEndsAt: row.trial_ends_at?.toISOString() ?? null,
      isSandbox: row.is_sandbox,
      counts: inside.counts,
      admins: inside.admins.map((a) => ({ name: a.full_name, email: a.email, phone: a.phone })),
      lastActivityAt: inside.lastAt?.toISOString() ?? null,
    };
  }

  /**
   * Suspends or reopens a school. Suspended, nobody can sign in to it from
   * that moment (the tenant no longer resolves); what is in it is untouched.
   * Audited twice: in the platform's trail and in the school's own.
   */
  async setStatus(schoolId: string, body: SetSchoolStatus): Promise<SchoolProfile> {
    const me = caller();
    const reason = body.reason.trim();
    const was = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ was: string | null }>('SELECT app_platform_set_school_status($1, $2) AS was', [
        schoolId,
        body.status,
      ]);
      const before = rows[0]?.was ?? null;
      if (before === null) throw new NotFoundException('No such school.');
      if (before === body.status) {
        throw new ConflictException(`The school is already ${body.status}.`);
      }
      audit({
        action: body.status === 'suspended' ? 'school.suspended' : 'school.reopened',
        entityType: 'tenant',
        entityId: schoolId,
        summary: `${body.status === 'suspended' ? 'Suspended' : 'Reopened'} the school`,
        reason,
        before: { status: before },
        after: { status: body.status },
      });
      return before;
    });
    await this.db.mutateAsTenant(
      { tenantId: schoolId, actorLabel: `${me.label} (platform)`, requestId: currentRequestId() },
      async (_client, audit) => {
        audit({
          action: body.status === 'suspended' ? 'school.suspended' : 'school.reopened',
          entityType: 'tenant',
          entityId: schoolId,
          summary:
            body.status === 'suspended'
              ? 'The platform suspended this school: nobody can sign in until it is reopened'
              : 'The platform reopened this school',
          reason,
          before: { status: was },
          after: { status: body.status },
        });
      },
    );
    return this.profile(schoolId);
  }
}

async function installLists(client: PoolClient, tenantId: string): Promise<void> {
  for (const list of DEFAULT_LISTS) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO lookup_list (tenant_id, key, name, description, system)
       VALUES ($1, $2, $3, $4, true)
       ON CONFLICT (tenant_id, key) DO NOTHING
       RETURNING id`,
      [tenantId, list.key, list.name, list.description],
    );
    const id = rows[0]?.id;
    if (!id) continue;
    for (const [ordinal, option] of list.options.entries()) {
      await client.query(
        `INSERT INTO lookup_option (tenant_id, list_id, value, label, ordinal)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, list_id, value) DO NOTHING`,
        [tenantId, id, option.value, option.label, ordinal],
      );
    }
  }
}

/** Twelve characters a person can read aloud: no 0/O, 1/l/I. */
export function temporaryPassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(12);
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

function caller(): { userId: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { userId: context.userId, label: context.actorLabel ?? 'Someone' };
}
