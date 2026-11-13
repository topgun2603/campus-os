import { Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import type { DatabaseService } from '../database/database.service';
import { currentRequestId } from '../observability/request-context';

/**
 * Telling the other side of a support ticket that something happened
 * (S4-API-76).
 *
 * The desk wrote tickets and messages and told nobody: a school raised a
 * ticket and the platform had to be looking at the queue to see it, and an
 * operator's answer sat unread until the school happened to open Support.
 * A notice is a user_notice row (0097) the console's bell reads.
 *
 * The school's half is written in the ticket's own transaction, because both
 * live in the school's tenant: an answer and the notice of it land together
 * or not at all. The platform's half lives in the platform tenant, so it is
 * its own transaction after the school's has committed. A failure there is
 * logged and swallowed: the ticket is saved, and refusing the school's request
 * because a bell could not be rung would lose the thing the bell is about.
 */

export const SUPPORT_NOTICE_ABOUT = 'support_ticket';

export interface SupportNotice {
  readonly kind: string;
  readonly title: string;
  readonly body: string;
  readonly ticketId: string;
}

/** A message body cut for a notice: the first line or so, never the whole essay. */
export function excerpt(text: string, max = 180): string {
  const flat = text.trim().replace(/\s+/g, ' ');
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * The school's side: whoever raised the ticket, and anybody else at the
 * school who has written on it, less the person acting. Written in the
 * caller's transaction, which must be in the ticket's tenant.
 */
export async function noticeSchool(
  client: PoolClient,
  audit: AuditRecorder,
  notice: SupportNotice,
  exceptUserId?: string,
): Promise<number> {
  const { rowCount } = await client.query(
    `INSERT INTO user_notice (tenant_id, branch_id, user_id, kind, title, body, about_type, about_id)
     SELECT app_current_tenant_id(),
            (SELECT b.id FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1),
            u.id, $2, $3, $4, $5, $1
       FROM app_user u
      WHERE u.status <> 'disabled'
        AND u.id IS DISTINCT FROM $6::uuid
        AND u.id IN (
              SELECT t.raised_by FROM support_ticket t WHERE t.id = $1
              UNION
              SELECT m.author_id FROM support_message m
               WHERE m.ticket_id = $1 AND m.side = 'school' AND m.author_id IS NOT NULL
            )`,
    [notice.ticketId, notice.kind, notice.title, notice.body, SUPPORT_NOTICE_ABOUT, exceptUserId ?? null],
  );
  const sent = rowCount ?? 0;
  if (sent > 0) {
    audit({
      action: 'support.school_notified',
      entityType: SUPPORT_NOTICE_ABOUT,
      entityId: notice.ticketId,
      summary: `Told the school: ${notice.title}`,
      after: { kind: notice.kind, recipients: sent },
    });
  }
  return sent;
}

/**
 * The platform's side: the operator the ticket is assigned to, or - when
 * nobody has it yet - everybody who may work the desk. Never the person
 * acting. Its own transaction in the platform tenant; never throws.
 */
export async function noticeDesk(
  db: DatabaseService,
  notice: SupportNotice & { readonly assignedTo: string | null; readonly exceptUserId?: string | undefined },
  logger: Logger,
): Promise<number> {
  try {
    const platform = await db.platformTenantId();
    if (!platform) return 0;
    return await db.mutateAsTenant(
      { tenantId: platform, actorLabel: 'System: support desk', requestId: currentRequestId() },
      async (client, audit) => {
        const { rowCount } = await client.query(
          `INSERT INTO user_notice (tenant_id, branch_id, user_id, kind, title, body, about_type, about_id)
           SELECT app_current_tenant_id(),
                  (SELECT b.id FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1),
                  u.id, $2, $3, $4, $5, $1
             FROM app_user u
            WHERE u.status <> 'disabled'
              AND u.id IS DISTINCT FROM $7::uuid
              AND CASE
                    WHEN $6::uuid IS NOT NULL THEN u.id = $6::uuid
                    ELSE EXISTS (
                      SELECT 1 FROM role_grant g
                        JOIN role_permission p ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
                       WHERE g.user_id = u.id
                         AND g.valid_from <= now() AND (g.valid_until IS NULL OR g.valid_until > now())
                         AND p.module = 'platform_support' AND p.level IN ('W', 'A'))
                  END`,
          [
            notice.ticketId,
            notice.kind,
            notice.title,
            notice.body,
            SUPPORT_NOTICE_ABOUT,
            notice.assignedTo,
            notice.exceptUserId ?? null,
          ],
        );
        const sent = rowCount ?? 0;
        // Recorded even when nobody was there to tell: a ticket the desk was
        // never told about is exactly what somebody will come looking for.
        audit({
          action: 'support.desk_notified',
          entityType: SUPPORT_NOTICE_ABOUT,
          entityId: notice.ticketId,
          summary: `Told the support desk: ${notice.title}`,
          after: { kind: notice.kind, recipients: sent },
        });
        return sent;
      },
    );
  } catch (error) {
    logger.error(`Support desk notice for ticket ${notice.ticketId} was not written: ${String(error)}`);
    return 0;
  }
}
