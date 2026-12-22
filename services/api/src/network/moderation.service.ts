import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { RequestContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import type {
  CourseReportReceived,
  CreatorSuspension,
  MarketReport,
  MarketReportDetail,
  MarketReportQuery,
  ReportCourseDto,
} from './moderation.dto';

interface ReportRow {
  id: string;
  entry_id: string;
  course_title: string;
  seller_tenant_id: string;
  seller_name: string;
  seller_kind: 'school' | 'creator';
  seller_course_id: string;
  seller_listing_id: string;
  entry_status: string;
  reason: MarketReport['reason'];
  details: string | null;
  status: MarketReport['status'];
  created_at: Date;
  decided_at: Date | null;
  decided_by_label: string | null;
  decision_note: string | null;
}

const REPORT_SELECT = `
  SELECT r.id, r.entry_id, e.title AS course_title, e.seller_tenant_id, e.seller_name, e.seller_kind,
         e.seller_course_id, e.seller_listing_id, e.status AS entry_status,
         r.reason, r.details, r.status, r.created_at, r.decided_at, r.decided_by_label, r.decision_note
    FROM market_report r
    JOIN network_catalogue_entry e ON e.tenant_id = r.tenant_id AND e.id = r.entry_id`;

function toReport(row: ReportRow): MarketReport {
  return {
    id: row.id,
    entryId: row.entry_id,
    courseTitle: row.course_title,
    sellerTenantId: row.seller_tenant_id,
    sellerName: row.seller_name,
    sellerKind: row.seller_kind,
    entryStatus: row.entry_status,
    reason: row.reason,
    details: row.details,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    decidedAt: row.decided_at?.toISOString() ?? null,
    decidedBy: row.decided_by_label,
    decisionNote: row.decision_note,
  };
}

/**
 * Flagged content (S4-API-19, ADR-0020): an adult reports a course; a platform
 * person with market_moderation dismisses it, delists the course or suspends
 * the creator.
 *
 * Reports, entries and suspensions are all rows of the open tenant. A decision
 * is also written into the seller's own audit trail, in a transaction in the
 * seller's tenant whose id comes from the catalogue entry the API wrote - never
 * from a request body. The seller's side goes first, so a failure leaves the
 * report open to decide again rather than decided and unrecorded.
 */
@Injectable()
export class ModerationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
  ) {}

  // ------------------------------------------------------- the reporter

  /** One open report per adult per course. Only a course on the shelf, or one the reporter holds. */
  async report(userId: string, entryId: string, body: ReportCourseDto): Promise<CourseReportReceived> {
    const { branchId } = await this.open.ids();
    return this.db.mutate(async (client, audit) => {
      const entry = await client.query<{ title: string }>(
        `SELECT e.title FROM network_catalogue_entry e
          WHERE e.id = $1
            AND (e.status = 'listed'
                 OR EXISTS (SELECT 1 FROM network_purchase p
                             WHERE p.entry_id = e.id AND p.user_id = $2 AND p.status = 'paid'))`,
        [entryId, userId],
      );
      if (!entry.rows[0]) throw new NotFoundException('No such course.');

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO market_report (tenant_id, branch_id, entry_id, reporter_user_id, reason, details)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, entry_id, reporter_user_id) WHERE status = 'open' DO NOTHING
         RETURNING id`,
        [branchId, entryId, userId, body.reason, body.details?.trim() || null],
      );
      const id = inserted.rows[0]?.id;
      if (!id) throw new ConflictException('You have already reported that course; we are looking at it.');

      audit({
        action: 'market_report.filed',
        entityType: 'market_report',
        entityId: id,
        branchId,
        summary: `Report on "${entry.rows[0].title}": ${body.reason}`,
        after: { entryId, reason: body.reason },
      });
      return { id, status: 'open' as const };
    });
  }

  // -------------------------------------------------------- the platform

  async queue(query: MarketReportQuery): Promise<MarketReport[]> {
    const open = await this.open.ids();
    const rows = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query<ReportRow>(
        `${REPORT_SELECT} WHERE r.status = $1 ORDER BY r.created_at, r.id LIMIT 500`,
        [query.status ?? 'open'],
      );
      return rows;
    });
    return rows.map(toReport);
  }

  async detail(reportId: string): Promise<MarketReportDetail> {
    const open = await this.open.ids();
    return this.db.withTenant(open.tenantId, async (client) => {
      const row = await this.row(client, reportId);
      const history = await client.query<{
        id: string;
        revision: number;
        decision: string;
        submitted_at: Date;
        decided_at: Date | null;
        decided_by_label: string | null;
        note: string | null;
      }>(
        `SELECT id, revision, decision, submitted_at, decided_at, decided_by_label, note
           FROM network_review
          WHERE seller_tenant_id = $1 AND seller_listing_id = $2
          ORDER BY revision, submitted_at`,
        [row.seller_tenant_id, row.seller_listing_id],
      );
      const counts = await client.query<{ n: string; suspended: boolean }>(
        `SELECT (SELECT count(*) FROM market_report WHERE entry_id = $1) AS n,
                EXISTS (SELECT 1 FROM market_creator_suspension WHERE seller_tenant_id = $2) AS suspended`,
        [row.entry_id, row.seller_tenant_id],
      );
      return {
        ...toReport(row),
        reportsOnCourse: Number(counts.rows[0]?.n ?? 0),
        sellerSuspended: counts.rows[0]?.suspended ?? false,
        reviewHistory: history.rows.map((h) => ({
          id: h.id,
          revision: h.revision,
          decision: h.decision,
          submittedAt: h.submitted_at.toISOString(),
          decidedAt: h.decided_at?.toISOString() ?? null,
          decidedBy: h.decided_by_label,
          note: h.note,
        })),
      };
    });
  }

  /** The report was not borne out. The course stays on the shelf. */
  async dismiss(reportId: string, reason: string): Promise<MarketReport> {
    const label = this.requireLabel();
    const row = await this.openReport(reportId);
    await this.inSeller(row.seller_tenant_id, label, (audit) =>
      audit({
        action: 'course.report_dismissed',
        entityType: 'course',
        entityId: row.seller_course_id,
        reason,
        summary: `A report on "${row.course_title}" was reviewed and dismissed`,
        after: { reason: row.reason },
      }),
    );
    const open = await this.open.ids();
    await this.db.mutateAsTenant(this.asOpen(open.tenantId, label), async (client, audit) => {
      const done = await client.query(
        `UPDATE market_report
            SET status = 'dismissed', decided_at = now(), decided_by_label = $2, decision_note = $3
          WHERE id = $1 AND status = 'open'`,
        [reportId, label, reason],
      );
      if (done.rowCount === 0) throw new ConflictException('That report was decided already.');
      audit({
        action: 'market_report.dismissed',
        entityType: 'market_report',
        entityId: reportId,
        branchId: open.branchId,
        reason,
        summary: `Report on "${row.course_title}" dismissed`,
      });
    });
    return this.one(reportId);
  }

  /**
   * Takes the course off the shelf. Nobody can buy it again; whoever bought it
   * keeps their purchase and the lessons.
   */
  async delist(reportId: string, reason: string): Promise<MarketReport> {
    const label = this.requireLabel();
    const row = await this.openReport(reportId);
    await this.inSeller(row.seller_tenant_id, label, (audit) =>
      audit({
        action: 'course.delisted_by_platform',
        entityType: 'course',
        entityId: row.seller_course_id,
        reason,
        summary: `"${row.course_title}" taken off the marketplace after a report; buyers keep it`,
        after: { reason: row.reason },
      }),
    );
    const open = await this.open.ids();
    await this.db.mutateAsTenant(this.asOpen(open.tenantId, label), async (client, audit) => {
      const done = await client.query(
        `UPDATE market_report
            SET status = 'actioned', decided_at = now(), decided_by_label = $2, decision_note = $3
          WHERE id = $1 AND status = 'open'`,
        [reportId, label, reason],
      );
      if (done.rowCount === 0) throw new ConflictException('That report was decided already.');
      await client.query(
        `UPDATE network_catalogue_entry SET status = 'delisted', status_changed_at = now()
          WHERE id = $1 AND status IN ('listed', 'under_review')`,
        [row.entry_id],
      );
      await client.query(
        `UPDATE market_report
            SET status = 'actioned', decided_at = now(), decided_by_label = $2,
                decision_note = 'Closed with the report that delisted the course.'
          WHERE entry_id = $1 AND status = 'open'`,
        [row.entry_id, label],
      );
      audit({
        action: 'network_catalogue.delisted',
        entityType: 'network_catalogue_entry',
        entityId: row.entry_id,
        branchId: open.branchId,
        reason,
        summary: `"${row.course_title}" from ${row.seller_name} delisted`,
        before: { status: row.entry_status },
        after: { status: 'delisted', reportId },
      });
    });
    return this.one(reportId);
  }

  /**
   * No new sales by this creator, and everything of theirs comes off the
   * shelf. Money already settled is theirs; a leg still held is refunded
   * under ADR-0015's rules if the buyer asks. Only a creator can be suspended
   * here: a school is dealt with through its support session.
   */
  async suspend(sellerTenantId: string, reason: string): Promise<CreatorSuspension> {
    const label = this.requireLabel();
    const open = await this.open.ids();

    const known = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query<{ n: string; name: string; suspended: boolean }>(
        `SELECT count(*) AS n, min(seller_name) AS name,
                EXISTS (SELECT 1 FROM market_creator_suspension WHERE seller_tenant_id = $1) AS suspended
           FROM network_catalogue_entry
          WHERE seller_tenant_id = $1 AND seller_kind = 'creator'`,
        [sellerTenantId],
      );
      return rows[0];
    });
    if (!known || Number(known.n) === 0) throw new NotFoundException('No such creator.');
    if (known.suspended) throw new ConflictException('That creator is suspended already.');

    await this.inSeller(sellerTenantId, label, (audit) =>
      audit({
        action: 'creator.suspended_by_platform',
        entityType: 'tenant',
        entityId: sellerTenantId,
        reason,
        summary: 'Suspended from selling on the marketplace; every course taken off the shelf',
      }),
    );

    const delisted = await this.db.mutateAsTenant(this.asOpen(open.tenantId, label), async (client, audit) => {
      const made = await client.query(
        `INSERT INTO market_creator_suspension (tenant_id, branch_id, seller_tenant_id, reason, suspended_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4)
         ON CONFLICT (tenant_id, seller_tenant_id) DO NOTHING`,
        [open.branchId, sellerTenantId, reason, label],
      );
      if (made.rowCount === 0) throw new ConflictException('That creator is suspended already.');
      const off = await client.query(
        `UPDATE network_catalogue_entry SET status = 'delisted', status_changed_at = now()
          WHERE seller_tenant_id = $1 AND status IN ('listed', 'under_review')`,
        [sellerTenantId],
      );
      // Their shorts leave the feed with their courses (ADR-0024).
      const shortsOff = await client.query(
        `UPDATE market_short SET status = 'delisted', review_note = 'The creator was suspended.',
                decided_at = now(), decided_by_label = $2
          WHERE seller_tenant_id = $1 AND status IN ('pending', 'listed')`,
        [sellerTenantId, label],
      );
      await client.query(
        `UPDATE market_report r
            SET status = 'actioned', decided_at = now(), decided_by_label = $2,
                decision_note = 'Closed with the suspension of the creator.'
           FROM network_catalogue_entry e
          WHERE e.tenant_id = r.tenant_id AND e.id = r.entry_id
            AND e.seller_tenant_id = $1 AND r.status = 'open'`,
        [sellerTenantId, label],
      );
      audit({
        action: 'market_creator.suspended',
        entityType: 'tenant',
        entityId: sellerTenantId,
        branchId: open.branchId,
        reason,
        summary: `${known.name} suspended from selling`,
        after: { delisted: off.rowCount, shortsDelisted: shortsOff.rowCount },
      });
      return off.rowCount ?? 0;
    });
    // The creator's studio shows their shorts as taken down, in their own trail.
    await this.db.mutateAsTenant(
      { tenantId: sellerTenantId, actorLabel: `Realtime Schools moderation: ${label}`, requestId: currentRequestId() },
      async (client, audit) => {
        const { rowCount } = await client.query(
          `UPDATE creator_short SET status = 'delisted', review_note = 'Your account was suspended.', decided_at = now()
            WHERE status IN ('in_review', 'listed')`,
        );
        audit({
          action: 'short.delisted',
          entityType: 'tenant',
          entityId: sellerTenantId,
          summary: `${rowCount ?? 0} short(s) taken off the feed with the suspension`,
          after: { shortsDelisted: rowCount ?? 0 },
        });
      },
    );
    return { sellerTenantId, delisted };
  }

  // ------------------------------------------------------------- helpers

  private requireLabel(): string {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
    return context.actorLabel ?? 'Realtime Schools';
  }

  private asOpen(tenantId: string, label: string): RequestContext {
    return { tenantId, actorLabel: label, requestId: currentRequestId() };
  }

  /** One audit event in the seller's own trail, as our moderator. */
  private async inSeller(
    sellerTenantId: string,
    label: string,
    record: (audit: AuditRecorder) => void,
  ): Promise<void> {
    await this.db.mutateAsTenant(
      { tenantId: sellerTenantId, actorLabel: `Realtime Schools moderation: ${label}`, requestId: currentRequestId() },
      (_client, audit) => {
        record(audit);
        return Promise.resolve();
      },
    );
  }

  private async row(client: PoolClient, reportId: string): Promise<ReportRow> {
    const { rows } = await client.query<ReportRow>(`${REPORT_SELECT} WHERE r.id = $1`, [reportId]);
    if (!rows[0]) throw new NotFoundException('No such report.');
    return rows[0];
  }

  private async one(reportId: string): Promise<MarketReport> {
    const open = await this.open.ids();
    return toReport(await this.db.withTenant(open.tenantId, (client) => this.row(client, reportId)));
  }

  private async openReport(reportId: string): Promise<ReportRow> {
    const open = await this.open.ids();
    const row = await this.db.withTenant(open.tenantId, (client) => this.row(client, reportId));
    if (row.status !== 'open') throw new ConflictException(`That report is ${row.status}.`);
    return row;
  }
}
