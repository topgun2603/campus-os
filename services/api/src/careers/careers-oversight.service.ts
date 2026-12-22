import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import { noticeToSchool } from '../platform/announcements';
import { showsSandboxSchools } from './careers-network.service';
import type {
  PlatformPostingDto,
  PlatformPostingPageDto,
  PlatformPostingQuery,
  PlatformReportDto,
  PlatformReportPageDto,
  PlatformReportQuery,
  REPORT_OUTCOMES,
} from './careers.dto';

/** How long the banner about a take-down stays up. The posting itself says so for good. */
const NOTICE_DAYS = 14;
const DAY = 86_400_000;
const PAGE = 20;

interface PostingRow {
  id: string;
  tenant_id: string;
  branch_id: string;
  school_slug: string;
  school_name: string;
  school_city: string | null;
  slug: string;
  title: string;
  role: string;
  family: string;
  subject: string | null;
  job_type: string;
  salary_min: number;
  salary_max: number;
  openings: number;
  status: string;
  published_at: Date | null;
  closes_at: Date | null;
  created_at: Date;
  taken_down_at: Date | null;
  taken_down_reason: string | null;
  taken_down_by_label: string | null;
  applicants: string;
  open_reports: string;
  on_board: boolean;
  total: string;
}

interface ReportRow {
  id: string;
  posting_id: string;
  posting_slug: string;
  posting_title: string;
  posting_status: string;
  school_tenant_id: string;
  school_name: string;
  reason: string;
  details: string | null;
  status: string;
  created_at: Date;
  decided_at: Date | null;
  decided_by_label: string | null;
  decision_note: string | null;
  total: string;
}

const toPosting = (p: PostingRow): PlatformPostingDto => ({
  id: p.id,
  slug: p.slug,
  title: p.title,
  role: p.role,
  family: p.family,
  subject: p.subject,
  type: p.job_type,
  salary: { minMonthly: p.salary_min, maxMonthly: p.salary_max },
  openings: p.openings,
  status: p.status,
  school: { id: p.tenant_id, slug: p.school_slug, name: p.school_name, city: p.school_city ?? '' },
  applicants: Number(p.applicants),
  openReports: Number(p.open_reports),
  onBoard: p.on_board,
  postedAt: (p.published_at ?? p.created_at).toISOString(),
  closesAt: p.closes_at?.toISOString() ?? null,
  takenDown: p.taken_down_at
    ? { at: p.taken_down_at.toISOString(), reason: p.taken_down_reason ?? '', by: p.taken_down_by_label ?? '' }
    : null,
});

const toReport = (r: ReportRow): PlatformReportDto => ({
  id: r.id,
  posting: { id: r.posting_id, slug: r.posting_slug, title: r.posting_title, status: r.posting_status },
  school: { id: r.school_tenant_id, name: r.school_name },
  reason: r.reason,
  details: r.details,
  status: r.status,
  createdAt: r.created_at.toISOString(),
  decidedAt: r.decided_at?.toISOString() ?? null,
  decidedBy: r.decided_by_label,
  decisionNote: r.decision_note,
});

const offsetOf = (cursor: string | undefined): number => (cursor ? Number(cursor.slice(1)) : 0);

function pageOf<R extends { total: string }, D>(rows: R[], offset: number, limit: number, view: (row: R) => D): { items: D[]; total: number; nextCursor: string | null } {
  const total = Number(rows[0]?.total ?? 0);
  return { items: rows.map(view), total, nextCursor: offset + limit < total ? `o${offset + limit}` : null };
}

function requireLabel(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.actorLabel ?? 'Realtime Schools';
}

/**
 * Our side of the careers network (S4-PLT-04): every posting across schools, and
 * the decision to take one down or close a report. The closest thing to it is the
 * course moderation queue (S4-API-19), and it follows that: a decision is written
 * in the school's own trail, in a transaction in the school's tenant whose id comes
 * from the posting and never from a request; the operator is named there as
 * "Realtime Schools moderation"; and who reported is not on any answer.
 *
 * Reads go through the definers of migration 0269, which answer only a session in
 * the platform tenant. The guard on the routes says the same first.
 */
@Injectable()
export class CareersOversightService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
  ) {}

  // ---------------------------------------------------------------- postings

  async postings(query: PlatformPostingQuery): Promise<PlatformPostingPageDto> {
    const limit = query.limit ?? PAGE;
    const offset = offsetOf(query.cursor);
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<PostingRow>(
        'SELECT * FROM app_platform_careers_postings(NULL, $1, $2, $3, $4, $5)',
        [query.status ?? 'live', query.q ?? null, limit, offset, showsSandboxSchools()],
      );
      return pageOf(rows, offset, limit, toPosting);
    });
  }

  private async posting(id: string): Promise<PostingRow> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<PostingRow>('SELECT * FROM app_platform_careers_postings($1, NULL, NULL, NULL, NULL, $2)', [id, showsSandboxSchools()]);
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such posting.');
    return row;
  }

  /**
   * Three trails, in one order: the school's transaction stays open while the
   * notice and our own record commit, so if either fails the take-down rolls back
   * with nothing said and can simply be tried again. Taking the row in that first
   * transaction is also what makes a second operator's click a 409.
   *
   * What the school gets is the operator's reason, on the posting, for those who
   * hold careers: the banner reaches parents and pupils too, so it does not carry it.
   * Nothing of any report reaches the school.
   */
  async takeDown(id: string, reason: string): Promise<PlatformPostingDto> {
    const label = requireLabel();
    const before = await this.posting(id);
    if (before.status === 'taken_down') throw new ConflictException('This posting is taken down already.');

    await this.db.mutateAsTenant(
      { tenantId: before.tenant_id, actorLabel: `Realtime Schools moderation: ${label}`, requestId: currentRequestId() },
      async (client, audit) => {
        const done = await client.query(
          `UPDATE careers_posting
              SET status = 'taken_down', closed_at = NULL, taken_down_at = now(), taken_down_reason = $2,
                  taken_down_by_label = $3, updated_at = now()
            WHERE id = $1 AND status IN ('published', 'closed')`,
          [id, reason, label],
        );
        if (!done.rowCount) throw new ConflictException('This posting is taken down already.');
        // Live applicants are told on My applications (S4-API-54); the school keeps them all.
        const told = await client.query(
          `UPDATE careers_application SET posting_removed_at = now(), updated_at = now()
            WHERE posting_id = $1 AND posting_removed_at IS NULL
              AND status IN ('submitted', 'viewed', 'shortlisted', 'interview', 'offered')`,
          [id],
        );
        audit({
          action: 'careers_posting.taken_down',
          entityType: 'careers_posting',
          entityId: id,
          branchId: before.branch_id,
          reason,
          summary: `Realtime Schools took down the posting "${before.title}"; its applications stay`,
          before: { status: before.status },
          after: { status: 'taken_down', applicantsTold: told.rowCount ?? 0 },
        });

        await this.db.mutate(async (own, ownAudit) => {
          await noticeToSchool(own, ownAudit, {
            schoolId: before.tenant_id,
            schoolName: before.school_name,
            title: 'A careers posting was taken down',
            body: `Realtime Schools took "${before.title}" off the careers network. The reason is on the posting, in Careers.`,
            endsAt: new Date(Date.now() + NOTICE_DAYS * DAY),
            label,
            why: `posting "${before.title}" taken down`,
          });
          ownAudit({
            action: 'careers_posting.taken_down',
            entityType: 'careers_posting',
            entityId: id,
            reason,
            summary: `"${before.title}" of ${before.school_name} taken down`,
            before: { status: before.status },
            after: { status: 'taken_down', schoolId: before.tenant_id, applicants: Number(before.applicants), openReports: Number(before.open_reports) },
          });
        });

        if (Number(before.open_reports) > 0) await this.closeReportsOf(id, before.title, label);
      },
    );
    return toPosting(await this.posting(id));
  }

  private async closeReportsOf(postingId: string, title: string, label: string): Promise<void> {
    const open = await this.open.ids();
    await this.db.mutateAsTenant({ tenantId: open.tenantId, actorLabel: label, requestId: currentRequestId() }, async (client, audit) => {
      const closed = await client.query(
        `UPDATE careers_posting_report
            SET status = 'actioned', decided_at = now(), decided_by_label = $2,
                decision_note = 'Closed with the take-down of the posting.'
          WHERE posting_id = $1 AND status = 'open'`,
        [postingId, label],
      );
      audit({
        action: 'careers_posting_report.closed_with_take_down',
        entityType: 'careers_posting',
        entityId: postingId,
        branchId: open.branchId,
        summary: `${closed.rowCount ?? 0} report(s) on "${title}" closed with its take-down`,
        after: { closed: closed.rowCount ?? 0 },
      });
    });
  }

  // ----------------------------------------------------------------- reports

  async reports(query: PlatformReportQuery): Promise<PlatformReportPageDto> {
    const limit = query.limit ?? PAGE;
    const offset = offsetOf(query.cursor);
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<ReportRow>('SELECT * FROM app_platform_careers_reports(NULL, $1, $2, $3)', [query.status ?? 'open', limit, offset]);
      return pageOf(rows, offset, limit, toReport);
    });
  }

  private report(client: PoolClient, id: string): Promise<ReportRow | undefined> {
    return client.query<ReportRow>('SELECT * FROM app_platform_careers_reports($1, NULL, NULL, NULL)', [id]).then((r) => r.rows[0]);
  }

  /**
   * Written only in the open tenant, unlike a report on a course (S4-API-19): a
   * school that has one applicant could work out who complained, if it were told
   * that a report had been dismissed.
   */
  async closeReport(id: string, outcome: (typeof REPORT_OUTCOMES)[number], note: string): Promise<PlatformReportDto> {
    const label = requireLabel();
    const row = await this.db.withCurrentTenant((client) => this.report(client, id));
    if (!row) throw new NotFoundException('No such report.');
    if (row.status !== 'open') throw new ConflictException(`That report is ${row.status}.`);
    if (outcome === 'actioned' && row.posting_status !== 'taken_down') {
      throw new ConflictException('This posting is still up. Take it down, which closes its reports.');
    }
    const open = await this.open.ids();
    await this.db.mutateAsTenant({ tenantId: open.tenantId, actorLabel: label, requestId: currentRequestId() }, async (client, audit) => {
      const done = await client.query(
        `UPDATE careers_posting_report
            SET status = $2, decided_at = now(), decided_by_label = $3, decision_note = $4
          WHERE id = $1 AND status = 'open'`,
        [id, outcome, label, note],
      );
      if (!done.rowCount) throw new ConflictException('That report was closed already.');
      audit({
        action: `careers_posting_report.${outcome}`,
        entityType: 'careers_posting_report',
        entityId: id,
        branchId: open.branchId,
        reason: note,
        summary: `A report on "${row.posting_title}" of ${row.school_name} ${outcome}`,
        after: { postingId: row.posting_id, outcome },
      });
    });
    const closed = await this.db.withCurrentTenant((client) => this.report(client, id));
    return toReport(closed as ReportRow);
  }
}
