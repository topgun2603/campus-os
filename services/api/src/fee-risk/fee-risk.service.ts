import { ForbiddenException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService, isSupportSession } from '../authz/scope.service';
import { AiGatewayClient } from '../ai/ai-gateway.client';
import { featuresFor } from './fee-risk.features';
import { FEES_WRITE } from './fee-nudge.applier';
import type { FeeRiskItem, FeeRiskList, FeeRiskRun, RunFeeRisk } from './fee-risk.dto';

/** Bills asked about per run, most overdue first. */
export const RUN_LIMIT = 50;

/**
 * Fee-default risk and the reminder it recommends (S4-AI-06).
 *
 * The office asks; the AI service scores and files one `nudge` proposal per
 * overdue bill; a person with invoicing_payments W reads the scores and
 * confirms or rejects each reminder through PATCH /v1/ai/proposals/{id}.
 * Nothing here writes a proposal (the API's role cannot) or sends anything
 * (only FeeNudgeApplier does, on a confirm).
 *
 * WHO SEES A SCORE. invoicing_payments W, through the grants that carry it,
 * narrowed to the children those grants reach - the office its campus, the
 * principal the school. Not R: the parent preset holds R on this module to
 * read its own children's bills, and a family never sees a risk score. Not a
 * support session: a score about a family is the school's to read.
 */
@Injectable()
export class FeeRiskService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly gateway: AiGatewayClient,
  ) {}

  async run(tenantId: string, userId: string, body: RunFeeRisk): Promise<FeeRiskRun> {
    refuseSupport();
    const asOf = new Date();
    const scope = await this.scope.studentScope(tenantId, userId, FEES_WRITE);
    const filter = this.scope.studentFilter(scope, userId, 's');
    const params: unknown[] = [...filter.params];
    const p = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };
    const branch = body.branchId ? ` AND i.branch_id = ${p(body.branchId)}` : '';
    const today = istDate(asOf);
    const todayParam = p(today);

    const bills = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; branch_id: string; earlier: string | null }>(
        `SELECT i.id, i.branch_id,
                (SELECT a.id FROM ai_proposal a
                  WHERE a.kind = 'nudge' AND a.entity_type = 'invoice' AND a.entity_id = i.id
                    AND a.status = 'proposed'
                    AND a.idempotency_key IS DISTINCT FROM 'fee-nudge:' || i.id || ':' || ${todayParam}::text
                  ORDER BY a.created_at DESC LIMIT 1) AS earlier
           FROM invoice i
           JOIN student s ON s.id = i.student_id
          WHERE i.status IN ('issued', 'part_paid')
            AND i.net_paise > i.paid_paise
            AND i.due_on < ${todayParam}::date
            AND ${filter.sql}${branch}
          ORDER BY i.due_on, i.id
          LIMIT ${RUN_LIMIT}`,
        params,
      );
      return rows;
    });

    let proposed = 0;
    let replayed = 0;
    for (const bill of bills) {
      const inputs = await this.db.withTenant(tenantId, (client) => featuresFor(client, bill.id, asOf));
      if (!inputs) continue; // settled between the two reads
      const filed = await this.gateway.propose({
        tenantId,
        branchId: bill.branch_id,
        kind: 'nudge',
        entityType: 'invoice',
        entityId: bill.id,
        inputs: { ...inputs },
        requestedBy: userId,
        idempotencyKey: `fee-nudge:${bill.id}:${today}`,
        supersedes: bill.earlier,
      });
      if (filed.created) proposed += 1;
      else replayed += 1;
    }
    return { asked: bills.length, proposed, replayed, limit: RUN_LIMIT };
  }

  async list(tenantId: string, userId: string): Promise<FeeRiskList> {
    refuseSupport();
    const scope = await this.scope.studentScope(tenantId, userId, FEES_WRITE);
    const filter = this.scope.studentFilter(scope, userId, 's');
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        invoice_id: string;
        number: string;
        student_id: string;
        student_name: string;
        due_on: string;
        payload: {
          risk?: { score?: number; band?: string };
          nudge?: { sendAfter?: string | null; recipients?: { userId: string; channel: string | null; why: string }[] };
        };
        evidence: { signal: string; detail: string; weight?: number | null }[];
        confidence: string | null;
        model: string;
        created_at: Date;
        expires_at: Date;
      }>(
        `SELECT a.id, i.id AS invoice_id, i.number, s.id AS student_id, s.full_name AS student_name,
                i.due_on::text AS due_on, a.payload, a.evidence, a.confidence, a.model, a.created_at,
                a.created_at + ai_proposal_ttl(a.kind) AS expires_at
           FROM ai_proposal a
           JOIN invoice i ON i.id = a.entity_id
           JOIN student s ON s.id = i.student_id
          WHERE a.kind = 'nudge' AND a.entity_type = 'invoice' AND a.status = 'proposed'
            AND now() < a.created_at + ai_proposal_ttl(a.kind)
            AND ${filter.sql}
          ORDER BY (a.payload -> 'risk' ->> 'score')::numeric DESC NULLS LAST, a.created_at, a.id
          LIMIT 500`,
        filter.params,
      );

      const userIds = [...new Set(rows.flatMap((r) => (r.payload.nudge?.recipients ?? []).map((x) => x.userId)))];
      const { rows: people } = await client.query<{ id: string; full_name: string }>(
        'SELECT id, full_name FROM app_user WHERE id = ANY($1::uuid[])',
        [userIds],
      );
      const names = new Map(people.map((u) => [u.id, u.full_name]));

      const items: FeeRiskItem[] = rows.map((r) => ({
        proposalId: r.id,
        invoiceId: r.invoice_id,
        invoiceNumber: r.number,
        studentId: r.student_id,
        studentName: r.student_name,
        dueOn: r.due_on,
        score: Number(r.payload.risk?.score ?? 0),
        band: r.payload.risk?.band ?? 'low',
        confidence: r.confidence === null ? null : Number(r.confidence),
        reasons: r.evidence
          .filter((e) => e.signal !== 'channel_choice')
          .map((e) => ({ signal: e.signal, detail: e.detail, weight: e.weight ?? null })),
        recipients: (r.payload.nudge?.recipients ?? []).map((x) => ({
          userId: x.userId,
          name: names.get(x.userId) ?? null,
          channel: x.channel,
          why: x.why,
        })),
        sendAfter: r.payload.nudge?.sendAfter ?? null,
        model: r.model,
        proposedAt: r.created_at.toISOString(),
        expiresAt: r.expires_at.toISOString(),
      }));
      return { items };
    });
  }
}

function refuseSupport(): void {
  if (isSupportSession()) {
    throw new ForbiddenException('A support session does not read or ask for a family’s fee-default score.');
  }
}

/** The calendar date in India, which is the school's day. */
function istDate(at: Date): string {
  return new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}
