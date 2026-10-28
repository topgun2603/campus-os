import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { TokensService } from '../auth/tokens.service';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { ACTING_AS_DEFAULT_MINUTES } from './impersonation.dto';
import type { ActingAsEnded, ActingAsSession, ImpersonationPolicy, StartActingAs } from './impersonation.dto';

interface Operator {
  id: string;
  label: string;
}

interface Target {
  id: string;
  full_name: string;
  status: string;
}

interface LiveGrant {
  id: string;
  target_user_id: string | null;
  read_only: boolean;
  reason: string;
  expires_at: Date;
}

/**
 * Acting as one user of a school (S4-PLT-03, ADR-0021).
 *
 * The support session's own row (impersonation_grant) with a user in it,
 * and so its own liveness check on every request, its own end, and its own
 * place in the school's list. What differs is whose authority the session
 * carries: the user's, through their own grants - not the whole school.
 *
 * In order, and every refusal before anything is written:
 *   the platform tenant is not a school, and its people are never acted as;
 *   the school must exist and must not have switched acting-as off;
 *   the user must be the school's, active, and hold a live role;
 *   one session per operator per school - a second is ended first, never
 *   stacked, and none can be started from inside another (the platform
 *   guards refuse an impersonated caller, and so does PermissionGuard).
 * Then, in ONE transaction in the school, the grant and the audit event
 * naming both people, and only after it commits a token.
 */
@Injectable()
export class ImpersonationService {
  private readonly logger = new Logger(ImpersonationService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokensService,
    private readonly auth: AuthService,
  ) {}

  async start(operator: Operator, schoolId: string, body: StartActingAs): Promise<ActingAsSession> {
    const reason = body.reason.trim();
    if (reason.length < 8) throw new BadRequestException('A reason is a sentence, not a word.');
    if (Boolean(body.userId) === Boolean(body.login)) {
      throw new BadRequestException('Name the user once: either userId or login.');
    }
    const minutes = body.minutes ?? ACTING_AS_DEFAULT_MINUTES;

    if (schoolId === (await this.db.platformTenantId())) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'platform_user',
        message: 'A platform user cannot be impersonated.',
      });
    }
    const school = (await this.db.listSchools()).find((s) => s.id === schoolId);
    if (!school) throw new NotFoundException('No such school.');

    const found = await this.db.withTenant(schoolId, async (client) => {
      const policy = await client.query<{ impersonation_allowed: boolean }>(
        'SELECT impersonation_allowed FROM tenant',
      );
      const login = body.login?.trim() ?? null;
      const { rows: users } = await client.query<Target>(
        `SELECT id, full_name, status FROM app_user
          WHERE ($1::uuid IS NOT NULL AND id = $1::uuid)
             OR ($2::text IS NOT NULL AND (email = lower($2) OR phone = $2))
          LIMIT 2`,
        [body.userId ?? null, login],
      );
      const target = users.length === 1 ? users[0] : undefined;
      const grants = target ? await this.auth.grantsFor(client, target.id) : { roles: [], branches: [] };
      const family = target
        ? await client.query<{ family: boolean }>(
            `SELECT coalesce(bool_or(coalesce((g.scope ->> 'own_children')::boolean, false)
                                  OR coalesce((g.scope ->> 'own_record')::boolean, false)), false) AS family
               FROM role_grant g
              WHERE g.user_id = $1
                AND g.valid_from <= now()
                AND (g.valid_until IS NULL OR g.valid_until > now())`,
            [target.id],
          )
        : null;
      const { rows: live } = await client.query<LiveGrant>(
        `SELECT id, target_user_id, read_only, reason, expires_at FROM impersonation_grant
          WHERE operator_user_id = $1 AND ended_at IS NULL AND expires_at > now()`,
        [operator.id],
      );
      return {
        allowed: policy.rows[0]?.impersonation_allowed ?? false,
        target,
        grants,
        readOnly: family?.rows[0]?.family ?? false,
        live,
      };
    });

    if (!found.allowed) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'school_refuses',
        message: 'This school has switched off acting as its users. Use a support session, or ask the school.',
      });
    }
    // Not found and two matches are one answer: the operator names somebody
    // precisely or not at all.
    const target = found.target;
    if (!target) throw new NotFoundException('No such user at that school.');
    if (target.status === 'disabled') throw new UnprocessableEntityException('That account is disabled.');
    if (found.grants.roles.length === 0) {
      throw new UnprocessableEntityException('That user holds no role at this school; there is nothing to act as.');
    }

    const same = found.live.find((g) => g.target_user_id === target.id);
    if (!same && found.live.length > 0) {
      throw new ConflictException('You already have a session open in this school. End it before starting another.');
    }

    const grant =
      same ??
      (await this.db.mutateAsTenant(
        {
          tenantId: schoolId,
          userId: target.id,
          actorLabel: target.full_name,
          actorRole: found.grants.roles.join(','),
          ip: currentContext()?.ip,
          requestId: currentRequestId(),
          impersonatedBy: { userId: operator.id, label: operator.label },
        },
        async (client, audit) => {
          const { rows } = await client.query<LiveGrant>(
            `INSERT INTO impersonation_grant
               (tenant_id, operator_user_id, operator_label, reason, expires_at,
                target_user_id, target_label, read_only)
             VALUES (app_current_tenant_id(), $1, $2, $3, now() + ($4 || ' minutes')::interval, $5, $6, $7)
             RETURNING id, target_user_id, read_only, reason, expires_at`,
            [operator.id, operator.label, reason, String(minutes), target.id, target.full_name, found.readOnly],
          );
          const created = rows[0];
          if (!created) throw new ConflictException('The session could not be recorded.');
          audit({
            action: 'support.acting_as_started',
            entityType: 'impersonation_grant',
            entityId: created.id,
            reason,
            summary:
              `${operator.label} began acting as ${target.full_name} for ${minutes} minutes` +
              (found.readOnly ? ', read-only' : ''),
            after: {
              userId: target.id,
              minutes,
              readOnly: found.readOnly,
              expiresAt: created.expires_at.toISOString(),
            },
          });
          return created;
        },
      ));

    this.logger.log(`${operator.label} acting as ${target.id} in ${schoolId}: ${reason}`);

    const accessToken = await this.tokens.signAccessToken({
      sub: target.id,
      tid: schoolId,
      sid: grant.id,
      name: target.full_name,
      branches: found.grants.branches,
      roles: found.grants.roles,
      imp: { by: operator.id, label: operator.label, grant: grant.id, mode: 'user' },
    });

    return {
      id: grant.id,
      schoolId,
      schoolName: school.name,
      userId: target.id,
      userName: target.full_name,
      readOnly: grant.read_only,
      accessToken,
      expiresIn: 15 * 60,
      expiresAt: grant.expires_at.toISOString(),
      reason: grant.reason,
    };
  }

  /** Ends this operator's acting-as session in that school, from the platform side. */
  async end(operator: Operator, schoolId: string, note: string | undefined): Promise<ActingAsEnded> {
    const school = (await this.db.listSchools()).find((s) => s.id === schoolId);
    if (!school) throw new NotFoundException('No such school.');
    return this.db.mutateAsTenant(
      {
        tenantId: schoolId,
        userId: operator.id,
        actorLabel: operator.label,
        ip: currentContext()?.ip,
        requestId: currentRequestId(),
        impersonatedBy: { userId: operator.id, label: operator.label },
      },
      async (client, audit) => {
        const { rows } = await client.query<{ id: string; target_label: string }>(
          `UPDATE impersonation_grant
              SET ended_at = now(), ended_reason = $2
            WHERE operator_user_id = $1 AND target_user_id IS NOT NULL
              AND ended_at IS NULL AND expires_at > now()
            RETURNING id, target_label`,
          [operator.id, note?.trim() || 'Ended by the operator.'],
        );
        audit({
          action: 'support.acting_as_ended',
          entityType: 'impersonation_grant',
          entityId: rows[0]?.id,
          summary: rows[0]
            ? `${operator.label} stopped acting as ${rows[0].target_label}`
            : `${operator.label} asked to stop acting as anybody; nothing was live`,
          after: { ended: rows.length, note: note ?? null },
        });
        return { ended: rows.length };
      },
    );
  }

  /** The school's own switch, read by the school. */
  async policy(): Promise<ImpersonationPolicy> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ impersonation_allowed: boolean }>(
        'SELECT impersonation_allowed FROM tenant',
      );
      return { allowed: rows[0]?.impersonation_allowed ?? true };
    });
  }

  /** And set by the school, in its own audit. */
  async setPolicy(allowed: boolean): Promise<ImpersonationPolicy> {
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ before: boolean }>(
        `UPDATE tenant t SET impersonation_allowed = $1
           FROM (SELECT impersonation_allowed AS before FROM tenant) b
          RETURNING b.before`,
        [allowed],
      );
      audit({
        action: 'support.impersonation_policy_set',
        entityType: 'tenant',
        entityId: currentContext()?.tenantId,
        summary: allowed
          ? 'The platform may act as this school’s users (logged)'
          : 'The platform may no longer act as this school’s users',
        before: { allowed: rows[0]?.before ?? null },
        after: { allowed },
      });
      return { allowed };
    });
  }
}
