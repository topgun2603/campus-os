import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { TokensService } from '../auth/tokens.service';
import type { CloseSession, OpenSchool, School, SessionRecord, SupportSession } from './platform.dto';

/** The handoff's figure, and the most this will issue. */
const DEFAULT_MINUTES = 60;
const MAX_MINUTES = 90;

/**
 * Support's way into a school.
 *
 * Three things happen here and the order matters: the grant is written
 * in the school's own tenant, the school's audit trail records that it
 * was opened, and only then is a token minted. If any of that fails
 * there is no token, and a token that exists is a token some school
 * can see the reason for.
 *
 * Nothing in this file reads a student, an invoice or a payment. It
 * opens a door; the console on the other side is the school's own, and
 * every rule it enforces is the school's own.
 */
@Injectable()
export class PlatformService {
  private readonly logger = new Logger(PlatformService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokensService,
  ) {}

  /**
   * Every school on this deployment.
   *
   * Through `app_list_schools()`, which is the third and last function
   * in this system that crosses tenants. What it returns is a name, a
   * slug and a date - support cannot choose a school to open without
   * seeing the schools, and this is the least that makes that possible.
   */
  async schools(operatorId: string): Promise<School[]> {
    const rows = await this.db.listSchools();

    /*
     * Which of them this operator is already inside.
     *
     * One query per school, and that is honest at the size this is:
     * a deployment with a thousand schools needs a different answer,
     * and pretending otherwise now would mean a join across tenants
     * that row level security is there to prevent.
     */
    const open = await Promise.all(
      rows.map(async (school) => (await this.liveGrant(school.id, operatorId)) !== null),
    );

    return rows.map((school, i) => ({
      id: school.id,
      slug: school.slug,
      name: school.name,
      createdAt: school.createdAt.toISOString(),
      open: open[i] ?? false,
    }));
  }

  /**
   * Opens a school, or re-enters one that is already open.
   *
   * A second call while a session is live does not start a second
   * session - it mints another token against the one that exists. That
   * is what makes the console's "my token expired" path safe: it asks
   * again, and the school sees one session rather than a new row every
   * fifteen minutes.
   */
  async open(
    operator: { id: string; label: string },
    schoolId: string,
    body: OpenSchool,
  ): Promise<SupportSession> {
    const school = (await this.db.listSchools()).find((s) => s.id === schoolId);
    if (!school) {
      // The same answer whether it is not a school or does not exist.
      // Distinguishing them turns this into a way to ask which ids are
      // real.
      throw new NotFoundException('No such school.');
    }

    const existing = await this.liveGrant(schoolId, operator.id);
    const grant = existing ?? (await this.grant(operator, schoolId, body));

    const accessToken = await this.tokens.signAccessToken({
      sub: operator.id,
      tid: schoolId,
      /*
       * The grant stands in for a session id.
       *
       * There is no `auth_session` row: the operator has no account in
       * this school and inventing one would put a person in a register
       * they are not in. The grant is what can be ended, which is what
       * a session id is for.
       */
      sid: grant.id,
      name: operator.label,
      // Every campus. A support session that could only see one branch
      // would be a support session that cannot find the problem.
      branches: '*',
      roles: ['platform_support'],
      imp: { by: operator.id, label: operator.label, grant: grant.id },
    });

    return {
      id: grant.id,
      schoolId,
      schoolName: school.name,
      accessToken,
      expiresIn: 15 * 60,
      expiresAt: grant.expiresAt.toISOString(),
      reason: grant.reason,
    };
  }

  /** Writes the grant and tells the school, in one transaction. */
  private async grant(
    operator: { id: string; label: string },
    schoolId: string,
    body: OpenSchool,
  ): Promise<{ id: string; expiresAt: Date; reason: string }> {
    const minutes = Math.min(body.minutes ?? DEFAULT_MINUTES, MAX_MINUTES);

    return this.db.mutateAsTenant(
      {
        tenantId: schoolId,
        actorLabel: operator.label,
        userId: operator.id,
        // On the opening event too, so a school filtering its trail by
        // "what did support do" finds the moment the door opened.
        impersonatedBy: { userId: operator.id, label: operator.label },
      },
      async (client, audit) => {
        const { rows } = await client.query<{ id: string; expires_at: Date }>(
          `INSERT INTO impersonation_grant
             (tenant_id, operator_user_id, operator_label, reason, expires_at)
           VALUES (app_current_tenant_id(), $1, $2, $3, now() + ($4 || ' minutes')::interval)
           RETURNING id, expires_at`,
          [operator.id, operator.label, body.reason, String(minutes)],
        );
        const created = rows[0];
        if (!created) throw new ForbiddenException('The session could not be opened.');

        audit({
          action: 'support.session_opened',
          entityType: 'impersonation_grant',
          entityId: created.id,
          summary: `${operator.label} opened this school for ${minutes} minutes`,
          reason: body.reason,
          after: { minutes, expiresAt: created.expires_at.toISOString() },
        });

        this.logger.log(`${operator.label} opened ${schoolId}: ${body.reason}`);
        return { id: created.id, expiresAt: created.expires_at, reason: body.reason };
      },
    );
  }

  /** Ends a session now, rather than waiting for it to expire. */
  async close(
    operator: { id: string; label: string },
    schoolId: string,
    body: CloseSession,
  ): Promise<void> {
    await this.db.mutateAsTenant(
      {
        tenantId: schoolId,
        actorLabel: operator.label,
        userId: operator.id,
        impersonatedBy: { userId: operator.id, label: operator.label },
      },
      async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `UPDATE impersonation_grant
              SET ended_at = now(), ended_reason = $2
            WHERE operator_user_id = $1 AND ended_at IS NULL
            RETURNING id`,
          [operator.id, body.note ?? 'Closed by the operator.'],
        );

        audit({
          action: 'support.session_closed',
          entityType: 'impersonation_grant',
          entityId: rows[0]?.id,
          summary: `${operator.label} closed their session`,
          after: { note: body.note ?? null, closed: rows.length },
        });
      },
    );
  }

  /**
   * What a school can see about support being in its data.
   *
   * Read with the school's own tenant context, by somebody in the
   * school, which is the point: this is not an operator's view of their
   * own history, it is a school's view of who has been in theirs.
   */
  async sessions(): Promise<SessionRecord[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        id: string;
        operator_label: string;
        reason: string;
        started_at: Date;
        expires_at: Date;
        ended_at: Date | null;
        ended_reason: string | null;
        live: boolean;
        target_label: string | null;
        read_only: boolean;
      }>(
        `SELECT id, operator_label, reason, started_at, expires_at, ended_at, ended_reason,
                (ended_at IS NULL AND expires_at > now()) AS live,
                target_label, read_only
           FROM impersonation_grant
          ORDER BY started_at DESC
          LIMIT 200`,
      );

      return rows.map((row) => ({
        id: row.id,
        operator: row.operator_label,
        reason: row.reason,
        startedAt: row.started_at.toISOString(),
        expiresAt: row.expires_at.toISOString(),
        endedAt: row.ended_at?.toISOString() ?? null,
        endedReason: row.ended_reason,
        live: row.live,
        actingAs: row.target_label,
        readOnly: row.read_only,
      }));
    });
  }

  /** The operator's live grant in this school, if there is one. */
  private async liveGrant(
    schoolId: string,
    operatorId: string,
  ): Promise<{ id: string; expiresAt: Date; reason: string } | null> {
    return this.db.withTenant(schoolId, async (client) => {
      const { rows } = await client.query<{ id: string; expires_at: Date; reason: string }>(
        `SELECT id, expires_at, reason
           FROM impersonation_grant
          WHERE operator_user_id = $1
            AND target_user_id IS NULL
            AND ended_at IS NULL
            AND expires_at > now()
          ORDER BY started_at DESC
          LIMIT 1`,
        [operatorId],
      );
      const row = rows[0];
      return row ? { id: row.id, expiresAt: row.expires_at, reason: row.reason } : null;
    });
  }
}
