import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PermissionService } from '../authz/permission.service';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import type { AuditRecorder } from '../database/audit';
import { FileStore, type ObjectStream } from '../storage/storage.service';
import { attachmentsOf, insertAttachments, openAttachment, storeImages, type UploadedImage } from './support-attachments';
import { excerpt, noticeDesk, noticeSchool } from './support-notices';
import type {
  AddSupportNote,
  ReopenSupportTicket,
  SavedReply,
  SaveReply,
  SetSupportPriority,
  AssignSupportTicket,
  CloseSupportTicket,
  PlatformSupportTicket,
  QueuedSupportTicket,
  SupportQueueCounts,
  RaiseSupportTicket,
  RateSupportTicket,
  ReplyToSupportTicket,
  SupportQueue,
  SupportTicket,
  SupportTicketList,
  SupportTicketMessage,
  TicketStatus,
  SupportTicketSummary,
} from './support.dto';

const ENTITY = 'support_ticket';

/** An image ready to stream. */
export interface AttachmentFile {
  object: ObjectStream;
  fileName: string;
  contentType: string;
}

interface TicketRow {
  id: string;
  number: number;
  subject: string;
  category: SupportTicketSummary['category'];
  priority: SupportTicketSummary['priority'];
  status: TicketStatus;
  raised_by_label: string;
  assigned_to: string | null;
  assigned_to_label: string | null;
  last_activity_at: Date;
  closed_at: Date | null;
  closed_by_label: string | null;
  created_at: Date;
  rating?: number | null;
  rating_comment?: string | null;
}

interface MessageRow {
  id: string;
  side: 'school' | 'operator';
  author_label: string;
  body: string;
  created_at: Date;
  internal: boolean;
}

interface QueueRow {
  id: string;
  school_id: string;
  school_name: string;
  school_slug: string;
  number: number;
  subject: string;
  category: SupportTicketSummary['category'];
  priority: SupportTicketSummary['priority'];
  status: TicketStatus;
  raised_by_label: string;
  assigned_to: string | null;
  assigned_to_label: string | null;
  last_activity_at: Date;
  created_at: Date;
}

const TICKET_COLUMNS =
  'id, number, subject, category, priority, status, raised_by_label, assigned_to, assigned_to_label, ' +
  'last_activity_at, closed_at, closed_by_label, created_at, rating, rating_comment';

/**
 * The support desk (S4-API-22).
 *
 * A ticket lives in the school's own tenant, under the ordinary tenant policy:
 * a school reads its own and zero rows of any other's, whatever this file does.
 * The platform's half opens a transaction in the school's tenant, as the Claude
 * add-on's switch does, and every change lands in that school's audit trail
 * under the operator's name, in the same transaction. The one view across
 * schools is app_platform_support_queue (0176), headers only.
 */
@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly files: FileStore,
  ) {}

  // ------------------------------------------------------------ the school

  async mine(): Promise<SupportTicketList> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<TicketRow>(
        `SELECT ${TICKET_COLUMNS} FROM support_ticket ORDER BY last_activity_at DESC, id`,
      );
      return { items: rows.map(toSummary) };
    });
  }

  async mineOne(ticketId: string): Promise<SupportTicket> {
    return this.db.withCurrentTenant((client) => readTicket(client, ticketId));
  }

  async raise(body: RaiseSupportTicket, uploads: readonly UploadedImage[] = []): Promise<SupportTicket> {
    const me = caller();
    const { stored, discard } = await storeImages(this.files, me.tenantId, randomUUID(), uploads);
    const { id, number, school } = await this.db.mutate(async (client, audit) => {
      // Two tickets raised at once take turns, so the numbers have no gap or twin.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('support_ticket:' || app_current_tenant_id()::text, 0))");
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO support_ticket
           (tenant_id, number, subject, category, priority, status, raised_by, raised_by_label)
         SELECT app_current_tenant_id(), coalesce(max(number), 0) + 1, $1, $2, $3, 'open', $4, $5
           FROM support_ticket
         RETURNING id`,
        [body.subject.trim(), body.category ?? 'other', body.priority ?? 'normal', me.userId, me.label],
      );
      const ticket = rows[0];
      if (!ticket) throw new ConflictException('The ticket could not be recorded.');
      const messageId = await insertMessage(client, ticket.id, 'school', me, body.body);
      audit({
        action: 'support.ticket_raised',
        entityType: ENTITY,
        entityId: ticket.id,
        summary: `Raised a support ticket: ${body.subject.trim()}`,
        after: { subject: body.subject.trim(), category: body.category ?? 'other', priority: body.priority ?? 'normal' },
      });
      const { rows: made } = await client.query<{ number: number; school: string }>(
        'SELECT t.number, n.name AS school FROM support_ticket t, tenant n WHERE t.id = $1 AND n.id = app_current_tenant_id()',
        [ticket.id],
      );
      await insertAttachments(client, audit, { id: ticket.id, number: made[0]?.number ?? 0 }, messageId, me, stored);
      return { id: ticket.id, number: made[0]?.number ?? 0, school: made[0]?.school ?? 'A school' };
    }).catch(async (error: unknown) => {
      await discard();
      throw error;
    });
    await noticeDesk(
      this.db,
      {
        kind: 'support_ticket_raised',
        title: `${school} raised #${number}: ${body.subject.trim()}`,
        body: excerpt(body.body),
        ticketId: id,
        assignedTo: null,
      },
      this.logger,
    );
    return this.mineOne(id);
  }

  async replyAsSchool(ticketId: string, body: ReplyToSupportTicket, uploads: readonly UploadedImage[] = []): Promise<SupportTicket> {
    const me = caller();
    const { stored, discard } = await storeImages(this.files, me.tenantId, ticketId, uploads);
    const { before, school } = await this.db.mutate(async (client, audit) => {
      const before = await lockTicket(client, ticketId);
      if (before.status === 'closed') throw closedConflict();
      const messageId = await insertMessage(client, ticketId, 'school', me, body.body);
      await insertAttachments(client, audit, before, messageId, me, stored);
      // The school has spoken: the ball is back with us.
      const status: TicketStatus = before.assigned_to ? 'in_progress' : 'open';
      await client.query('UPDATE support_ticket SET status = $2, last_activity_at = now() WHERE id = $1', [
        ticketId,
        status,
      ]);
      audit({
        action: 'support.ticket_replied',
        entityType: ENTITY,
        entityId: ticketId,
        summary: `Replied on support ticket #${before.number}`,
        before: { status: before.status },
        after: { status },
      });
      // Anybody else at the school following the ticket hears of it too.
      await noticeSchool(
        client,
        audit,
        { kind: 'support_school_replied', title: `${me.label} replied on #${before.number}: ${before.subject}`, body: excerpt(body.body), ticketId },
        me.userId,
      );
      return { before, school: await schoolName(client) };
    }).catch(async (error: unknown) => {
      await discard();
      throw error;
    });
    await noticeDesk(
      this.db,
      {
        kind: 'support_school_replied',
        title: `${school} replied on #${before.number}: ${before.subject}`,
        body: excerpt(body.body),
        ticketId,
        assignedTo: before.assigned_to,
      },
      this.logger,
    );
    return this.mineOne(ticketId);
  }

  /**
   * How the school found the help, once (S4-PLT-33). Only a closed ticket is
   * rated - a rating of help still being given measures nothing - and only
   * once, so a number in the support report is the school's first judgement.
   */
  async rate(ticketId: string, body: RateSupportTicket): Promise<SupportTicket> {
    const { before, school, comment } = await this.db.mutate(async (client, audit) => {
      const before = await lockTicket(client, ticketId);
      if (before.status !== 'closed') throw new ConflictException('A ticket is rated once it is closed.');
      if (before.rating !== null && before.rating !== undefined) throw new ConflictException('This ticket is already rated.');
      const comment = body.comment?.trim() || null;
      await client.query('UPDATE support_ticket SET rating = $2, rating_comment = $3, rated_at = now() WHERE id = $1', [ticketId, body.rating, comment]);
      audit({
        action: 'support.ticket_rated',
        entityType: ENTITY,
        entityId: ticketId,
        summary: `Rated support ticket #${before.number}: ${body.rating} of 5`,
        after: { rating: body.rating, comment },
      });
      return { before, school: await schoolName(client), comment };
    });
    // The operator who did the work hears how it landed (S4-API-79).
    await noticeDesk(
      this.db,
      {
        kind: 'support_rated',
        title: `${school} rated #${before.number}: ${body.rating} of 5`,
        body: comment ? excerpt(comment) : before.subject,
        ticketId,
        assignedTo: before.assigned_to,
      },
      this.logger,
    );
    return this.mineOne(ticketId);
  }

  // ----------------------------------------------------------- the platform

  /** Every school's tickets, from the queue function; the caller was checked by the guard. */
  async queue(): Promise<SupportQueue> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<QueueRow>('SELECT * FROM app_platform_support_queue(500)');
      const items: QueuedSupportTicket[] = rows.map((row) => ({
        ...toSummary({ ...row, closed_at: null, closed_by_label: null }),
        schoolId: row.school_id,
        schoolName: row.school_name,
        schoolSlug: row.school_slug,
        assignedToId: row.assigned_to,
      }));
      // Open work first, newest activity first within it; closed last.
      items.sort(
        (a, b) =>
          Number(a.status === 'closed') - Number(b.status === 'closed') ||
          b.lastActivityAt.localeCompare(a.lastActivityAt),
      );
      return { items, counts: countsOf(items) };
    });
  }

  async ticketOf(schoolId: string, ticketId: string): Promise<PlatformSupportTicket> {
    return this.db.withTenant(schoolId, async (client) => {
      const schoolName = await requireSchool(client);
      return { ...(await readTicket(client, ticketId, true)), schoolId, schoolName };
    });
  }

  async assign(schoolId: string, ticketId: string, body: AssignSupportTicket): Promise<PlatformSupportTicket> {
    const me = caller(' (platform)');
    const assignee = body.assigneeId && body.assigneeId !== me.userId
      ? await this.resolveAssignee(body.assigneeId)
      : { userId: me.userId, label: me.label };
    const handed = await this.db.mutateAsTenant(
      { tenantId: schoolId, actorLabel: me.label, requestId: currentRequestId() },
      async (client, audit) => {
        await requireSchool(client);
        const before = await lockTicket(client, ticketId);
        if (before.status === 'closed') throw closedConflict();
        const status: TicketStatus = before.status === 'open' ? 'in_progress' : before.status;
        await client.query(
          `UPDATE support_ticket
              SET assigned_to = $2, assigned_to_label = $3, status = $4, last_activity_at = now()
            WHERE id = $1`,
          [ticketId, assignee.userId, assignee.label, status],
        );
        audit({
          action: 'support.ticket_assigned',
          entityType: ENTITY,
          entityId: ticketId,
          summary: `Assigned support ticket #${before.number} to ${assignee.label}`,
          before: { assignedTo: before.assigned_to_label, status: before.status },
          after: { assignedTo: assignee.label, status },
        });
        return { before, school: await schoolName(client) };
      },
    );
    // Taking a ticket yourself needs no bell; being handed one does.
    if (assignee.userId !== me.userId) {
      await noticeDesk(
        this.db,
        {
          kind: 'support_ticket_assigned',
          title: `${me.label} gave you #${handed.before.number} from ${handed.school}: ${handed.before.subject}`,
          body: `Priority ${handed.before.priority}. Raised by ${handed.before.raised_by_label}.`,
          ticketId,
          assignedTo: assignee.userId,
          exceptUserId: me.userId,
        },
        this.logger,
      );
    }
    return this.ticketOf(schoolId, ticketId);
  }

  async replyAsOperator(
    schoolId: string,
    ticketId: string,
    body: ReplyToSupportTicket,
    uploads: readonly UploadedImage[] = [],
  ): Promise<PlatformSupportTicket> {
    const me = caller(' (platform)');
    // The images belong to the school's prefix: it is the school's thread.
    const { stored, discard } = await storeImages(this.files, schoolId, ticketId, uploads);
    await this.db.mutateAsTenant(
      { tenantId: schoolId, actorLabel: me.label, requestId: currentRequestId() },
      async (client, audit) => {
        await requireSchool(client);
        const before = await lockTicket(client, ticketId);
        if (before.status === 'closed') throw closedConflict();
        const messageId = await insertMessage(client, ticketId, 'operator', me, body.body);
        await insertAttachments(client, audit, before, messageId, me, stored);
        await client.query(
          `UPDATE support_ticket
              SET status = 'waiting_on_school', last_activity_at = now(),
                  assigned_to = coalesce(assigned_to, $2),
                  assigned_to_label = coalesce(assigned_to_label, $3)
            WHERE id = $1`,
          [ticketId, me.userId, me.label],
        );
        audit({
          action: 'support.ticket_answered',
          entityType: ENTITY,
          entityId: ticketId,
          summary: `Answered support ticket #${before.number}`,
          before: { status: before.status },
          after: { status: 'waiting_on_school' },
        });
        await noticeSchool(client, audit, {
          kind: 'support_answered',
          title: `Support answered #${before.number}: ${before.subject}`,
          body: excerpt(body.body),
          ticketId,
        });
      },
    ).catch(async (error: unknown) => {
      await discard();
      throw error;
    });
    return this.ticketOf(schoolId, ticketId);
  }

  /** One image of a ticket of the school's own, to stream. Needs support R, checked by the route. */
  async attachmentOfSchool(ticketId: string, attachmentId: string): Promise<AttachmentFile> {
    const context = currentContext();
    if (!context) throw new UnauthorizedException('Sign-in required.');
    return this.db.withCurrentTenant(async (client) => {
      await visibleTicket(client, ticketId);
      return openAttachment(client, this.files, context.tenantId, ticketId, attachmentId, false);
    });
  }

  /** One image of a school's ticket, for the desk. Needs platform_support R, checked by the route. */
  async attachmentOfDesk(schoolId: string, ticketId: string, attachmentId: string): Promise<AttachmentFile> {
    return this.db.withTenant(schoolId, async (client) => {
      await requireSchool(client);
      await visibleTicket(client, ticketId);
      return openAttachment(client, this.files, schoolId, ticketId, attachmentId, true);
    });
  }

  // ------------------------------------------------- more desk actions (S4-PLT-35)

  /** One change to a ticket inside its school, as the operator, audited there. */
  private async onTicket(
    schoolId: string,
    ticketId: string,
    change: (client: PoolClient, audit: AuditRecorder, before: TicketRow, me: { userId: string; label: string }) => Promise<void>,
  ): Promise<PlatformSupportTicket> {
    const me = caller(' (platform)');
    await this.db.mutateAsTenant({ tenantId: schoolId, actorLabel: me.label, requestId: currentRequestId() }, async (client, audit) => {
      await requireSchool(client);
      await change(client, audit, await lockTicket(client, ticketId), me);
    });
    return this.ticketOf(schoolId, ticketId);
  }

  /** A note for the operators only: the school never reads it. */
  note(schoolId: string, ticketId: string, body: AddSupportNote): Promise<PlatformSupportTicket> {
    return this.onTicket(schoolId, ticketId, async (client, audit, before, me) => {
      await insertMessage(client, ticketId, 'operator', me, body.body, true);
      audit({ action: 'support.ticket_noted', entityType: ENTITY, entityId: ticketId, summary: `Added an internal note to support ticket #${before.number}` });
    });
  }

  setPriority(schoolId: string, ticketId: string, body: SetSupportPriority): Promise<PlatformSupportTicket> {
    return this.onTicket(schoolId, ticketId, async (client, audit, before) => {
      if (before.status === 'closed') throw closedConflict();
      if (before.priority === body.priority) return void audit({ action: 'support.ticket_priority_kept', entityType: ENTITY, entityId: ticketId, summary: `Support ticket #${before.number} already ${body.priority}` });
      await client.query('UPDATE support_ticket SET priority = $2 WHERE id = $1', [ticketId, body.priority]);
      audit({
        action: 'support.ticket_priority_set',
        entityType: ENTITY,
        entityId: ticketId,
        summary: `Support ticket #${before.number}: priority ${before.priority} to ${body.priority}`,
        before: { priority: before.priority },
        after: { priority: body.priority },
      });
    });
  }

  /** The ball is with the school: waiting for them to answer or try something. */
  waitOnSchool(schoolId: string, ticketId: string): Promise<PlatformSupportTicket> {
    return this.onTicket(schoolId, ticketId, async (client, audit, before) => {
      if (before.status === 'closed') throw closedConflict();
      await client.query("UPDATE support_ticket SET status = 'waiting_on_school', last_activity_at = now() WHERE id = $1", [ticketId]);
      audit({
        action: 'support.ticket_waiting',
        entityType: ENTITY,
        entityId: ticketId,
        summary: `Support ticket #${before.number} is waiting on the school`,
        before: { status: before.status },
        after: { status: 'waiting_on_school' },
      });
      await noticeSchool(client, audit, {
        kind: 'support_waiting',
        title: `Support is waiting on you for #${before.number}: ${before.subject}`,
        body: 'Open the ticket to answer, or say whether the fix worked.',
        ticketId,
      });
    });
  }

  /**
   * Open again, with the reason kept as an internal note. A rating given to
   * help that turned out not to be finished is cleared: it rated the wrong
   * ending.
   */
  reopen(schoolId: string, ticketId: string, body: ReopenSupportTicket): Promise<PlatformSupportTicket> {
    return this.onTicket(schoolId, ticketId, async (client, audit, before, me) => {
      if (before.status !== 'closed') throw new ConflictException('Only a closed ticket is reopened.');
      const status: TicketStatus = before.assigned_to ? 'in_progress' : 'open';
      await client.query(
        `UPDATE support_ticket SET status = $2, closed_at = NULL, closed_by_label = NULL,
                rating = NULL, rating_comment = NULL, rated_at = NULL, last_activity_at = now()
          WHERE id = $1`,
        [ticketId, status],
      );
      await insertMessage(client, ticketId, 'operator', me, `Reopened: ${body.reason.trim()}`, true);
      audit({
        action: 'support.ticket_reopened',
        entityType: ENTITY,
        entityId: ticketId,
        summary: `Reopened support ticket #${before.number}: ${body.reason.trim()}`,
        before: { status: 'closed', rating: before.rating ?? null },
        after: { status },
      });
      // Not the reason: it is an internal note, and the school never reads those.
      await noticeSchool(client, audit, {
        kind: 'support_reopened',
        title: `Support reopened #${before.number}: ${before.subject}`,
        body: 'The support team is working on it again.',
        ticketId,
      });
    });
  }

  async replies(): Promise<SavedReply[]> {
    return this.db.withCurrentTenant(async (client) =>
      (
        await client.query<{ id: string; title: string; body: string; updated_by_label: string; updated_at: Date }>(
          'SELECT id, title, body, updated_by_label, updated_at FROM platform_support_reply ORDER BY title',
        )
      ).rows.map((r) => ({ id: r.id, title: r.title, body: r.body, updatedBy: r.updated_by_label, updatedAt: r.updated_at.toISOString() })),
    );
  }

  async saveReply(id: string | null, body: SaveReply): Promise<SavedReply[]> {
    const me = caller(' (platform)');
    await this.db.mutate(async (client, audit) => {
      if (id) {
        const { rowCount } = await client.query('UPDATE platform_support_reply SET title = $2, body = $3, updated_by_label = $4 WHERE id = $1', [
          id, body.title.trim(), body.body.trim(), me.label,
        ]);
        if (!rowCount) throw new NotFoundException('No such saved reply.');
      } else {
        await client.query(
          `INSERT INTO platform_support_reply (tenant_id, branch_id, title, body, updated_by_label)
           SELECT app_current_tenant_id(), b.id, $1, $2, $3
             FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1`,
          [body.title.trim(), body.body.trim(), me.label],
        );
      }
      audit({ action: id ? 'support.reply_edited' : 'support.reply_saved', entityType: 'platform_support_reply', ...(id ? { entityId: id } : {}), summary: `Saved reply: ${body.title.trim()}` });
    });
    return this.replies();
  }

  async deleteReply(id: string): Promise<SavedReply[]> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ title: string }>('DELETE FROM platform_support_reply WHERE id = $1 RETURNING title', [id]);
      if (!rows[0]) throw new NotFoundException('No such saved reply.');
      audit({ action: 'support.reply_deleted', entityType: 'platform_support_reply', entityId: id, summary: `Deleted the saved reply: ${rows[0].title}` });
    });
    return this.replies();
  }

  async close(schoolId: string, ticketId: string, body: CloseSupportTicket): Promise<PlatformSupportTicket> {
    const me = caller(' (platform)');
    await this.db.mutateAsTenant(
      { tenantId: schoolId, actorLabel: me.label, requestId: currentRequestId() },
      async (client, audit) => {
        await requireSchool(client);
        const before = await lockTicket(client, ticketId);
        // A second close is a mistake worth saying so, not a silent no-op:
        // it would otherwise overwrite who closed it and when.
        if (before.status === 'closed') throw closedConflict();
        if (body.note?.trim()) await insertMessage(client, ticketId, 'operator', me, body.note);
        await client.query(
          `UPDATE support_ticket
              SET status = 'closed', closed_at = now(), closed_by_label = $2, last_activity_at = now()
            WHERE id = $1`,
          [ticketId, me.label],
        );
        audit({
          action: 'support.ticket_closed',
          entityType: ENTITY,
          entityId: ticketId,
          summary: `Closed support ticket #${before.number}`,
          before: { status: before.status },
          after: { status: 'closed' },
        });
        await noticeSchool(client, audit, {
          kind: 'support_closed',
          title: `Support closed #${before.number}: ${before.subject}`,
          body: body.note?.trim() ? excerpt(body.note) : 'Open the ticket to say how the help was.',
          ticketId,
        });
      },
    );
    return this.ticketOf(schoolId, ticketId);
  }

  /** Another operator, by id: a live account in the platform tenant that may work the desk. */
  private async resolveAssignee(userId: string): Promise<{ userId: string; label: string }> {
    const context = currentContext();
    if (!context) throw new UnauthorizedException('Sign-in required.');
    const found = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ full_name: string }>(
        "SELECT full_name FROM app_user WHERE id = $1 AND status = 'active'",
        [userId],
      );
      return rows[0];
    });
    const allowed =
      found !== undefined &&
      (await this.permissions.isAllowed({
        tenantId: context.tenantId,
        userId,
        module: 'platform_support',
        level: 'W',
        unscoped: true,
      }));
    if (!found || !allowed) {
      throw new UnprocessableEntityException('That person cannot be assigned: not an active member of the support desk.');
    }
    return { userId, label: `${found.full_name} (platform)` };
  }
}

// --------------------------------------------------------------- helpers

function caller(suffix = ''): { userId: string; label: string; tenantId: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { userId: context.userId, label: `${context.actorLabel ?? 'Someone'}${suffix}`, tenantId: context.tenantId };
}

/** 404 unless the ticket is visible to this tenant (another school's is not). */
async function visibleTicket(client: PoolClient, ticketId: string): Promise<void> {
  const { rows } = await client.query('SELECT 1 FROM support_ticket WHERE id = $1', [ticketId]);
  if (!rows[0]) throw new NotFoundException('No such ticket.');
}

const closedConflict = (): ConflictException =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    code: 'ticket_closed',
    message: 'This ticket is closed. Raise a new one.',
  });

/** The current tenant's name, for a notice the platform reads. */
async function schoolName(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ name: string }>('SELECT name FROM tenant WHERE id = app_current_tenant_id()');
  return rows[0]?.name ?? 'A school';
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

/** The ticket row under a lock, or 404 - which is also what another school's ticket id gets. */
async function lockTicket(client: PoolClient, ticketId: string): Promise<TicketRow> {
  const { rows } = await client.query<TicketRow>(
    `SELECT ${TICKET_COLUMNS} FROM support_ticket WHERE id = $1 FOR UPDATE`,
    [ticketId],
  );
  if (!rows[0]) throw new NotFoundException('No such ticket.');
  return rows[0];
}

/**
 * A ticket and its thread. `withInternal` only for the platform: a school's
 * read never carries an operator's internal note (S4-PLT-35).
 */
async function readTicket(client: PoolClient, ticketId: string, withInternal = false): Promise<SupportTicket> {
  const { rows } = await client.query<TicketRow>(`SELECT ${TICKET_COLUMNS} FROM support_ticket WHERE id = $1`, [
    ticketId,
  ]);
  const row = rows[0];
  if (!row) throw new NotFoundException('No such ticket.');
  const { rows: messages } = await client.query<MessageRow>(
    `SELECT id, side, author_label, body, created_at, internal FROM support_message
      WHERE ticket_id = $1 AND ($2 OR NOT internal) ORDER BY created_at, id`,
    [ticketId, withInternal],
  );
  const attachments = await attachmentsOf(client, ticketId, withInternal);
  return {
    ...toSummary(row),
    closedAt: row.closed_at ? row.closed_at.toISOString() : null,
    closedBy: row.closed_by_label,
    rating: row.rating ?? null,
    ratingComment: row.rating_comment ?? null,
    messages: messages.map((m) => toMessage(m, attachments.get(m.id) ?? [])),
  };
}

async function insertMessage(
  client: PoolClient,
  ticketId: string,
  side: 'school' | 'operator',
  author: { userId: string; label: string },
  body: string,
  internal = false,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO support_message (tenant_id, ticket_id, side, author_id, author_label, body, internal)
     VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [ticketId, side, author.userId, author.label, body.trim(), internal],
  );
  const id = rows[0]?.id;
  if (!id) throw new ConflictException('The message could not be recorded.');
  return id;
}

function toSummary(row: TicketRow | (QueueRow & { closed_at: null; closed_by_label: null })): SupportTicketSummary {
  return {
    id: row.id,
    number: row.number,
    subject: row.subject,
    category: row.category,
    priority: row.priority,
    status: row.status,
    raisedBy: row.raised_by_label,
    assignedTo: row.assigned_to_label,
    lastActivityAt: row.last_activity_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

function toMessage(row: MessageRow, attachments: SupportTicketMessage['attachments']): SupportTicketMessage {
  return {
    id: row.id,
    side: row.side,
    author: row.author_label,
    body: row.body,
    createdAt: row.created_at.toISOString(),
    internal: row.internal,
    attachments,
  };
}

function countsOf(items: readonly SupportTicketSummary[]): SupportQueueCounts {
  const count = (status: TicketStatus): number => items.filter((i) => i.status === status).length;
  return {
    open: count('open'),
    inProgress: count('in_progress'),
    waitingOnSchool: count('waiting_on_school'),
    closed: count('closed'),
  };
}
