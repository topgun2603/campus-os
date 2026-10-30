import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { currentContext, runInTenantContext } from '../database/tenant-context';
import type { SubmissionRow } from '../learning/assignments.service';
import { AssignmentsService, SUBMISSION_COLUMNS } from '../learning/assignments.service';
import { pageWindow } from '../common/paging';
import type {
  AssignmentInboxItem,
  AssignmentInboxPage,
  AssignmentInboxQuery,
  AssignmentSubmissionDetail,
  ReviewAssignmentSubmission,
} from '../learning/learning.dto';
import { OpenTenant } from '../open/open-tenant';
import { NetworkPlaybackService } from './network-playback.service';

interface Located {
  row: SubmissionRow;
  source: 'school' | 'network';
  storeTenantId: string;
}

/**
 * A teacher's assignment inbox (S4-API-33): their own school's learners'
 * work, and the network's for their courses - one list, one review.
 *
 * Network work is kept in the open tenant; it is read here only where it
 * names this tenant as its seller, and a network learner is the order's
 * buyer reference, nothing more (C6). A pass on network work finishes the
 * lesson for the buyer through the network's own progress record.
 */
@Injectable()
export class AssignmentInboxService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly assignments: AssignmentsService,
    private readonly playback: NetworkPlaybackService,
  ) {}

  /**
   * One page of the inbox (S4-PUB-22). The work lives in two tenants - a
   * school's own learners in the teacher's, marketplace buyers in the open
   * tenant - so the two are read, merged, and then filtered, counted, sorted
   * and paged here: still the server's work, never the browser's. Each count
   * is taken with every filter but its own, so a filter shows what choosing
   * it would leave.
   */
  async page(query: AssignmentInboxQuery): Promise<AssignmentInboxPage> {
    const all = await this.inbox(query.state);
    const words = (query.q ?? '').trim().toLowerCase();
    const day = (iso: string): string =>
      new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 10); // India time
    const keep = (x: AssignmentInboxItem, skip: 'state' | 'source' | null): boolean =>
      (skip === 'state' || !query.states?.length || query.states.includes(x.state)) &&
      (skip === 'source' || !query.source || x.source === query.source) &&
      (!query.from || day(x.submittedAt) >= query.from) &&
      (!query.to || day(x.submittedAt) <= query.to) &&
      (!words || x.assignmentTitle.toLowerCase().includes(words) || x.learner.toLowerCase().includes(words));

    const matching = all.filter((x) => keep(x, null));
    const byState = all.filter((x) => keep(x, 'state'));
    const bySource = all.filter((x) => keep(x, 'source'));
    const count = <T>(list: AssignmentInboxItem[], pick: (x: AssignmentInboxItem) => T, value: T) =>
      list.filter((x) => pick(x) === value).length;

    const sort = query.sort ?? 'waiting_first';
    if (sort !== 'waiting_first') {
      matching.sort((a, b) =>
        sort === 'newest'
          ? b.submittedAt.localeCompare(a.submittedAt)
          : sort === 'oldest'
            ? a.submittedAt.localeCompare(b.submittedAt)
            : a.assignmentTitle.localeCompare(b.assignmentTitle) || b.submittedAt.localeCompare(a.submittedAt),
      );
    }
    const w = pageWindow(query);
    return {
      items: matching.slice(w.offset, w.offset + w.limit),
      total: matching.length,
      page: w.page,
      pageSize: w.pageSize,
      facets: {
        state: {
          submitted: count(byState, (x) => x.state, 'submitted'),
          needs_work: count(byState, (x) => x.state, 'needs_work'),
          passed: count(byState, (x) => x.state, 'passed'),
        },
        source: {
          school: count(bySource, (x) => x.source, 'school'),
          network: count(bySource, (x) => x.source, 'network'),
        },
      },
    };
  }

  async inbox(state: 'waiting' | 'reviewed' | undefined): Promise<AssignmentInboxItem[]> {
    const me = caller();
    const stateSql = state === 'waiting' ? "AND s.state = 'submitted'" : state === 'reviewed' ? "AND s.state <> 'submitted'" : '';
    const own = await this.db.withTenant(me.tenantId, async (client) => {
      const { rows } = await client.query<SubmissionRow & { title: string; learner_name: string | null; file_count: number }>(
        `SELECT ${prefixed('s')}, ci.title, u.full_name AS learner_name,
                (SELECT count(*)::int FROM assignment_file f WHERE f.submission_id = s.id) AS file_count
           FROM assignment_submission s
           JOIN content_item ci ON ci.id = s.assignment_content_id
           LEFT JOIN app_user u ON u.id = s.learner_user_id
          WHERE s.purchase_id IS NULL ${stateSql}
          ORDER BY s.submitted_at DESC
          LIMIT 5000`,
      );
      return rows;
    });
    const open = await this.open.ids();
    const network = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query<SubmissionRow & { file_count: number }>(
        `SELECT ${prefixed('s')}, (SELECT count(*)::int FROM assignment_file f WHERE f.submission_id = s.id) AS file_count
           FROM assignment_submission s
          WHERE s.seller_tenant_id = $1 ${stateSql}
          ORDER BY s.submitted_at DESC
          LIMIT 5000`,
        [me.tenantId],
      );
      return rows;
    });
    const titles = await this.titles(me.tenantId, network.map((r) => r.assignment_content_id));
    const items: AssignmentInboxItem[] = [
      ...own.map((r) => toItem(r, 'school', r.title, r.learner_name ?? 'A learner', r.file_count)),
      ...network
        .filter((r) => titles.has(r.assignment_content_id))
        .map((r) => toItem(r, 'network', titles.get(r.assignment_content_id) as string, `Buyer ${r.buyer_ref ?? ''}`.trim(), r.file_count)),
    ];
    // Waiting first, oldest waiting first; then reviewed, latest first.
    return items.sort((a, b) =>
      a.state === 'submitted' && b.state !== 'submitted'
        ? -1
        : b.state === 'submitted' && a.state !== 'submitted'
          ? 1
          : a.state === 'submitted'
            ? a.submittedAt.localeCompare(b.submittedAt)
            : b.submittedAt.localeCompare(a.submittedAt),
    );
  }

  async detail(id: string): Promise<AssignmentSubmissionDetail> {
    const me = caller();
    const found = await this.locate(me.tenantId, id);
    return this.toDetail(me.tenantId, found);
  }

  async review(id: string, body: ReviewAssignmentSubmission): Promise<AssignmentSubmissionDetail> {
    const me = caller();
    const found = await this.locate(me.tenantId, id);
    const feedback = body.feedback?.trim() || null;
    const row = await this.assignments.reviewAt(found.storeTenantId, id, me.label, body.decision, feedback, body.scorePct ?? null);
    if (found.source === 'network') {
      // The teacher's own trail as well: the review was written in the open tenant.
      await this.db.mutate((_client, audit) => {
        audit({
          action: 'assignment_submission.reviewed',
          entityType: 'assignment_submission',
          entityId: id,
          summary: `A network learner's round ${row.round}: ${body.decision === 'passed' ? 'passed' : 'needs work'}`,
          after: { decision: body.decision, buyerRef: row.buyer_ref, assignmentContentId: row.assignment_content_id },
        });
        return Promise.resolve();
      });
      if (body.decision === 'passed' && row.purchase_id) {
        await runInTenantContext({ tenantId: found.storeTenantId, userId: row.learner_user_id, actorLabel: me.label }, () =>
          this.playback.record(row.learner_user_id, row.purchase_id as string, {
            packets: [{ contentItemId: row.assignment_content_id, completed: true, clientTs: new Date().toISOString(), idempotencyKey: `assignment-pass:${id}` }],
          }),
        );
      }
    }
    return this.toDetail(me.tenantId, { ...found, row });
  }

  // ---------------------------------------------------------------- inside

  /** This tenant's own submission, or network work for one of its assignments; anything else is not found. */
  private async locate(tenantId: string, id: string): Promise<Located> {
    const own = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<SubmissionRow>(`SELECT ${SUBMISSION_COLUMNS} FROM assignment_submission WHERE id = $1 AND purchase_id IS NULL`, [id]);
      return rows[0];
    });
    if (own) return { row: own, source: 'school', storeTenantId: tenantId };
    const open = await this.open.ids();
    const network = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query<SubmissionRow>(`SELECT ${SUBMISSION_COLUMNS} FROM assignment_submission WHERE id = $1 AND seller_tenant_id = $2`, [id, tenantId]);
      return rows[0];
    });
    if (!network) throw new NotFoundException('No such submission.');
    return { row: network, source: 'network', storeTenantId: open.tenantId };
  }

  private async toDetail(tenantId: string, found: Located): Promise<AssignmentSubmissionDetail> {
    const { row } = found;
    const meta = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ title: string; brief: string | null; learner_name: string | null }>(
        `SELECT ci.title, d.brief,
                (SELECT u.full_name FROM app_user u WHERE u.id = $2) AS learner_name
           FROM content_item ci LEFT JOIN assignment_definition d ON d.content_item_id = ci.id
          WHERE ci.id = $1`,
        [row.assignment_content_id, found.source === 'school' ? row.learner_user_id : null],
      );
      return rows[0];
    });
    if (!meta) throw new NotFoundException('No such submission.');
    const files = (await this.assignments.filesOf(found.storeTenantId, [row.id], `teacher:${tenantId}`)).get(row.id) ?? [];
    return {
      ...toItem(row, found.source, meta.title, found.source === 'school' ? (meta.learner_name ?? 'A learner') : `Buyer ${row.buyer_ref ?? ''}`.trim(), files.length),
      brief: meta.brief ?? '',
      body: row.body,
      files,
      feedback: row.feedback,
      scorePct: row.score_pct,
      reviewedBy: row.reviewed_by_label,
    };
  }

  private async titles(tenantId: string, ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; title: string }>("SELECT id, title FROM content_item WHERE id = ANY($1::uuid[]) AND kind = 'assignment'", [
        [...new Set(ids)],
      ]);
      return new Map(rows.map((r) => [r.id, r.title]));
    });
  }
}

function caller(): { tenantId: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, label: context.actorLabel ?? 'A teacher' };
}

const prefixed = (alias: string): string =>
  SUBMISSION_COLUMNS.split(',')
    .map((c) => `${alias}.${c.trim()}`)
    .join(', ');

function toItem(r: SubmissionRow, source: 'school' | 'network', title: string, learner: string, fileCount: number): AssignmentInboxItem {
  return {
    id: r.id,
    source,
    assignmentId: r.assignment_content_id,
    assignmentTitle: title,
    learner,
    round: r.round,
    state: r.state,
    fileCount,
    submittedAt: r.submitted_at.toISOString(),
    reviewedAt: r.reviewed_at?.toISOString() ?? null,
  };
}
