import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { likePattern, pageWindow, sqlArgs } from '../common/paging';
import { DatabaseService } from '../database/database.service';
import { currentContext, type RequestContext } from '../database/tenant-context';
import { firstName } from '../market/reviews.service';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import type {
  AskDoubtDto,
  CommentOnDoubtDto,
  CreatorDoubt,
  CreatorDoubtPage,
  CreatorDoubtQuery,
  DoubtComment,
  DoubtPage,
  DoubtQuery,
  DoubtReport,
  DoubtReportPage,
  DoubtReportQuery,
  DoubtSummary,
  DoubtThread,
  HideDoubtDto,
  MarkAnswerDto,
  ReportDoubtDto,
} from './doubts.dto';
import { NetworkPlaybackService } from './network-playback.service';
import { NetworkStoreService } from './network-store.service';

const DOUBT_COLUMNS = `
  d.id, d.entry_id, d.user_id, d.author_name, d.lesson_id, d.lesson_title, d.title, d.body, d.status,
  d.answered_comment_id, d.comment_count, d.created_at, d.last_activity_at, e.title AS course_title, e.seller_name`;

interface DoubtRow {
  id: string;
  entry_id: string;
  user_id: string;
  author_name: string;
  lesson_id: string | null;
  lesson_title: string | null;
  title: string;
  body: string;
  status: 'visible' | 'hidden';
  answered_comment_id: string | null;
  comment_count: number;
  created_at: Date;
  last_activity_at: Date;
  course_title: string;
  seller_name: string;
}

interface CommentRow {
  id: string;
  author_kind: 'buyer' | 'creator';
  user_id: string | null;
  author_name: string;
  body: string;
  created_at: Date;
}

interface Held {
  id: string;
  branch_id: string;
  entry_id: string;
  seller_tenant_id: string;
}

const ORDER = {
  active: 'd.last_activity_at DESC',
  newest: 'd.created_at DESC',
  oldest: 'd.created_at ASC',
  most_comments: 'd.comment_count DESC, d.last_activity_at DESC',
} as const;

function summary(r: DoubtRow, me: string | null): DoubtSummary {
  return {
    id: r.id,
    title: r.title,
    body: r.body,
    authorName: r.author_name,
    mine: me !== null && r.user_id === me,
    lessonId: r.lesson_id,
    lessonTitle: r.lesson_title,
    commentCount: r.comment_count,
    answered: r.answered_comment_id !== null,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    lastActivityAt: r.last_activity_at.toISOString(),
  };
}

const creatorDoubt = (r: DoubtRow): CreatorDoubt => ({ ...summary(r, null), entryId: r.entry_id, courseTitle: r.course_title });

/**
 * Course doubts (S4-API-35). A buyer asks on the course they hold, perhaps
 * about one lesson; the creator and the course's other buyers comment; the
 * asker or the creator marks the comment that answered it. Everything is in
 * the open tenant and read only by the course's buyers and its creator. A
 * buyer is shown by first name; the creator by their seller name, marked.
 *
 * Every write has an idempotency key, so the app's offline queue can replay
 * one safely: a replay answers what the first write made, and writes nothing.
 */
@Injectable()
export class DoubtsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly playback: NetworkPlaybackService,
    private readonly store: NetworkStoreService,
  ) {}

  // ================================================================ buyers

  async list(purchaseId: string, query: DoubtQuery): Promise<DoubtPage> {
    const me = this.userId();
    await this.reconcile(me, purchaseId);
    return this.db.withCurrentTenant(async (client) => {
      const held = await this.held(client, purchaseId, me);
      return this.page(client, query, (arg, skipAnswered) => {
        const where = [`d.entry_id = ${arg(held.entry_id)}`, `(d.status = 'visible' OR d.user_id = ${arg(me)})`];
        if (query.lessonId) where.push(`d.lesson_id = ${arg(query.lessonId)}`);
        if (query.mine) where.push(`d.user_id = ${arg(me)}`);
        if (!skipAnswered && query.answered !== undefined)
          where.push(query.answered ? 'd.answered_comment_id IS NOT NULL' : 'd.answered_comment_id IS NULL');
        const q = likePattern(query.q);
        if (q) {
          const p = arg(q);
          where.push(`(d.title ILIKE ${p} OR d.body ILIKE ${p} OR d.lesson_title ILIKE ${p})`);
        }
        return where;
      }, (r) => summary(r, me));
    });
  }

  async ask(purchaseId: string, body: AskDoubtDto): Promise<DoubtThread> {
    const me = this.userId();
    await this.reconcile(me, purchaseId);
    const key = body.idempotencyKey.trim();
    const replay = await this.db.withCurrentTenant((client) =>
      client.query<{ id: string }>('SELECT id FROM market_doubt WHERE user_id = $1 AND idempotency_key = $2', [me, key]),
    );
    if (replay.rows[0]) return this.thread(purchaseId, replay.rows[0].id);

    // The lesson, if named, must be one of this course's, read through the
    // buyer's live seat at the seller; its title is kept as it was.
    let lesson: { id: string; title: string } | null = null;
    if (body.lessonId) {
      const { lessons } = await this.playback.lessons(me, purchaseId);
      const found = lessons.find((l) => l.contentItemId === body.lessonId);
      if (!found) throw new NotFoundException('No such lesson in this course.');
      lesson = { id: found.contentItemId, title: found.title };
    }

    const id = await this.db.mutate(async (client, audit) => {
      const held = await this.held(client, purchaseId, me);
      const name = await client.query<{ full_name: string }>('SELECT full_name FROM app_user WHERE id = $1', [me]);
      const made = await client.query<{ id: string }>(
        `INSERT INTO market_doubt (tenant_id, branch_id, entry_id, seller_tenant_id, purchase_id, user_id, author_name,
                                   lesson_id, lesson_title, title, body, idempotency_key)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (tenant_id, user_id, idempotency_key) DO NOTHING
         RETURNING id`,
        [held.branch_id, held.entry_id, held.seller_tenant_id, held.id, me, firstName(name.rows[0]?.full_name ?? ''),
         lesson?.id ?? null, lesson?.title ?? null, body.title.trim(), body.body.trim(), key],
      );
      const doubtId = made.rows[0]?.id ?? (
        await client.query<{ id: string }>('SELECT id FROM market_doubt WHERE user_id = $1 AND idempotency_key = $2', [me, key])
      ).rows[0]!.id;
      audit({
        action: made.rows[0] ? 'market_doubt.asked' : 'market_doubt.replayed',
        entityType: 'market_doubt',
        entityId: doubtId,
        branchId: held.branch_id,
        summary: `Doubt: "${body.title.trim().slice(0, 80)}"`,
      });
      return doubtId;
    });
    return this.thread(purchaseId, id);
  }

  async thread(purchaseId: string, doubtId: string): Promise<DoubtThread> {
    const me = this.userId();
    await this.reconcile(me, purchaseId);
    return this.db.withCurrentTenant(async (client) => {
      const held = await this.held(client, purchaseId, me);
      const row = await this.doubt(client, doubtId, held.entry_id, me);
      return this.withComments(client, row, me, row.user_id === me);
    });
  }

  async comment(purchaseId: string, doubtId: string, body: CommentOnDoubtDto): Promise<DoubtThread> {
    const me = this.userId();
    await this.reconcile(me, purchaseId);
    await this.db.mutate(async (client, audit) => {
      const held = await this.held(client, purchaseId, me);
      const row = await this.doubt(client, doubtId, held.entry_id, me);
      if (row.status === 'hidden') throw new ConflictException('This doubt was taken down.');
      const name = await client.query<{ full_name: string }>('SELECT full_name FROM app_user WHERE id = $1', [me]);
      await this.addComment(client, audit, held.branch_id, doubtId, 'buyer', me, firstName(name.rows[0]?.full_name ?? ''), body);
    });
    return this.thread(purchaseId, doubtId);
  }

  async markAnswer(purchaseId: string, doubtId: string, body: MarkAnswerDto): Promise<DoubtThread> {
    const me = this.userId();
    await this.reconcile(me, purchaseId);
    await this.db.mutate(async (client, audit) => {
      const held = await this.held(client, purchaseId, me);
      const row = await this.doubt(client, doubtId, held.entry_id, me);
      if (row.user_id !== me) throw new ForbiddenException('Only the person who asked, or the teacher, marks the answer.');
      await this.setAnswer(client, audit, held.branch_id, doubtId, body.commentId, 'The asker');
    });
    return this.thread(purchaseId, doubtId);
  }

  async report(purchaseId: string, doubtId: string, body: ReportDoubtDto): Promise<{ id: string; status: 'open' }> {
    const me = this.userId();
    await this.reconcile(me, purchaseId);
    return this.db.mutate(async (client, audit) => {
      const held = await this.held(client, purchaseId, me);
      await this.doubt(client, doubtId, held.entry_id, me);
      if (body.commentId) {
        const c = await client.query('SELECT 1 FROM market_doubt_comment WHERE id = $1 AND doubt_id = $2', [body.commentId, doubtId]);
        if (!c.rows[0]) throw new NotFoundException('No such comment.');
      }
      const made = await client.query<{ id: string }>(
        `INSERT INTO market_doubt_report (tenant_id, branch_id, doubt_id, comment_id, reporter_user_id, reason, details)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [held.branch_id, doubtId, body.commentId ?? null, me, body.reason, body.details?.trim() || null],
      );
      const id = made.rows[0]?.id;
      if (!id) throw new ConflictException('You have reported this already; we are looking at it.');
      audit({
        action: 'market_doubt.reported',
        entityType: 'market_doubt_report',
        entityId: id,
        branchId: held.branch_id,
        summary: `Report: ${body.reason}`,
        after: { doubtId, commentId: body.commentId ?? null },
      });
      return { id, status: 'open' as const };
    });
  }

  // ================================================================ the creator

  async forCreator(query: CreatorDoubtQuery): Promise<CreatorDoubtPage> {
    const seller = this.tenantId();
    const open = await this.open.ids();
    return this.db.withTenant(open.tenantId, (client) =>
      this.page(client, query, (arg, skipAnswered) => {
        const where = [`d.seller_tenant_id = ${arg(seller)}`];
        if (query.entryId) where.push(`d.entry_id = ${arg(query.entryId)}`);
        if (query.lessonId) where.push(`d.lesson_id = ${arg(query.lessonId)}`);
        if (!skipAnswered && query.answered !== undefined)
          where.push(query.answered ? 'd.answered_comment_id IS NOT NULL' : 'd.answered_comment_id IS NULL');
        if (query.from) where.push(`(d.created_at AT TIME ZONE 'Asia/Kolkata')::date >= ${arg(query.from)}::date`);
        if (query.to) where.push(`(d.created_at AT TIME ZONE 'Asia/Kolkata')::date <= ${arg(query.to)}::date`);
        const q = likePattern(query.q);
        if (q) {
          const p = arg(q);
          where.push(`(d.title ILIKE ${p} OR d.body ILIKE ${p} OR e.title ILIKE ${p} OR d.lesson_title ILIKE ${p})`);
        }
        return where;
      }, creatorDoubt),
    );
  }

  async creatorThread(doubtId: string): Promise<DoubtThread & { entryId: string; courseTitle: string }> {
    const seller = this.tenantId();
    const open = await this.open.ids();
    return this.db.withTenant(open.tenantId, async (client) => {
      const row = await this.sellersDoubt(client, doubtId, seller);
      return { ...(await this.withComments(client, row, null, true)), entryId: row.entry_id, courseTitle: row.course_title };
    });
  }

  async creatorComment(doubtId: string, body: CommentOnDoubtDto): Promise<DoubtThread & { entryId: string; courseTitle: string }> {
    const seller = this.tenantId();
    const label = currentContext()?.actorLabel ?? 'The creator';
    const open = await this.open.ids();
    await this.db.mutateAsTenant(this.asOpen(open.tenantId, label), async (client, audit) => {
      const row = await this.sellersDoubt(client, doubtId, seller);
      if (row.status === 'hidden') throw new ConflictException('This doubt was taken down.');
      await this.addComment(client, audit, open.branchId, doubtId, 'creator', null, row.seller_name, body);
    });
    return this.creatorThread(doubtId);
  }

  async creatorMarkAnswer(doubtId: string, body: MarkAnswerDto): Promise<DoubtThread & { entryId: string; courseTitle: string }> {
    const seller = this.tenantId();
    const label = currentContext()?.actorLabel ?? 'The creator';
    const open = await this.open.ids();
    await this.db.mutateAsTenant(this.asOpen(open.tenantId, label), async (client, audit) => {
      await this.sellersDoubt(client, doubtId, seller);
      await this.setAnswer(client, audit, open.branchId, doubtId, body.commentId, label);
    });
    return this.creatorThread(doubtId);
  }

  // ================================================================ the platform

  async reports(query: DoubtReportQuery): Promise<DoubtReportPage> {
    const open = await this.open.ids();
    const w = pageWindow(query);
    const status = query.status ?? 'open';
    return this.db.withTenant(open.tenantId, async (client) => {
      const filter = status === 'all' ? 'TRUE' : 'r.status = $1';
      const params = status === 'all' ? [] : [status];
      const count = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM market_doubt_report r WHERE ${filter}`, params);
      const { rows } = await client.query<{
        id: string;
        doubt_id: string;
        comment_id: string | null;
        reason: string;
        details: string | null;
        status: string;
        created_at: Date;
        course_title: string;
        seller_name: string;
        text: string;
      }>(
        `SELECT r.id, r.doubt_id, r.comment_id, r.reason, r.details, r.status, r.created_at,
                e.title AS course_title, e.seller_name,
                coalesce(c.body, d.title || E'\\n\\n' || d.body) AS text
           FROM market_doubt_report r
           JOIN market_doubt d ON d.id = r.doubt_id
           JOIN network_catalogue_entry e ON e.id = d.entry_id
           LEFT JOIN market_doubt_comment c ON c.id = r.comment_id
          WHERE ${filter}
          ORDER BY r.created_at, r.id
          LIMIT ${w.limit} OFFSET ${w.offset}`,
        params,
      );
      const items: DoubtReport[] = rows.map((r) => ({
        id: r.id,
        doubtId: r.doubt_id,
        commentId: r.comment_id,
        courseTitle: r.course_title,
        sellerName: r.seller_name,
        text: r.text,
        reason: r.reason,
        details: r.details,
        status: r.status,
        createdAt: r.created_at.toISOString(),
      }));
      return { items, total: count.rows[0]?.n ?? 0, page: w.page, pageSize: w.pageSize };
    });
  }

  /** Hide a doubt, or one comment, with a reason; the open reports on it are actioned. */
  async hide(doubtId: string, commentId: string | null, body: HideDoubtDto): Promise<{ hidden: true }> {
    const label = currentContext()?.actorLabel ?? 'The platform';
    const open = await this.open.ids();
    const reason = body.reason.trim();
    await this.db.mutateAsTenant(this.asOpen(open.tenantId, label), async (client, audit) => {
      if (commentId) {
        const done = await client.query(
          `UPDATE market_doubt_comment SET status = 'hidden', hidden_reason = $3, hidden_by_label = $4, hidden_at = now()
            WHERE id = $1 AND doubt_id = $2 AND status = 'visible'`,
          [commentId, doubtId, reason, label],
        );
        if (done.rowCount === 0) throw new NotFoundException('No such comment, or it is hidden already.');
        // A hidden comment is no longer the answer, nor counted.
        await client.query(
          `UPDATE market_doubt
              SET comment_count = greatest(comment_count - 1, 0),
                  answered_comment_id = CASE WHEN answered_comment_id = $2 THEN NULL ELSE answered_comment_id END,
                  answered_at = CASE WHEN answered_comment_id = $2 THEN NULL ELSE answered_at END,
                  updated_at = now()
            WHERE id = $1`,
          [doubtId, commentId],
        );
      } else {
        const done = await client.query(
          `UPDATE market_doubt SET status = 'hidden', hidden_reason = $2, hidden_by_label = $3, hidden_at = now(), updated_at = now()
            WHERE id = $1 AND status = 'visible'`,
          [doubtId, reason, label],
        );
        if (done.rowCount === 0) throw new NotFoundException('No such doubt, or it is hidden already.');
      }
      await client.query(
        `UPDATE market_doubt_report SET status = 'actioned', decided_by_label = $3, decided_at = now(), decision_note = $4
          WHERE doubt_id = $1 AND status = 'open' AND ($2::uuid IS NULL OR comment_id = $2)`,
        [doubtId, commentId, label, reason],
      );
      audit({
        action: commentId ? 'market_doubt.comment_hidden' : 'market_doubt.hidden',
        entityType: commentId ? 'market_doubt_comment' : 'market_doubt',
        entityId: commentId ?? doubtId,
        branchId: open.branchId,
        reason,
        summary: commentId ? 'A comment on a doubt was hidden' : 'A doubt was hidden',
      });
    });
    return { hidden: true };
  }

  async dismissReport(reportId: string, body: HideDoubtDto): Promise<{ status: 'dismissed' }> {
    const label = currentContext()?.actorLabel ?? 'The platform';
    const open = await this.open.ids();
    await this.db.mutateAsTenant(this.asOpen(open.tenantId, label), async (client, audit) => {
      const done = await client.query(
        `UPDATE market_doubt_report SET status = 'dismissed', decided_by_label = $2, decided_at = now(), decision_note = $3
          WHERE id = $1 AND status = 'open'`,
        [reportId, label, body.reason.trim()],
      );
      if (done.rowCount === 0) throw new ConflictException('No open report like that.');
      audit({
        action: 'market_doubt.report_dismissed',
        entityType: 'market_doubt_report',
        entityId: reportId,
        branchId: open.branchId,
        reason: body.reason.trim(),
        summary: 'A report on a doubt was dismissed',
      });
    });
    return { status: 'dismissed' };
  }

  // ================================================================ shared

  private async page<T>(
    client: PoolClient,
    query: { sort?: keyof typeof ORDER; page?: number; pageSize?: number },
    build: (arg: (v: unknown) => string, skipAnswered: boolean) => string[],
    map: (r: DoubtRow) => T,
  ): Promise<{ items: T[]; total: number; page: number; pageSize: number; facets: { answered: number; unanswered: number } }> {
    const w = pageWindow(query);
    const from = `FROM market_doubt d JOIN network_catalogue_entry e ON e.id = d.entry_id`;
    const main = sqlArgs();
    const where = build(main.arg, false).join(' AND ');
    const total = await client.query<{ n: number }>(`SELECT count(*)::int AS n ${from} WHERE ${where}`, main.params);
    const limit = main.arg(w.limit);
    const offset = main.arg(w.offset);
    const rows = await client.query<DoubtRow>(
      `SELECT ${DOUBT_COLUMNS} ${from} WHERE ${where} ORDER BY ${ORDER[query.sort ?? 'active']}, d.id LIMIT ${limit} OFFSET ${offset}`,
      main.params,
    );
    const f = sqlArgs();
    const counts = await client.query<{ answered: boolean; n: number }>(
      `SELECT (d.answered_comment_id IS NOT NULL) AS answered, count(*)::int AS n ${from} WHERE ${build(f.arg, true).join(' AND ')} GROUP BY 1`,
      f.params,
    );
    return {
      items: rows.rows.map(map),
      total: total.rows[0]?.n ?? 0,
      page: w.page,
      pageSize: w.pageSize,
      facets: {
        answered: counts.rows.find((r) => r.answered)?.n ?? 0,
        unanswered: counts.rows.find((r) => !r.answered)?.n ?? 0,
      },
    };
  }

  private async withComments(client: PoolClient, row: DoubtRow, me: string | null, mayMark: boolean): Promise<DoubtThread> {
    const { rows } = await client.query<CommentRow>(
      `SELECT id, author_kind, user_id, author_name, body, created_at
         FROM market_doubt_comment WHERE doubt_id = $1 AND status = 'visible'
        ORDER BY created_at, id LIMIT 500`,
      [row.id],
    );
    const comments: DoubtComment[] = rows.map((c) => ({
      id: c.id,
      authorKind: c.author_kind,
      authorName: c.author_name,
      mine: me !== null && c.user_id === me,
      body: c.body,
      isAnswer: c.id === row.answered_comment_id,
      createdAt: c.created_at.toISOString(),
    }));
    return { ...summary(row, me), comments, answeredCommentId: row.answered_comment_id, mayMarkAnswer: mayMark };
  }

  private async addComment(
    client: PoolClient,
    audit: (e: { action: string; entityType: string; entityId?: string; branchId?: string; summary?: string }) => void,
    branchId: string,
    doubtId: string,
    kind: 'buyer' | 'creator',
    userId: string | null,
    name: string,
    body: CommentOnDoubtDto,
  ): Promise<void> {
    const made = await client.query<{ id: string }>(
      `INSERT INTO market_doubt_comment (tenant_id, branch_id, doubt_id, author_kind, user_id, author_name, body, idempotency_key)
       VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (tenant_id, doubt_id, author_kind, idempotency_key) DO NOTHING
       RETURNING id`,
      [branchId, doubtId, kind, userId, name, body.body.trim(), body.idempotencyKey.trim()],
    );
    const id = made.rows[0]?.id;
    if (id) {
      await client.query(
        'UPDATE market_doubt SET comment_count = comment_count + 1, last_activity_at = now(), updated_at = now() WHERE id = $1',
        [doubtId],
      );
    }
    audit({
      action: id ? 'market_doubt.commented' : 'market_doubt.comment_replayed',
      entityType: 'market_doubt_comment',
      entityId: id ?? doubtId,
      branchId,
      summary: kind === 'creator' ? 'The creator commented on a doubt' : 'A buyer commented on a doubt',
    });
  }

  private async setAnswer(
    client: PoolClient,
    audit: (e: { action: string; entityType: string; entityId?: string; branchId?: string; summary?: string }) => void,
    branchId: string,
    doubtId: string,
    commentId: string | null,
    label: string,
  ): Promise<void> {
    if (commentId) {
      const c = await client.query(
        "SELECT 1 FROM market_doubt_comment WHERE id = $1 AND doubt_id = $2 AND status = 'visible'",
        [commentId, doubtId],
      );
      if (!c.rows[0]) throw new NotFoundException('No such comment in this doubt.');
    }
    await client.query(
      `UPDATE market_doubt
          SET answered_comment_id = $2, answered_at = CASE WHEN $2::uuid IS NULL THEN NULL ELSE now() END,
              answered_by_label = $3, last_activity_at = now(), updated_at = now()
        WHERE id = $1`,
      [doubtId, commentId, commentId ? label : null],
    );
    audit({
      action: commentId ? 'market_doubt.answered' : 'market_doubt.unanswered',
      entityType: 'market_doubt',
      entityId: doubtId,
      branchId,
      summary: commentId ? `${label} marked the answer` : `${label} took the answer mark off`,
    });
  }

  /**
   * The purchase brought up to date with the seller first: a payment lands at
   * the seller, and the open tenant's copy follows when it is next read.
   */
  private async reconcile(userId: string, purchaseId: string): Promise<void> {
    await this.store.own(userId, purchaseId);
  }

  /** The buyer's own paid purchase; a refunded one no longer opens the doubts. */
  private async held(client: PoolClient, purchaseId: string, userId: string): Promise<Held> {
    const { rows } = await client.query<Held & { status: string }>(
      'SELECT id, branch_id, entry_id, seller_tenant_id, status FROM network_purchase WHERE id = $1 AND user_id = $2',
      [purchaseId, userId],
    );
    const p = rows[0];
    if (!p || p.status !== 'paid') throw new NotFoundException('No such course in your library.');
    return p;
  }

  /** A doubt on this course, seen by a buyer: visible, or their own. */
  private async doubt(client: PoolClient, doubtId: string, entryId: string, me: string): Promise<DoubtRow> {
    const { rows } = await client.query<DoubtRow>(
      `SELECT ${DOUBT_COLUMNS} FROM market_doubt d JOIN network_catalogue_entry e ON e.id = d.entry_id
        WHERE d.id = $1 AND d.entry_id = $2 AND (d.status = 'visible' OR d.user_id = $3)`,
      [doubtId, entryId, me],
    );
    if (!rows[0]) throw new NotFoundException('No such doubt.');
    return rows[0];
  }

  private async sellersDoubt(client: PoolClient, doubtId: string, seller: string): Promise<DoubtRow> {
    const { rows } = await client.query<DoubtRow>(
      `SELECT ${DOUBT_COLUMNS} FROM market_doubt d JOIN network_catalogue_entry e ON e.id = d.entry_id
        WHERE d.id = $1 AND d.seller_tenant_id = $2`,
      [doubtId, seller],
    );
    if (!rows[0]) throw new NotFoundException('No such doubt.');
    return rows[0];
  }

  private userId(): string {
    const id = currentContext()?.userId;
    if (!id) throw new UnauthorizedException('Sign-in required.');
    return id;
  }

  private tenantId(): string {
    const id = currentContext()?.tenantId;
    if (!id) throw new UnauthorizedException('Sign-in required.');
    return id;
  }

  private asOpen(tenantId: string, label: string): RequestContext {
    return { tenantId, actorLabel: label, requestId: currentRequestId() };
  }
}
