import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { ProposalAppliers } from '../ai/proposal-applier';
import type { Applied, DecisionContext, ProposalApplier } from '../ai/proposal-applier';
import { ScopeService } from '../authz/scope.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CHANNELS, type Channel } from '../notifications/events';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_HERE = 'No such proposal.';
export const FEES_WRITE = { module: 'invoicing_payments', level: 'W' } as const;

interface Recipient {
  readonly userId: string;
  readonly channel: Channel;
}

/**
 * A 'nudge' proposal: the fee-default model's recommended reminder for one
 * overdue bill (S4-AI-06).
 *
 *   entity_type  'invoice', entity_id the bill
 *   payload      { invoiceId, risk { score, band }, nudge { sendAfter,
 *                  recipients [{ userId, channel | null, why }] }, asOf, features }
 *
 * Confirming it is the one thing that sends anything: the reminder is queued
 * through the ordinary notification outbox (NotificationsService.enqueueWithin)
 * in the confirm route's transaction, with its audit events and the decision's.
 * The outbox still applies each guardian's choices and quiet hours, so the
 * model's channel is the most a nudge can use, never more: a guardian who has
 * since turned that channel off gets a skipped row, not a message. The
 * reminder is the ordinary `fee_due` one - ids only, no amount, no score.
 *
 * Decided by invoicing_payments W - the office's permission, which writes
 * bills and reminders - and reached as the bill's child is reached through
 * that cell. The parent preset holds R there, so a parent can neither see a
 * score nor decide one.
 *
 * Refused (422) when nobody would be reached: every guardian has opted out, or
 * has no channel the model could use. Nothing is queued and the proposal stays
 * open, to be rejected with a reason - and the family telephoned.
 *
 * Stale when the bill has been settled or voided since the model looked, or
 * money arrived on it: the score was about a debt that has changed.
 */
@Injectable()
export class FeeNudgeApplier implements ProposalApplier, OnModuleInit {
  readonly kind = 'nudge';
  readonly module = 'invoicing_payments';

  constructor(
    private readonly appliers: ProposalAppliers,
    private readonly scope: ScopeService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.appliers.register(this);
  }

  async reach(_client: PoolClient, context: DecisionContext): Promise<void> {
    const { proposal, tenantId, userId } = context;
    if (proposal.entityType !== 'invoice') {
      throw new UnprocessableEntityException('A fee nudge is about a bill. Reject it instead.');
    }
    const reached = await this.scope.canReachStudentRow('invoice', tenantId, userId, proposal.entityId, FEES_WRITE);
    if (!reached) throw new NotFoundException(NOT_HERE);
  }

  async stale(client: PoolClient, context: DecisionContext): Promise<string | null> {
    const { proposal } = context;
    const { rows } = await client.query<{ open: boolean; paid_since: boolean }>(
      `SELECT (i.status IN ('issued', 'part_paid') AND i.net_paise > i.paid_paise) AS open,
              EXISTS (SELECT 1 FROM payment p
                       WHERE p.invoice_id = i.id AND p.status = 'succeeded'
                         AND coalesce(p.paid_at, p.updated_at) > $2) AS paid_since
         FROM invoice i WHERE i.id = $1`,
      [proposal.entityId, proposal.createdAt],
    );
    const bill = rows[0];
    if (!bill) throw new NotFoundException(NOT_HERE);
    if (!bill.open) return 'This bill has been settled or voided since the model looked.';
    if (bill.paid_since) return 'Money arrived on this bill after the model scored it.';
    return null;
  }

  async apply(client: PoolClient, audit: AuditRecorder, context: DecisionContext): Promise<Applied> {
    const { proposal, tenantId } = context;
    const { recipients, sendAfter } = readNudge(proposal.payload);

    // Only the bill's child's guardians, today: a payload naming anybody else
    // names nobody this reminder may reach.
    const { rows: family } = await client.query<{ student_id: string; branch_id: string; user_id: string }>(
      `SELECT i.student_id, i.branch_id, g.user_id
         FROM invoice i
         JOIN student_guardian g ON g.student_id = i.student_id
        WHERE i.id = $1`,
      [proposal.entityId],
    );
    const guardians = new Set(family.map((f) => f.user_id));
    const going = recipients.filter((r) => guardians.has(r.userId));
    const bill = family[0];
    if (!bill || !going.length) {
      throw new UnprocessableEntityException(
        'Nobody can be reminded: no guardian of this child has a channel the reminder may use. ' +
          'Reject this proposal and telephone the family instead.',
      );
    }

    const after = sendAfter && sendAfter.getTime() > Date.now() ? sendAfter : null;
    const result = await this.notifications.enqueueWithin(client, audit, {
      tenantId,
      kind: 'fee_due',
      branchId: bill.branch_id,
      ref: { invoiceId: proposal.entityId, studentId: bill.student_id },
      dedupe: `fee_nudge:${proposal.id}`,
      deliverAfter: after,
      recipients: going.map((r) => ({ userId: r.userId, only: r.channel })),
    });
    if (!result.queued) {
      throw new UnprocessableEntityException(
        'Nobody can be reminded: every guardian has since turned off the channel the model chose. ' +
          'Reject this proposal and ask the model again, or telephone the family.',
      );
    }

    const channels = [...new Set(going.map((r) => r.channel))].sort();
    return {
      entityType: 'invoice',
      entityId: proposal.entityId,
      summary: `Fee reminder queued for ${going.length} guardian(s) by ${channels.join(', ')}`,
      detail: {
        invoiceId: proposal.entityId,
        studentId: bill.student_id,
        queued: result.queued,
        skipped: result.skipped,
        channels,
        sendAfter: after?.toISOString() ?? null,
      },
    };
  }
}

/** The recipients the model could reach, and when, or a 422 the person can act on. */
function readNudge(payload: Record<string, unknown>): { recipients: Recipient[]; sendAfter: Date | null } {
  const bad = (why: string): never => {
    throw new UnprocessableEntityException(`${why} Reject it instead.`);
  };
  const nudge = payload['nudge'];
  if (!nudge || typeof nudge !== 'object') bad('This proposal recommends no reminder.');
  const { recipients, sendAfter } = nudge as { recipients?: unknown; sendAfter?: unknown };
  if (!Array.isArray(recipients)) bad('This proposal names nobody to remind.');
  const out: Recipient[] = [];
  for (const r of recipients as unknown[]) {
    const { userId, channel } = (r ?? {}) as { userId?: unknown; channel?: unknown };
    if (typeof userId !== 'string' || !UUID.test(userId)) bad('This proposal names a recipient that is not a person.');
    if (channel === null) continue; // the model found no channel for them, and said so
    if (typeof channel !== 'string' || !(CHANNELS as readonly string[]).includes(channel)) {
      bad('This proposal names a channel the school does not send on.');
    }
    out.push({ userId: userId as string, channel: channel as Channel });
  }
  let when: Date | null = null;
  if (sendAfter !== undefined && sendAfter !== null) {
    when = typeof sendAfter === 'string' ? new Date(sendAfter) : null;
    if (!when || Number.isNaN(when.getTime())) bad('This proposal’s timing is not a time.');
  }
  return { recipients: out, sendAfter: when };
}
