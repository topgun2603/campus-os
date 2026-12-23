import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { AuditRecorder } from '../database/audit';
import { currentContext } from '../database/tenant-context';
import { ScopeService } from '../authz/scope.service';
import { schoolDay } from '../dash/dash.service';
import { NotificationsService } from '../notifications/notifications.service';
import type {
  AddCopies,
  CopyView,
  CreateTitle,
  FineState,
  HoldListQuery,
  HoldPage,
  HoldState,
  HoldView,
  ImportCatalogue,
  ImportCatalogueOutcome,
  ImportCatalogueResult,
  ImportCatalogueRow,
  IssueLoan,
  LibraryCampusQuery,
  LibraryOverview,
  LibraryPolicy,
  LoanListQuery,
  LoanPage,
  LoanView,
  NewCopy,
  PlaceHold,
  CreateRack,
  RackList,
  RackQuery,
  RackView,
  ReturnLoan,
  SetLibraryPolicy,
  ShelveCopies,
  ShelveResult,
  StaffBorrowerList,
  StaffBorrowerQuery,
  TitlePage,
  TitleSearchQuery,
  TitleView,
  UpdateRack,
  UpdateTitle,
} from './library.dto';

const NOT_AT_CAMPUS = 'Not permitted at this campus.';
const DEFAULT_POLICY = { loanDays: 14, finePerDayPaise: 100, maxOpenLoans: 3, maxRenewals: 1, holdDays: 3 } as const;
/** In circulation: what a title counts as held. */
const LIVE = ['available', 'on_loan', 'on_hold'] as const;
const MAX_LOAN_DAYS = 180;
const DEFAULT_PAGE_SIZE = 25;

interface Reach {
  readonly everyone: boolean;
  readonly branchIds: readonly string[];
  /** A guardian's own children, and a pupil's own record: matched by the borrower, never by campus (S4-API-129). */
  readonly guardianOf: boolean;
  readonly ownRecord: boolean;
}

interface CopyRow {
  id: string;
  branch_id: string;
  title_id: string;
  accession_no: string;
  status: CopyView['status'];
  price_paise: number | null;
  status_note?: string | null;
  rack_id?: string | null;
  rack_code?: string | null;
  shelf?: number | null;
}

interface RackRow {
  id: string;
  branch_id: string;
  code: string;
  name: string | null;
  shelves: number;
  retired_at: Date | null;
}

interface TitleRow {
  id: string;
  branch_id: string;
  title: string;
  author: string | null;
  isbn: string | null;
  subject: string | null;
  language: string | null;
}

interface LoanRow {
  id: string;
  branch_id: string;
  copy_id: string;
  accession_no: string;
  title_id: string;
  title: string;
  price_paise: number | null;
  student_id: string | null;
  staff_id: string | null;
  borrower_name: string;
  borrower_label: string | null;
  issued_on: string;
  due_on: string;
  returned_on: string | null;
  outcome: 'returned' | 'lost' | null;
  fine_per_day_paise: number;
  fine_paise: number | null;
  fine_state: FineState;
  fine_note: string | null;
  renewals: number;
  rack_code: string | null;
  shelf: number | null;
}

const LOAN_SELECT = `
  SELECT l.id, l.branch_id, l.copy_id, c.accession_no, c.title_id, t.title, c.price_paise,
         l.student_id, l.staff_id,
         coalesce(st.full_name, sf.full_name) AS borrower_name,
         CASE WHEN st.id IS NOT NULL THEN nullif(btrim(coalesce(k.name, '') || ' ' || coalesce(sec.name, '')), '')
              ELSE sf.employee_no END AS borrower_label,
         to_char(l.issued_on, 'YYYY-MM-DD') AS issued_on,
         to_char(l.due_on, 'YYYY-MM-DD') AS due_on,
         to_char(l.returned_on, 'YYYY-MM-DD') AS returned_on,
         l.outcome, l.fine_per_day_paise, l.fine_paise, l.fine_state, l.fine_note, l.renewals,
         rk.code AS rack_code, c.shelf
    FROM library_loan l
    JOIN library_copy c ON c.tenant_id = l.tenant_id AND c.id = l.copy_id
    LEFT JOIN library_rack rk ON rk.tenant_id = c.tenant_id AND rk.id = c.rack_id
    JOIN library_title t ON t.tenant_id = c.tenant_id AND t.id = c.title_id
    LEFT JOIN student st ON st.tenant_id = l.tenant_id AND st.id = l.student_id
    LEFT JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
    LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
    LEFT JOIN staff sf ON sf.tenant_id = l.tenant_id AND sf.id = l.staff_id`;

interface HoldRow {
  id: string;
  branch_id: string;
  title_id: string;
  title: string;
  student_id: string | null;
  staff_id: string | null;
  borrower_name: string;
  borrower_label: string | null;
  placed_at: Date;
  state: HoldState;
  position: string | null;
  copy_id: string | null;
  accession_no: string | null;
  ready_on: string | null;
  ready_until: string | null;
  loan_id: string | null;
  closed_at: Date | null;
  close_reason: string | null;
}

/** A hold with its borrower and, while waiting, its place in the title's queue. */
const HOLD_SELECT = `
  SELECT h.id, h.branch_id, h.title_id, t.title, h.student_id, h.staff_id,
         coalesce(st.full_name, sf.full_name) AS borrower_name,
         CASE WHEN st.id IS NOT NULL THEN nullif(btrim(coalesce(k.name, '') || ' ' || coalesce(sec.name, '')), '')
              ELSE sf.employee_no END AS borrower_label,
         h.placed_at, h.state,
         CASE WHEN h.state = 'waiting' THEN (
           SELECT count(*) FROM library_hold q
            WHERE q.tenant_id = h.tenant_id AND q.title_id = h.title_id AND q.state = 'waiting'
              AND (q.placed_at, q.id) <= (h.placed_at, h.id)) END AS position,
         h.copy_id, c.accession_no,
         to_char(h.ready_on, 'YYYY-MM-DD') AS ready_on,
         to_char(h.ready_until, 'YYYY-MM-DD') AS ready_until,
         h.loan_id, h.closed_at, h.close_reason
    FROM library_hold h
    JOIN library_title t ON t.tenant_id = h.tenant_id AND t.id = h.title_id
    LEFT JOIN library_copy c ON c.tenant_id = h.tenant_id AND c.id = h.copy_id
    LEFT JOIN student st ON st.tenant_id = h.tenant_id AND st.id = h.student_id
    LEFT JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
    LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
    LEFT JOIN staff sf ON sf.tenant_id = h.tenant_id AND sf.id = h.staff_id`;

/**
 * Library and inventory (S4-API-01): the catalogue, issue and return, the
 * fines that build up on a late book, and the school's non-book stock.
 *
 * **Who does what is a cell and a reach.** The `library` module decides the
 * level (R searches and reads, W issues and returns and records stock, A also
 * waives a fine); which campuses is the caller's live grants, so a head of one
 * campus works that campus's library and not the other's. Nothing here names a
 * role.
 *
 * **A fine is a due, never a payment.** Fines are whole paise recorded on the
 * loan. The platform does not collect them, post them to the ledger or hold
 * them: the school takes the money at its own counter and marks the fine
 * settled, or waives it with a reason. The overdue fine of a loan still out is
 * computed from today and the rate fixed at issue, and is frozen at the
 * moment of return.
 *
 * **A copy is out once.** Issue locks the copy's row, and a partial unique
 * index on open loans is the rule behind it. Return locks the loan, and a loan
 * that is closed answers 409 the second time instead of closing again.
 *
 * Every write is audited in its own transaction, with what it replaced.
 */
@Injectable()
export class LibraryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Today at the school. A method so a test could stand it on a known day. */
  today(): string {
    return schoolDay(new Date());
  }

  // ------------------------------------------------------------- reach

  private async reachOf(tenantId: string, userId: string): Promise<Reach> {
    const scope = await this.scope.studentScope(tenantId, userId);
    return { everyone: scope.everyone, branchIds: scope.branchIds, guardianOf: scope.guardianOf, ownRecord: scope.ownRecord };
  }

  /** Whether a grant reaches this campus whole. Another school's or a made-up id is refused alike. */
  private async mayWriteAt(tenantId: string, userId: string, branchId: string): Promise<void> {
    const exists = await this.db.withTenant(tenantId, async (client) => {
      const { rowCount } = await client.query('SELECT 1 FROM branch WHERE id = $1', [branchId]);
      return (rowCount ?? 0) > 0;
    });
    if (!exists) throw new ForbiddenException(NOT_AT_CAMPUS);
    const reach = await this.reachOf(tenantId, userId);
    if (!(reach.everyone || reach.branchIds.includes(branchId))) throw new ForbiddenException(NOT_AT_CAMPUS);
  }

  // ----------------------------------------------------------- reading

  async overview(tenantId: string, userId: string, query: LibraryCampusQuery): Promise<LibraryOverview> {
    const reach = await this.reachOf(tenantId, userId);
    const today = this.today();
    return this.db.withTenant(tenantId, async (client) => {
      const args = [reach.everyone, reach.branchIds, query.branchId ?? null];
      const { rows: counts } = await client.query<{ titles: string; copies: string; waiting: string; ready: string }>(
        `SELECT (SELECT count(*) FROM library_title t WHERE ${CAMPUS('t')}) AS titles,
                (SELECT count(*) FROM library_copy c WHERE ${CAMPUS('c')}
                    AND c.status IN ('available', 'on_loan', 'on_hold')) AS copies,
                (SELECT count(*) FROM library_hold h WHERE ${CAMPUS('h')} AND h.state = 'waiting') AS waiting,
                (SELECT count(*) FROM library_hold h WHERE ${CAMPUS('h')} AND h.state = 'ready') AS ready`,
        args,
      );
      const { rows: open } = await client.query<{
        due_on: string;
        fine_per_day_paise: number;
        price_paise: number | null;
      }>(
        `SELECT to_char(l.due_on, 'YYYY-MM-DD') AS due_on, l.fine_per_day_paise, c.price_paise
           FROM library_loan l
           JOIN library_copy c ON c.tenant_id = l.tenant_id AND c.id = l.copy_id
          WHERE ${CAMPUS('l')} AND l.returned_on IS NULL`,
        args,
      );
      const { rows: owed } = await client.query<{ paise: string }>(
        `SELECT coalesce(sum(l.fine_paise), 0) AS paise
           FROM library_loan l WHERE ${CAMPUS('l')} AND l.fine_state = 'due'`,
        args,
      );
      let overdue = 0;
      let accruing = 0;
      for (const loan of open) {
        const fine = overdueFine(loan.due_on, today, loan.fine_per_day_paise, loan.price_paise);
        if (daysBetween(loan.due_on, today) > 0) overdue += 1;
        accruing += fine;
      }
      return {
        titles: Number(counts[0]?.titles ?? 0),
        copies: Number(counts[0]?.copies ?? 0),
        onLoan: open.length,
        overdue,
        accruingFinesPaise: accruing,
        owedFinesPaise: Number(owed[0]?.paise ?? 0),
        holdsWaiting: Number(counts[0]?.waiting ?? 0),
        holdsReady: Number(counts[0]?.ready ?? 0),
      };
    });
  }

  async policy(tenantId: string, userId: string, branchId: string): Promise<LibraryPolicy> {
    const reach = await this.reachOf(tenantId, userId);
    if (!(reach.everyone || reach.branchIds.includes(branchId))) throw new ForbiddenException(NOT_AT_CAMPUS);
    return this.db.withTenant(tenantId, (client) => this.policyOf(client, branchId));
  }

  async searchTitles(tenantId: string, userId: string, query: TitleSearchQuery): Promise<TitlePage> {
    const reach = await this.reachOf(tenantId, userId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const text = query.query?.trim() || null;
    const like = text ? `%${escapeLike(text)}%` : null;
    const stripped = text ? `%${escapeLike(text.replaceAll('-', ''))}%` : null;

    return this.db.withTenant(tenantId, async (client) => {
      const where = `${CAMPUS('t')}
        AND ($4::text IS NULL OR t.title ILIKE $4 OR t.author ILIKE $4
             OR replace(coalesce(t.isbn, ''), '-', '') ILIKE $5
             OR EXISTS (SELECT 1 FROM library_copy cc
                         WHERE cc.tenant_id = t.tenant_id AND cc.title_id = t.id AND cc.accession_no ILIKE $4))
        AND (NOT $6::boolean OR EXISTS (SELECT 1 FROM library_copy ca
                         WHERE ca.tenant_id = t.tenant_id AND ca.title_id = t.id AND ca.status = 'available'))
        AND ($7::uuid IS NULL OR EXISTS (SELECT 1 FROM library_copy cr
                         WHERE cr.tenant_id = t.tenant_id AND cr.title_id = t.id AND cr.rack_id = $7::uuid))
        AND (NOT $8::boolean OR EXISTS (SELECT 1 FROM library_copy cu
                         WHERE cu.tenant_id = t.tenant_id AND cu.title_id = t.id AND cu.rack_id IS NULL
                           AND cu.status IN ('available', 'on_loan', 'on_hold')))`;
      const args = [
        reach.everyone,
        reach.branchIds,
        query.branchId ?? null,
        like,
        stripped,
        query.availableOnly === true,
        query.rackId ?? null,
        query.unshelved === true,
      ];
      const { rows: total } = await client.query<{ n: string }>(
        `SELECT count(*) AS n FROM library_title t WHERE ${where}`,
        args,
      );
      const { rows } = await client.query<TitleRow>(
        `SELECT t.id, t.branch_id, t.title, t.author, t.isbn, t.subject, t.language
           FROM library_title t WHERE ${where}
          ORDER BY lower(t.title), t.id LIMIT $9 OFFSET $10`,
        [...args, pageSize, (page - 1) * pageSize],
      );
      const items = await this.titlesWithCopies(client, rows);
      return { items, page, pageSize, total: Number(total[0]?.n ?? 0) };
    });
  }

  /** Staff to lend to: four columns of the register, active people, at the campuses the library grants reach. */
  async searchStaffBorrowers(tenantId: string, userId: string, query: StaffBorrowerQuery): Promise<StaffBorrowerList> {
    const reach = await this.reachOf(tenantId, userId);
    const text = query.query?.trim() || null;
    const like = text ? `%${escapeLike(text)}%` : null;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        full_name: string;
        employee_no: string;
        branch_id: string;
        branch_name: string;
      }>(
        `SELECT s.id, s.full_name, s.employee_no, s.branch_id, b.name AS branch_name
           FROM staff s JOIN branch b ON b.tenant_id = s.tenant_id AND b.id = s.branch_id
          WHERE ${CAMPUS('s')} AND s.status = 'active'
            AND ($4::text IS NULL OR s.full_name ILIKE $4 OR s.employee_no ILIKE $4)
          ORDER BY lower(s.full_name), s.id LIMIT $5`,
        [reach.everyone, reach.branchIds, query.branchId ?? null, like, query.pageSize ?? 10],
      );
      return {
        items: rows.map((r) => ({
          id: r.id,
          displayName: r.full_name,
          staffCode: r.employee_no,
          branchId: r.branch_id,
          branchName: r.branch_name,
        })),
      };
    });
  }

  async listLoans(tenantId: string, userId: string, query: LoanListQuery): Promise<LoanPage> {
    const reach = await this.reachOf(tenantId, userId);
    const today = this.today();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const status = query.status ?? 'open';
    const text = query.query?.trim() || null;
    const like = text ? `%${escapeLike(text)}%` : null;

    return this.db.withTenant(tenantId, async (client) => {
      const where = `${BORROWED('l', 8)}
        AND (CASE $4::text
               WHEN 'open' THEN l.returned_on IS NULL
               WHEN 'overdue' THEN l.returned_on IS NULL AND l.due_on < $5::date
               WHEN 'returned' THEN l.returned_on IS NOT NULL
               WHEN 'owed' THEN l.fine_state = 'due'
               ELSE true END)
        AND ($6::text IS NULL OR t.title ILIKE $6 OR c.accession_no ILIKE $6
             OR coalesce(st.full_name, sf.full_name) ILIKE $6)
        AND ($7::uuid IS NULL OR l.student_id = $7)`;
      const args = [
        reach.everyone,
        reach.branchIds,
        query.branchId ?? null,
        status,
        today,
        like,
        query.studentId ?? null,
        reach.guardianOf,
        reach.ownRecord,
        userId,
      ];
      const { rows: total } = await client.query<{ n: string }>(
        `SELECT count(*) AS n
           FROM library_loan l
           JOIN library_copy c ON c.tenant_id = l.tenant_id AND c.id = l.copy_id
           JOIN library_title t ON t.tenant_id = c.tenant_id AND t.id = c.title_id
           LEFT JOIN student st ON st.tenant_id = l.tenant_id AND st.id = l.student_id
           LEFT JOIN staff sf ON sf.tenant_id = l.tenant_id AND sf.id = l.staff_id
          WHERE ${where}`,
        args,
      );
      const { rows } = await client.query<LoanRow>(
        `${LOAN_SELECT}
          WHERE ${where}
          ORDER BY (l.returned_on IS NULL) DESC, l.due_on ASC, l.id
          LIMIT $11 OFFSET $12`,
        [...args, pageSize, (page - 1) * pageSize],
      );
      return { items: rows.map((r) => loanOf(r, today)), page, pageSize, total: Number(total[0]?.n ?? 0) };
    });
  }

  // ----------------------------------------------------------- catalogue

  async createTitle(tenantId: string, userId: string, body: CreateTitle): Promise<TitleView> {
    const title = body.title.trim();
    if (!title) throw new BadRequestException('A title needs a name.');
    this.noRepeats(body.copies);
    await this.mayWriteAt(tenantId, userId, body.branchId);
    const label = actorLabel();

    return this.mutateUnique(async (client, audit) => {
      const { rows } = await client.query<TitleRow>(
        `INSERT INTO library_title
           (tenant_id, branch_id, title, author, isbn, subject, language, created_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, branch_id, title, author, isbn, subject, language`,
        [
          tenantId,
          body.branchId,
          title,
          clean(body.author),
          clean(body.isbn),
          clean(body.subject),
          clean(body.language),
          label,
        ],
      );
      const row = rows[0] as TitleRow;
      await this.insertCopies(client, tenantId, row, body.copies);
      const [view] = await this.titlesWithCopies(client, [row]);
      audit({
        action: 'library.title_added',
        entityType: 'library_title',
        entityId: row.id,
        branchId: row.branch_id,
        summary: `"${row.title}" was added to the library with ${body.copies.length} copies`,
        after: { title: row.title, author: row.author, accessionNos: body.copies.map((c) => c.accessionNo) },
      });
      return view as TitleView;
    });
  }

  async addCopies(tenantId: string, userId: string, titleId: string, body: AddCopies): Promise<TitleView> {
    this.noRepeats(body.copies);
    const current = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<TitleRow>(
        'SELECT id, branch_id, title, author, isbn, subject, language FROM library_title WHERE id = $1',
        [titleId],
      );
      return rows[0];
    });
    if (!current) throw new NotFoundException('No such title.');
    await this.mayWriteAt(tenantId, userId, current.branch_id);

    const done = await this.mutateUnique(async (client, audit) => {
      await this.insertCopies(client, tenantId, current, body.copies);
      await this.offerShelf(client, audit, [current.id], this.today());
      const [view] = await this.titlesWithCopies(client, [current]);
      audit({
        action: 'library.copies_added',
        entityType: 'library_title',
        entityId: current.id,
        branchId: current.branch_id,
        summary: `${body.copies.length} copies of "${current.title}" were added`,
        after: { accessionNos: body.copies.map((c) => c.accessionNo) },
      });
      return view as TitleView;
    });
    // A copy back on the shelf may have been set aside for a hold: say so now.
    void this.notifications.libraryHoldsReady(tenantId);
    return done;
  }

  // ------------------------------------------------ upkeep (S4-API-127)

  /**
   * Corrects a title's fields. A field left out is kept; null or blank clears
   * one, except the title itself. Saving what is already there writes nothing.
   */
  async updateTitle(tenantId: string, userId: string, titleId: string, body: UpdateTitle): Promise<TitleView> {
    if (body.title !== undefined && !body.title?.trim()) throw new BadRequestException('A title needs a name.');
    const current = await this.titleRow(tenantId, titleId);
    await this.mayWriteAt(tenantId, userId, current.branch_id);

    const next: TitleRow = {
      ...current,
      title: body.title === undefined ? current.title : body.title.trim(),
      author: body.author === undefined ? current.author : clean(body.author ?? undefined),
      isbn: body.isbn === undefined ? current.isbn : clean(body.isbn ?? undefined),
      subject: body.subject === undefined ? current.subject : clean(body.subject ?? undefined),
      language: body.language === undefined ? current.language : clean(body.language ?? undefined),
    };
    const fields = ['title', 'author', 'isbn', 'subject', 'language'] as const;
    const changed = fields.filter((f) => next[f] !== current[f]);
    if (!changed.length) {
      return this.db.withTenant(tenantId, async (client) => (await this.titlesWithCopies(client, [current]))[0] as TitleView);
    }

    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<TitleRow>(
        `UPDATE library_title SET title = $2, author = $3, isbn = $4, subject = $5, language = $6
          WHERE id = $1
          RETURNING id, branch_id, title, author, isbn, subject, language`,
        [titleId, next.title, next.author, next.isbn, next.subject, next.language],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such title.');
      audit({
        action: 'library.title_edited',
        entityType: 'library_title',
        entityId: row.id,
        branchId: row.branch_id,
        summary: `"${row.title}" was corrected: ${changed.join(', ')}`,
        before: Object.fromEntries(changed.map((f) => [f, current[f]])),
        after: Object.fromEntries(changed.map((f) => [f, row[f]])),
      });
      return (await this.titlesWithCopies(client, [row]))[0] as TitleView;
    });
  }

  /** A copy's replacement cost. A loan already closed keeps the fine it was given. */
  async repriceCopy(tenantId: string, userId: string, copyId: string, pricePaise: number | null): Promise<TitleView> {
    return this.changeCopy(
      tenantId,
      userId,
      copyId,
      async (client, copy, audit) => {
        await client.query('UPDATE library_copy SET price_paise = $2 WHERE id = $1', [copy.id, pricePaise]);
      audit({
        action: 'library.copy_repriced',
        entityType: 'library_copy',
        entityId: copy.id,
        branchId: copy.branch_id,
        summary: `Copy ${copy.accession_no} was priced at ${pricePaise === null ? 'not recorded' : money(pricePaise)}`,
        before: { pricePaise: copy.price_paise },
        after: { pricePaise },
      });
      },
      (copy) => copy.price_paise === pricePaise,
    );
  }

  /** Takes a copy on the shelf out of circulation: torn, outdated, given away. */
  async withdrawCopy(tenantId: string, userId: string, copyId: string, reason: string): Promise<TitleView> {
    const why = reason.trim();
    if (why.length < 3) throw new BadRequestException('Withdrawing a copy needs a reason.');
    return this.changeCopy(tenantId, userId, copyId, async (client, copy, audit) => {
      if (copy.status !== 'available') {
        throw new ConflictException(
          copy.status === 'on_loan'
            ? `Copy ${copy.accession_no} is out on loan: take it back before withdrawing it.`
            : `Copy ${copy.accession_no} is already ${copy.status}.`,
        );
      }
      await client.query("UPDATE library_copy SET status = 'withdrawn', status_note = $2 WHERE id = $1", [
        copy.id,
        why,
      ]);
      audit({
        action: 'library.copy_withdrawn',
        entityType: 'library_copy',
        entityId: copy.id,
        branchId: copy.branch_id,
        summary: `Copy ${copy.accession_no} was withdrawn from circulation`,
        reason: why,
        before: { status: copy.status },
        after: { status: 'withdrawn' },
      });
    });
  }

  /**
   * Puts a withdrawn copy, or a lost one that turned up, back on the shelf.
   * The fine on the loan that lost it stands: forgiving it is a waiver, which
   * is its own decision with its own permission.
   */
  async reinstateCopy(tenantId: string, userId: string, copyId: string, reason: string): Promise<TitleView> {
    const why = reason.trim();
    if (why.length < 3) throw new BadRequestException('Reinstating a copy needs a reason.');
    const done = await this.changeCopy(tenantId, userId, copyId, async (client, copy, audit) => {
      if (copy.status !== 'withdrawn' && copy.status !== 'lost') {
        throw new ConflictException(`Copy ${copy.accession_no} is ${copy.status.replace('_', ' ')}, not off the shelf.`);
      }
      await client.query("UPDATE library_copy SET status = 'available', status_note = NULL WHERE id = $1", [copy.id]);
      await this.offerShelf(client, audit, [copy.title_id], this.today());
      audit({
        action: 'library.copy_reinstated',
        entityType: 'library_copy',
        entityId: copy.id,
        branchId: copy.branch_id,
        summary: `Copy ${copy.accession_no} was put back on the shelf`,
        reason: why,
        before: { status: copy.status },
        after: { status: 'available' },
      });
    });
    // A copy back on the shelf may have been set aside for a hold: say so now.
    void this.notifications.libraryHoldsReady(tenantId);
    return done;
  }

  /**
   * A campus's catalogue from a spreadsheet: one row per copy.
   *
   * A row joins a title the library already holds when its ISBN matches one,
   * or, without an ISBN, its title and author do; rows that match nothing held
   * but match each other make one new title between them. A dry run says what
   * each row would do. A real run is all or nothing: with any refused row it
   * writes nothing and says why, so a sheet is fixed and sent again rather
   * than half-imported.
   */
  async importCatalogue(tenantId: string, userId: string, body: ImportCatalogue): Promise<ImportCatalogueResult> {
    await this.mayWriteAt(tenantId, userId, body.branchId);
    const dryRun = body.dryRun === true;
    const first = await this.db.withTenant(tenantId, (client) => this.planImport(client, body.branchId, body.rows));
    if (dryRun || first.result.refused > 0) return { ...first.result, dryRun, imported: false };
    const label = actorLabel();

    // Planned again inside the transaction that writes it, against the
    // catalogue as it stands then. A row refused now and not a moment ago lost
    // a race for its accession number.
    const done = await this.mutateUnique(async (client, audit) => {
      const plan = await this.planImport(client, body.branchId, body.rows);
      if (plan.result.refused > 0) {
        throw new ConflictException('The catalogue changed while this import ran: check the sheet again.');
      }

      const groups = [...plan.newTitles.values()];
      const { rows: ids } = await client.query<{ id: string }>(
        'SELECT uuid_generate_v7() AS id FROM generate_series(1, $1)',
        [groups.length],
      );
      groups.forEach((group, i) => (group.id = (ids[i] as { id: string }).id));
      if (groups.length) {
        await client.query(
          `INSERT INTO library_title
             (id, tenant_id, branch_id, title, author, isbn, subject, language, created_by_label)
           SELECT t.id, $1, $2, t.title, t.author, t.isbn, t.subject, t.language, $3
             FROM unnest($4::uuid[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[])
                  AS t(id, title, author, isbn, subject, language)`,
          [
            tenantId,
            body.branchId,
            label,
            groups.map((g) => g.id),
            groups.map((g) => g.title),
            groups.map((g) => g.author),
            groups.map((g) => g.isbn),
            groups.map((g) => g.subject),
            groups.map((g) => g.language),
          ],
        );
      }
      const copies = plan.copies.map((c) => ({ ...c, titleId: c.titleId ?? (c.group?.id as string) }));
      await client.query(
        `INSERT INTO library_copy (tenant_id, branch_id, title_id, accession_no, price_paise, rack_id, shelf)
         SELECT $1, $2, c.title_id, c.accession_no, c.price_paise, c.rack_id, c.shelf
           FROM unnest($3::uuid[], $4::text[], $5::int[], $6::uuid[], $7::int[])
                AS c(title_id, accession_no, price_paise, rack_id, shelf)`,
        [
          tenantId,
          body.branchId,
          copies.map((c) => c.titleId),
          copies.map((c) => c.accessionNo),
          copies.map((c) => c.pricePaise),
          copies.map((c) => c.rackId),
          copies.map((c) => c.shelf),
        ],
      );
      // Copies added to titles already held may be what somebody is waiting for.
      const joined = [...new Set(plan.copies.map((c) => c.titleId).filter((id): id is string => id !== null))];
      if (joined.length) await this.offerShelf(client, audit, joined, this.today());
      audit({
        action: 'library.catalogue_imported',
        entityType: 'branch',
        entityId: body.branchId,
        branchId: body.branchId,
        summary:
          `${plan.result.copiesAdded} copies were imported into the library, ` +
          `${plan.result.newTitles} of them new titles${body.fileName ? `, from ${body.fileName}` : ''}`,
        after: {
          fileName: body.fileName ?? null,
          newTitles: plan.result.newTitles,
          copiesAdded: plan.result.copiesAdded,
          firstAccessionNo: copies[0]?.accessionNo ?? null,
          lastAccessionNo: copies[copies.length - 1]?.accessionNo ?? null,
        },
      });
      return { ...plan.result, dryRun: false, imported: true };
    });
    // A copy back on the shelf may have been set aside for a hold: say so now.
    void this.notifications.libraryHoldsReady(tenantId);
    return done;
  }

  // --------------------------------------------------- racks (S4-API-135)

  /** The racks at the campuses reached, each with how many copies stand on it, and how many stand on none. */
  async listRacks(tenantId: string, userId: string, query: RackQuery): Promise<RackList> {
    const reach = await this.reachOf(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const args = [reach.everyone, reach.branchIds, query.branchId ?? null];
      const { rows } = await client.query<RackRow & { copies: string; available: string }>(
        `SELECT r.id, r.branch_id, r.code, r.name, r.shelves, r.retired_at,
                count(c.id) FILTER (WHERE c.status IN ('available', 'on_loan', 'on_hold')) AS copies,
                count(c.id) FILTER (WHERE c.status = 'available') AS available
           FROM library_rack r
           LEFT JOIN library_copy c ON c.tenant_id = r.tenant_id AND c.rack_id = r.id
          WHERE ${CAMPUS('r')} AND ($4::boolean OR r.retired_at IS NULL)
          GROUP BY r.id`,
        [...args, query.retired === true],
      );
      const { rows: loose } = await client.query<{ n: string }>(
        `SELECT count(*) AS n FROM library_copy c
          WHERE ${CAMPUS('c')} AND c.rack_id IS NULL AND c.status IN ('available', 'on_loan', 'on_hold')`,
        args,
      );
      const items = rows
        .map((r) => rackOf(r, Number(r.copies), Number(r.available)))
        // A2 before A10: racks are read the way they are painted.
        .sort((a, b) => a.branchId.localeCompare(b.branchId) || a.code.localeCompare(b.code, 'en', { numeric: true, sensitivity: 'base' }));
      return { items, unshelved: Number(loose[0]?.n ?? 0) };
    });
  }

  async createRack(tenantId: string, userId: string, body: CreateRack): Promise<RackView> {
    await this.mayWriteAt(tenantId, userId, body.branchId);
    const code = body.code.trim();
    const name = clean(body.name);
    const shelves = body.shelves ?? 5;
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<RackRow>(
          `INSERT INTO library_rack (tenant_id, branch_id, code, name, shelves)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, branch_id, code, name, shelves, retired_at`,
          [tenantId, body.branchId, code, name, shelves],
        );
        const row = rows[0] as RackRow;
        audit({
          action: 'library.rack_added',
          entityType: 'library_rack',
          entityId: row.id,
          branchId: row.branch_id,
          summary: `Rack ${row.code}${row.name ? ` (${row.name})` : ''} was put up, with ${row.shelves} shelves`,
          after: { code: row.code, name: row.name, shelves: row.shelves },
        });
        return rackOf(row, 0, 0);
      });
    } catch (error) {
      if (isUniqueViolation(error, 'library_rack_code_at_campus')) {
        throw new ConflictException(`There is already a rack ${code} at this campus.`);
      }
      throw error;
    }
  }

  /**
   * Renames, resizes, retires or brings back a rack. A field left out is kept.
   * Retiring one that still holds copies is refused, as is cutting it to fewer
   * shelves than a copy stands on: the books move first.
   */
  async updateRack(tenantId: string, userId: string, rackId: string, body: UpdateRack): Promise<RackView> {
    const current = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<RackRow>(
        'SELECT id, branch_id, code, name, shelves, retired_at FROM library_rack WHERE id = $1',
        [rackId],
      );
      return rows[0];
    });
    if (!current) throw new NotFoundException('No such rack at this school.');
    await this.mayWriteAt(tenantId, userId, current.branch_id);

    const next = {
      code: body.code === undefined ? current.code : body.code.trim(),
      name: body.name === undefined ? current.name : clean(body.name ?? undefined),
      shelves: body.shelves ?? current.shelves,
      retired: body.retired ?? current.retired_at !== null,
    };
    const was = { code: current.code, name: current.name, shelves: current.shelves, retired: current.retired_at !== null };
    const changed = (['code', 'name', 'shelves', 'retired'] as const).filter((f) => next[f] !== was[f]);
    const counted = async (client: PoolClient, row: RackRow) => {
      const { rows } = await client.query<{ copies: string; available: string }>(
        `SELECT count(*) FILTER (WHERE status IN ('available', 'on_loan', 'on_hold')) AS copies,
                count(*) FILTER (WHERE status = 'available') AS available
           FROM library_copy WHERE rack_id = $1`,
        [row.id],
      );
      return rackOf(row, Number(rows[0]?.copies ?? 0), Number(rows[0]?.available ?? 0));
    };
    if (!changed.length) return this.db.withTenant(tenantId, (client) => counted(client, current));

    try {
      return await this.db.mutate(async (client, audit) => {
        await client.query('SELECT 1 FROM library_rack WHERE id = $1 FOR UPDATE', [rackId]);
        if (next.retired && !was.retired) {
          const { rows } = await client.query<{ n: string }>(
            `SELECT count(*) AS n FROM library_copy WHERE rack_id = $1 AND status IN ('available', 'on_loan', 'on_hold')`,
            [rackId],
          );
          const n = Number(rows[0]?.n ?? 0);
          if (n > 0) throw new ConflictException(`Rack ${current.code} still holds ${n} ${n === 1 ? 'copy' : 'copies'}: move them first.`);
        }
        const { rows } = await client.query<RackRow>(
          `UPDATE library_rack
              SET code = $2, name = $3, shelves = $4,
                  retired_at = CASE WHEN $5::boolean THEN coalesce(retired_at, now()) ELSE NULL END
            WHERE id = $1
            RETURNING id, branch_id, code, name, shelves, retired_at`,
          [rackId, next.code, next.name, next.shelves, next.retired],
        );
        const row = rows[0] as RackRow;
        audit({
          action: next.retired && !was.retired ? 'library.rack_retired' : 'library.rack_changed',
          entityType: 'library_rack',
          entityId: row.id,
          branchId: row.branch_id,
          summary:
            next.retired && !was.retired
              ? `Rack ${row.code} was retired`
              : `Rack ${row.code} was changed: ${changed.join(', ')}`,
          before: Object.fromEntries(changed.map((f) => [f, was[f]])),
          after: Object.fromEntries(changed.map((f) => [f, next[f]])),
        });
        return counted(client, row);
      });
    } catch (error) {
      if (isUniqueViolation(error, 'library_rack_code_at_campus')) {
        throw new ConflictException(`There is already a rack ${next.code} at this campus.`);
      }
      if (checkViolation(error, 'library_rack_keeps_its_shelves')) {
        throw new ConflictException(`Copies stand on a shelf of rack ${current.code} above ${next.shelves}: move them first.`);
      }
      throw error;
    }
  }

  /**
   * Puts copies on a rack and shelf, or takes them off any rack. Copies that
   * already stand there are left alone; the rest move in one audited change.
   */
  async shelveCopies(tenantId: string, userId: string, body: ShelveCopies): Promise<ShelveResult> {
    const rackId = body.rackId ?? null;
    const shelf = body.shelf ?? null;
    if (!rackId && shelf !== null) throw new BadRequestException('A shelf needs a rack.');
    const ids = [...new Set(body.copyIds)];
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows: copies } = await client.query<CopyRow>(
        'SELECT id, branch_id, title_id, accession_no, status, price_paise, rack_id, shelf FROM library_copy WHERE id = ANY($1::uuid[])',
        [ids],
      );
      const rack = rackId
        ? (
            await client.query<RackRow>('SELECT id, branch_id, code, name, shelves, retired_at FROM library_rack WHERE id = $1', [
              rackId,
            ])
          ).rows[0]
        : undefined;
      return { copies, rack };
    });
    if (found.copies.length !== ids.length) throw new NotFoundException('No such copy at this school.');
    if (rackId && !found.rack) throw new NotFoundException('No such rack at this school.');
    const rack = found.rack;
    for (const branchId of new Set(found.copies.map((c) => c.branch_id))) await this.mayWriteAt(tenantId, userId, branchId);
    if (rack) {
      const away = found.copies.find((c) => c.branch_id !== rack.branch_id);
      if (away) throw new BadRequestException(`Copy ${away.accession_no} is at another campus from rack ${rack.code}.`);
      if (rack.retired_at) throw new ConflictException(`Rack ${rack.code} is retired: choose another.`);
      if (shelf !== null && shelf > rack.shelves) {
        throw new BadRequestException(`Rack ${rack.code} has ${rack.shelves} shelves, not ${shelf}.`);
      }
    }

    const titlesOf = async (client: PoolClient) => {
      const { rows } = await client.query<TitleRow>(
        `SELECT id, branch_id, title, author, isbn, subject, language FROM library_title
          WHERE id = ANY($1::uuid[]) ORDER BY lower(title), id`,
        [[...new Set(found.copies.map((c) => c.title_id))]],
      );
      return this.titlesWithCopies(client, rows);
    };
    const moving = found.copies.filter((c) => (c.rack_id ?? null) !== rackId || (c.shelf ?? null) !== shelf);
    if (!moving.length) return { moved: 0, titles: await this.db.withTenant(tenantId, titlesOf) };

    return this.db.mutate(async (client, audit) => {
      const { rows: locked } = await client.query<CopyRow>(
        'SELECT id, branch_id, accession_no, rack_id, shelf FROM library_copy WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
        [moving.map((c) => c.id)],
      );
      await client.query('UPDATE library_copy SET rack_id = $2, shelf = $3 WHERE id = ANY($1::uuid[])', [
        locked.map((c) => c.id),
        rackId,
        shelf,
      ]);
      const where = rack ? `rack ${rack.code}${shelf !== null ? `, shelf ${shelf}` : ''}` : null;
      const first = locked[0] as CopyRow;
      audit({
        action: 'library.copies_shelved',
        entityType: rack ? 'library_rack' : 'library_copy',
        entityId: rack ? rack.id : first.id,
        branchId: rack ? rack.branch_id : first.branch_id,
        summary: where
          ? `${locked.length === 1 ? `Copy ${first.accession_no} was` : `${locked.length} copies were`} put on ${where}`
          : locked.length === 1
            ? `Copy ${first.accession_no} was taken off its rack`
            : `${locked.length} copies were taken off their racks`,
        before: { places: Object.fromEntries(locked.map((c) => [c.accession_no, { rackId: c.rack_id ?? null, shelf: c.shelf ?? null }])) },
        after: { accessionNos: locked.map((c) => c.accession_no), rackId, rackCode: rack?.code ?? null, shelf },
      });
      return { moved: locked.length, titles: await titlesOf(client) };
    });
  }

  /** A campus's racks by id, retired ones too, for placing a copy and checking a shelf. */
  private async racksAt(client: PoolClient, branchId: string): Promise<Map<string, RackRow>> {
    const { rows } = await client.query<RackRow>(
      'SELECT id, branch_id, code, name, shelves, retired_at FROM library_rack WHERE branch_id = $1',
      [branchId],
    );
    return new Map(rows.map((r) => [r.id, r]));
  }

  // ---------------------------------------------------- issue and return

  async issue(tenantId: string, userId: string, body: IssueLoan): Promise<LoanView> {
    if (Boolean(body.copyId) === Boolean(body.accessionNo?.trim())) {
      throw new BadRequestException('Name the copy by copyId or by accessionNo, not both and not neither.');
    }
    if (Boolean(body.studentId) === Boolean(body.staffId)) {
      throw new BadRequestException('Name the borrower by studentId or by staffId, not both and not neither.');
    }
    const today = this.today();
    if (body.dueOn !== undefined) {
      if (!realDay(body.dueOn)) throw new BadRequestException('dueOn is not a day on the calendar.');
      if (body.dueOn < today) throw new BadRequestException('A book cannot be due before today.');
      if (daysBetween(today, body.dueOn) > MAX_LOAN_DAYS) {
        throw new BadRequestException(`A loan is at most ${MAX_LOAN_DAYS} days.`);
      }
    }

    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<CopyRow>(
        `SELECT id, branch_id, title_id, accession_no, status, price_paise FROM library_copy
          WHERE ${body.copyId ? 'id = $1' : 'accession_no = $1'}`,
        [body.copyId ?? body.accessionNo?.trim()],
      );
      return rows[0];
    });
    if (!found) throw new NotFoundException('No such copy at this school.');
    await this.mayWriteAt(tenantId, userId, found.branch_id);
    const label = actorLabel();

    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows: locked } = await client.query<CopyRow>(
          `SELECT id, branch_id, title_id, accession_no, status, price_paise
             FROM library_copy WHERE id = $1 FOR UPDATE`,
          [found.id],
        );
        const copy = locked[0] as CopyRow;
        if (copy.status !== 'available' && copy.status !== 'on_hold') {
          throw new ConflictException(
            copy.status === 'on_loan'
              ? `Copy ${copy.accession_no} is already out on loan.`
              : `Copy ${copy.accession_no} is ${copy.status} and cannot be issued.`,
          );
        }

        const borrower = await this.borrowerAt(client, copy.branch_id, body);
        // A copy set aside is lent to the borrower it is set aside for, and nobody else.
        if (copy.status === 'on_hold') {
          const { rows: aside } = await client.query<{ student_id: string | null; staff_id: string | null; ready_until: string }>(
            `SELECT student_id, staff_id, to_char(ready_until, 'YYYY-MM-DD') AS ready_until
               FROM library_hold WHERE copy_id = $1 AND state = 'ready' FOR UPDATE`,
            [copy.id],
          );
          const hold = aside[0];
          if (hold && (hold.student_id ?? hold.staff_id) !== borrower.id) {
            throw new ConflictException(
              `Copy ${copy.accession_no} is set aside for a hold until ${hold.ready_until}: lend another copy, or cancel the hold first.`,
            );
          }
        }
        const policy = await this.policyOf(client, copy.branch_id);
        const { rows: held } = await client.query<{ n: string }>(
          `SELECT count(*) AS n FROM library_loan
            WHERE returned_on IS NULL AND ${borrower.kind === 'student' ? 'student_id' : 'staff_id'} = $1`,
          [borrower.id],
        );
        if (Number(held[0]?.n ?? 0) >= policy.maxOpenLoans) {
          throw new ConflictException(
            `${borrower.name} already holds ${policy.maxOpenLoans} books, the most this library lends at once.`,
          );
        }

        const dueOn = body.dueOn ?? addDays(today, policy.loanDays);
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO library_loan
             (tenant_id, branch_id, copy_id, student_id, staff_id, issued_on, due_on,
              fine_per_day_paise, issued_by_label)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id`,
          [
            tenantId,
            copy.branch_id,
            copy.id,
            borrower.kind === 'student' ? borrower.id : null,
            borrower.kind === 'staff' ? borrower.id : null,
            today,
            dueOn,
            policy.finePerDayPaise,
            label,
          ],
        );
        await client.query("UPDATE library_copy SET status = 'on_loan' WHERE id = $1", [copy.id]);
        const loanId = (rows[0] as { id: string }).id;
        await this.fulfilHold(client, audit, copy, borrower, loanId, label, today);
        const loan = await this.loanById(client, loanId, today);
        audit({
          action: 'library.loan_issued',
          entityType: 'library_loan',
          entityId: loan.id,
          branchId: loan.branchId,
          summary: `"${loan.title}" (${loan.accessionNo}) was issued to ${loan.borrower.name}, due ${loan.dueOn}`,
          before: { copyStatus: 'available' },
          after: { copyStatus: 'on_loan', borrower: loan.borrower.id, issuedOn: loan.issuedOn, dueOn: loan.dueOn },
        });
        return loan;
      });
    } catch (error) {
      // Two counters issuing the same copy: the partial unique index is the rule.
      if (isUniqueViolation(error, 'library_loan_one_open_per_copy')) {
        throw new ConflictException(`Copy ${found.accession_no} is already out on loan.`);
      }
      throw error;
    }
  }

  async returnLoan(tenantId: string, userId: string, loanId: string, body: ReturnLoan): Promise<LoanView> {
    const today = this.today();
    const current = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>(
        'SELECT branch_id FROM library_loan WHERE id = $1',
        [loanId],
      );
      return rows[0];
    });
    if (!current) throw new NotFoundException('No such loan.');
    await this.mayWriteAt(tenantId, userId, current.branch_id);
    const label = actorLabel();
    const lost = body.lost === true;

    const done = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        id: string;
        copy_id: string;
        due_on: string;
        returned_on: string | null;
        fine_per_day_paise: number;
        price_paise: number | null;
        accession_no: string;
        title_id: string;
      }>(
        `SELECT l.id, l.copy_id, to_char(l.due_on, 'YYYY-MM-DD') AS due_on,
                to_char(l.returned_on, 'YYYY-MM-DD') AS returned_on,
                l.fine_per_day_paise, c.price_paise, c.accession_no, c.title_id
           FROM library_loan l
           JOIN library_copy c ON c.tenant_id = l.tenant_id AND c.id = l.copy_id
          WHERE l.id = $1 FOR UPDATE OF l`,
        [loanId],
      );
      const loan = rows[0];
      if (!loan) throw new NotFoundException('No such loan.');
      if (loan.returned_on) {
        throw new ConflictException(`Copy ${loan.accession_no} was already returned on ${loan.returned_on}.`);
      }

      const overdue = overdueFine(loan.due_on, today, loan.fine_per_day_paise, loan.price_paise);
      // A lost book costs what it costs to replace, on top of the lateness. A
      // copy with no price recorded is charged the lateness alone.
      const fine = overdue + (lost ? (loan.price_paise ?? 0) : 0);
      await client.query(
        `UPDATE library_loan
            SET returned_on = $2, outcome = $3, fine_paise = $4, fine_state = $5, returned_by_label = $6
          WHERE id = $1`,
        [loanId, today, lost ? 'lost' : 'returned', fine, fine > 0 ? 'due' : 'none', label],
      );
      await client.query('UPDATE library_copy SET status = $2 WHERE id = $1', [
        loan.copy_id,
        lost ? 'lost' : 'available',
      ]);
      // A book back on the shelf goes first to whoever is waiting for it.
      if (!lost) await this.offerShelf(client, audit, [loan.title_id], today);

      const closed = await this.loanById(client, loanId, today);
      audit({
        action: lost ? 'library.loan_lost' : 'library.loan_returned',
        entityType: 'library_loan',
        entityId: closed.id,
        branchId: closed.branchId,
        summary: lost
          ? `"${closed.title}" (${closed.accessionNo}) was recorded lost by ${closed.borrower.name}`
          : `"${closed.title}" (${closed.accessionNo}) was returned by ${closed.borrower.name}`,
        before: { copyStatus: 'on_loan', returnedOn: null },
        after: {
          copyStatus: lost ? 'lost' : 'available',
          returnedOn: today,
          daysOverdue: closed.daysOverdue,
          finePaise: fine,
          fineState: closed.fineState,
        },
      });
      return closed;
    });
    // A copy back on the shelf may have been set aside for a hold: say so now.
    void this.notifications.libraryHoldsReady(tenantId);
    return done;
  }

  async settleFine(tenantId: string, userId: string, loanId: string): Promise<LoanView> {
    return this.closeFine(tenantId, userId, loanId, 'settled', null);
  }

  async waiveFine(tenantId: string, userId: string, loanId: string, reason: string): Promise<LoanView> {
    const why = reason.trim();
    if (why.length < 3) throw new BadRequestException('Waiving a fine needs a reason.');
    return this.closeFine(tenantId, userId, loanId, 'waived', why);
  }

  private async closeFine(
    tenantId: string,
    userId: string,
    loanId: string,
    to: 'settled' | 'waived',
    reason: string | null,
  ): Promise<LoanView> {
    const today = this.today();
    const current = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>(
        'SELECT branch_id FROM library_loan WHERE id = $1',
        [loanId],
      );
      return rows[0];
    });
    if (!current) throw new NotFoundException('No such loan.');
    await this.mayWriteAt(tenantId, userId, current.branch_id);

    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ fine_state: FineState; fine_paise: number | null }>(
        'SELECT fine_state, fine_paise FROM library_loan WHERE id = $1 FOR UPDATE',
        [loanId],
      );
      const loan = rows[0];
      if (!loan) throw new NotFoundException('No such loan.');
      if (loan.fine_state !== 'due') {
        throw new ConflictException(
          loan.fine_state === 'none' ? 'This loan has no fine to settle.' : `This fine is already ${loan.fine_state}.`,
        );
      }
      await client.query('UPDATE library_loan SET fine_state = $2, fine_note = $3 WHERE id = $1', [
        loanId,
        to,
        reason,
      ]);
      const view = await this.loanById(client, loanId, today);
      audit({
        action: to === 'settled' ? 'library.fine_settled' : 'library.fine_waived',
        entityType: 'library_loan',
        entityId: view.id,
        branchId: view.branchId,
        summary: `The ${money(view.finePaise)} fine on "${view.title}" for ${view.borrower.name} was ${to}`,
        ...(reason ? { reason } : {}),
        before: { fineState: 'due', finePaise: view.finePaise },
        after: { fineState: to, finePaise: view.finePaise },
      });
      return view;
    });
  }

  // ---------------------------------------- renewals and holds (S4-API-128)

  /**
   * More time on a book still out: the due day moves to the campus's loan days
   * from today, never earlier than it was. Refused when the loan is overdue
   * (bring it back first), has had the renewals the policy allows, or someone
   * is waiting for the title.
   */
  async renew(tenantId: string, userId: string, loanId: string): Promise<LoanView> {
    const today = this.today();
    const current = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM library_loan WHERE id = $1', [
        loanId,
      ]);
      return rows[0];
    });
    if (!current) throw new NotFoundException('No such loan.');
    await this.mayWriteAt(tenantId, userId, current.branch_id);

    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        branch_id: string;
        title_id: string;
        accession_no: string;
        due_on: string;
        returned_on: string | null;
        renewals: number;
      }>(
        `SELECT l.branch_id, c.title_id, c.accession_no, to_char(l.due_on, 'YYYY-MM-DD') AS due_on,
                to_char(l.returned_on, 'YYYY-MM-DD') AS returned_on, l.renewals
           FROM library_loan l
           JOIN library_copy c ON c.tenant_id = l.tenant_id AND c.id = l.copy_id
          WHERE l.id = $1 FOR UPDATE OF l`,
        [loanId],
      );
      const loan = rows[0];
      if (!loan) throw new NotFoundException('No such loan.');
      if (loan.returned_on) {
        throw new ConflictException(`Copy ${loan.accession_no} was already returned on ${loan.returned_on}.`);
      }
      const late = daysBetween(loan.due_on, today);
      if (late > 0) {
        throw new ConflictException(
          `This book is ${late} ${late === 1 ? 'day' : 'days'} overdue: take it back, and lend it again if it should go out.`,
        );
      }
      const policy = await this.policyOf(client, loan.branch_id);
      if (loan.renewals >= policy.maxRenewals) {
        throw new ConflictException(
          policy.maxRenewals === 0
            ? 'This library does not renew loans.'
            : `This loan has been renewed ${loan.renewals} ${loan.renewals === 1 ? 'time' : 'times'}, the most this library allows.`,
        );
      }
      const { rows: queue } = await client.query<{ n: string }>(
        "SELECT count(*) AS n FROM library_hold WHERE title_id = $1 AND state = 'waiting'",
        [loan.title_id],
      );
      const waiting = Number(queue[0]?.n ?? 0);
      if (waiting > 0) {
        throw new ConflictException(
          `${waiting} ${waiting === 1 ? 'borrower is' : 'borrowers are'} waiting for this title, so it cannot be renewed.`,
        );
      }

      const extended = addDays(today, policy.loanDays);
      const dueOn = extended > loan.due_on ? extended : loan.due_on;
      await client.query('UPDATE library_loan SET due_on = $2, renewals = renewals + 1 WHERE id = $1', [loanId, dueOn]);
      const view = await this.loanById(client, loanId, today);
      audit({
        action: 'library.loan_renewed',
        entityType: 'library_loan',
        entityId: view.id,
        branchId: view.branchId,
        summary: `"${view.title}" (${view.accessionNo}) was renewed for ${view.borrower.name}, now due ${view.dueOn}`,
        before: { dueOn: loan.due_on, renewals: loan.renewals },
        after: { dueOn: view.dueOn, renewals: view.renewals },
      });
      return view;
    });
  }

  /**
   * A place in the queue for a title with no copy on the shelf. Refused when a
   * copy is on the shelf (issue it), when the library holds no copy to wait
   * for, when the borrower has the title out already, or is already waiting.
   */
  async placeHold(tenantId: string, userId: string, body: PlaceHold): Promise<HoldView> {
    if (Boolean(body.studentId) === Boolean(body.staffId)) {
      throw new BadRequestException('Name the borrower by studentId or by staffId, not both and not neither.');
    }
    const title = await this.titleRow(tenantId, body.titleId);
    await this.mayWriteAt(tenantId, userId, title.branch_id);
    const label = actorLabel();
    const today = this.today();

    try {
      return await this.db.mutate(async (client, audit) => {
        const borrower = await this.borrowerAt(client, title.branch_id, body);
        const column = borrower.kind === 'student' ? 'student_id' : 'staff_id';
        const { rows: copies } = await client.query<{ status: CopyView['status'] }>(
          'SELECT status FROM library_copy WHERE title_id = $1',
          [title.id],
        );
        if (copies.some((c) => c.status === 'available')) {
          throw new ConflictException(`A copy of "${title.title}" is on the shelf: issue it rather than holding it.`);
        }
        if (!copies.some((c) => c.status === 'on_loan' || c.status === 'on_hold')) {
          throw new ConflictException(`The library holds no copy of "${title.title}" to wait for.`);
        }
        const { rows: out } = await client.query(
          `SELECT 1 FROM library_loan l JOIN library_copy c ON c.tenant_id = l.tenant_id AND c.id = l.copy_id
            WHERE c.title_id = $1 AND l.returned_on IS NULL AND l.${column} = $2`,
          [title.id, borrower.id],
        );
        if (out.length) throw new ConflictException(`${borrower.name} already has "${title.title}" out.`);

        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO library_hold (tenant_id, branch_id, title_id, ${column}, placed_by_label)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [tenantId, title.branch_id, title.id, borrower.id, label],
        );
        const hold = await this.holdById(client, (rows[0] as { id: string }).id, today);
        audit({
          action: 'library.hold_placed',
          entityType: 'library_hold',
          entityId: hold.id,
          branchId: hold.branchId,
          summary: `${borrower.name} joined the queue for "${title.title}" at place ${hold.position}`,
          after: { titleId: title.id, borrower: borrower.id, position: hold.position },
        });
        return hold;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'library_hold_one_active_student') || isUniqueViolation(error, 'library_hold_one_active_staff')) {
        throw new ConflictException(`This borrower is already waiting for "${title.title}".`);
      }
      throw error;
    }
  }

  async listHolds(tenantId: string, userId: string, query: HoldListQuery): Promise<HoldPage> {
    const reach = await this.reachOf(tenantId, userId);
    const today = this.today();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const status = query.status ?? 'active';
    return this.db.withTenant(tenantId, async (client) => {
      const where = `${BORROWED('h', 7)}
        AND (CASE $4::text
               WHEN 'active' THEN h.state IN ('waiting', 'ready')
               WHEN 'waiting' THEN h.state = 'waiting'
               WHEN 'ready' THEN h.state = 'ready'
               WHEN 'closed' THEN h.state IN ('fulfilled', 'cancelled')
               ELSE true END)
        AND ($5::uuid IS NULL OR h.title_id = $5)
        AND ($6::uuid IS NULL OR h.student_id = $6)`;
      const args = [
        reach.everyone,
        reach.branchIds,
        query.branchId ?? null,
        status,
        query.titleId ?? null,
        query.studentId ?? null,
        reach.guardianOf,
        reach.ownRecord,
        userId,
      ];
      const { rows: total } = await client.query<{ n: string }>(`SELECT count(*) AS n FROM library_hold h WHERE ${where}`, args);
      const { rows } = await client.query<HoldRow>(
        `${HOLD_SELECT} WHERE ${where}
          ORDER BY (h.state = 'ready') DESC, (h.state = 'waiting') DESC, h.placed_at, h.id
          LIMIT $10 OFFSET $11`,
        [...args, pageSize, (page - 1) * pageSize],
      );
      return { items: rows.map((r) => holdOf(r, today)), page, pageSize, total: Number(total[0]?.n ?? 0) };
    });
  }

  /**
   * Takes a borrower out of the queue: they asked, or a copy set aside for
   * them went uncollected. A ready hold's copy goes to the next in line, or
   * back to the shelf.
   */
  async cancelHold(tenantId: string, userId: string, holdId: string, reason: string): Promise<HoldView> {
    const why = reason.trim();
    if (why.length < 3) throw new BadRequestException('Cancelling a hold needs a reason.');
    const today = this.today();
    const current = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM library_hold WHERE id = $1', [
        holdId,
      ]);
      return rows[0];
    });
    if (!current) throw new NotFoundException('No such hold.');
    await this.mayWriteAt(tenantId, userId, current.branch_id);
    const label = actorLabel();

    const done = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ state: HoldState; copy_id: string | null; title_id: string }>(
        'SELECT state, copy_id, title_id FROM library_hold WHERE id = $1 FOR UPDATE',
        [holdId],
      );
      const hold = rows[0];
      if (!hold) throw new NotFoundException('No such hold.');
      if (hold.state !== 'waiting' && hold.state !== 'ready') {
        throw new ConflictException(`This hold is already ${hold.state}.`);
      }
      await client.query(
        `UPDATE library_hold SET state = 'cancelled', closed_at = now(), close_reason = $2, closed_by_label = $3
          WHERE id = $1`,
        [holdId, why, label],
      );
      if (hold.state === 'ready' && hold.copy_id) {
        await client.query("UPDATE library_copy SET status = 'available' WHERE id = $1 AND status = 'on_hold'", [
          hold.copy_id,
        ]);
        await this.offerShelf(client, audit, [hold.title_id], today);
      }
      const view = await this.holdById(client, holdId, today);
      audit({
        action: 'library.hold_cancelled',
        entityType: 'library_hold',
        entityId: view.id,
        branchId: view.branchId,
        summary: `${view.borrower.name}'s hold on "${view.title}" was cancelled`,
        reason: why,
        before: { state: hold.state },
        after: { state: 'cancelled' },
      });
      return view;
    });
    // A copy back on the shelf may have been set aside for a hold: say so now.
    void this.notifications.libraryHoldsReady(tenantId);
    return done;
  }

  /**
   * Pairs each title's waiting holds with its copies on the shelf, first come
   * first served: the copy is set aside and the hold becomes ready for the
   * campus's hold days. Skips rows another transaction holds, so two copies
   * coming back at once serve two borrowers rather than one twice.
   */
  private async offerShelf(client: PoolClient, audit: AuditRecorder, titleIds: readonly string[], today: string) {
    for (const titleId of titleIds) {
      for (;;) {
        const { rows: holds } = await client.query<{ id: string; branch_id: string }>(
          `SELECT id, branch_id FROM library_hold WHERE title_id = $1 AND state = 'waiting'
            ORDER BY placed_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`,
          [titleId],
        );
        const hold = holds[0];
        if (!hold) break;
        const { rows: copies } = await client.query<{ id: string; accession_no: string }>(
          `SELECT id, accession_no FROM library_copy WHERE title_id = $1 AND status = 'available'
            ORDER BY accession_no LIMIT 1 FOR UPDATE SKIP LOCKED`,
          [titleId],
        );
        const copy = copies[0];
        if (!copy) break;
        const policy = await this.policyOf(client, hold.branch_id);
        const until = addDays(today, policy.holdDays);
        await client.query("UPDATE library_copy SET status = 'on_hold' WHERE id = $1", [copy.id]);
        await client.query(
          `UPDATE library_hold SET state = 'ready', copy_id = $2, ready_on = $3, ready_until = $4 WHERE id = $1`,
          [hold.id, copy.id, today, until],
        );
        const view = await this.holdById(client, hold.id, today);
        audit({
          action: 'library.hold_ready',
          entityType: 'library_hold',
          entityId: view.id,
          branchId: view.branchId,
          summary: `Copy ${copy.accession_no} of "${view.title}" was set aside for ${view.borrower.name} until ${until}`,
          before: { state: 'waiting', copyStatus: 'available' },
          after: { state: 'ready', copyId: copy.id, readyUntil: until, copyStatus: 'on_hold' },
        });
      }
    }
  }

  /**
   * The borrower's own hold on this title is fulfilled by the loan, whichever
   * copy it was waiting on. A copy set aside for them that they did not take
   * goes back to the queue.
   */
  private async fulfilHold(
    client: PoolClient,
    audit: AuditRecorder,
    copy: CopyRow,
    borrower: { kind: 'student' | 'staff'; id: string; name: string },
    loanId: string,
    label: string,
    today: string,
  ): Promise<void> {
    const column = borrower.kind === 'student' ? 'student_id' : 'staff_id';
    const { rows } = await client.query<{ id: string; state: HoldState; copy_id: string | null }>(
      `SELECT id, state, copy_id FROM library_hold
        WHERE title_id = $1 AND ${column} = $2 AND state IN ('waiting', 'ready') FOR UPDATE`,
      [copy.title_id, borrower.id],
    );
    const hold = rows[0];
    if (!hold) return;
    await client.query(
      `UPDATE library_hold SET state = 'fulfilled', loan_id = $2, closed_at = now(), closed_by_label = $3 WHERE id = $1`,
      [hold.id, loanId, label],
    );
    audit({
      action: 'library.hold_fulfilled',
      entityType: 'library_hold',
      entityId: hold.id,
      branchId: copy.branch_id,
      summary: `${borrower.name}'s hold was fulfilled with copy ${copy.accession_no}`,
      before: { state: hold.state },
      after: { state: 'fulfilled', loanId },
    });
    if (hold.state === 'ready' && hold.copy_id && hold.copy_id !== copy.id) {
      await client.query("UPDATE library_copy SET status = 'available' WHERE id = $1 AND status = 'on_hold'", [
        hold.copy_id,
      ]);
      await this.offerShelf(client, audit, [copy.title_id], today);
    }
  }

  private async holdById(client: PoolClient, holdId: string, today: string): Promise<HoldView> {
    const { rows } = await client.query<HoldRow>(`${HOLD_SELECT} WHERE h.id = $1`, [holdId]);
    return holdOf(rows[0] as HoldRow, today);
  }

  // ---------------------------------------------------- policy and stock

  async setPolicy(tenantId: string, userId: string, body: SetLibraryPolicy): Promise<LibraryPolicy> {
    await this.mayWriteAt(tenantId, userId, body.branchId);
    const before = await this.db.withTenant(tenantId, (client) => this.policyOf(client, body.branchId));
    const maxRenewals = body.maxRenewals ?? before.maxRenewals;
    const holdDays = body.holdDays ?? before.holdDays;
    if (
      before.configured &&
      before.loanDays === body.loanDays &&
      before.finePerDayPaise === body.finePerDayPaise &&
      before.maxOpenLoans === body.maxOpenLoans &&
      before.maxRenewals === maxRenewals &&
      before.holdDays === holdDays
    ) {
      return before;
    }
    return this.db.mutate(async (client, audit) => {
      await client.query(
        `INSERT INTO library_policy
           (tenant_id, branch_id, loan_days, fine_per_day_paise, max_open_loans, max_renewals, hold_days)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (tenant_id, branch_id) DO UPDATE
           SET loan_days = EXCLUDED.loan_days,
               fine_per_day_paise = EXCLUDED.fine_per_day_paise,
               max_open_loans = EXCLUDED.max_open_loans,
               max_renewals = EXCLUDED.max_renewals,
               hold_days = EXCLUDED.hold_days`,
        [tenantId, body.branchId, body.loanDays, body.finePerDayPaise, body.maxOpenLoans, maxRenewals, holdDays],
      );
      const after = await this.policyOf(client, body.branchId);
      audit({
        action: 'library.policy_set',
        entityType: 'library_policy',
        entityId: body.branchId,
        branchId: body.branchId,
        summary: `The library's lending rules were set: ${after.loanDays} days, ${money(after.finePerDayPaise)} a day late`,
        before: pick(before),
        after: pick(after),
      });
      return after;
    });
  }

  // ----------------------------------------------------------- helpers

  private async titleRow(tenantId: string, titleId: string): Promise<TitleRow> {
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<TitleRow>(
        'SELECT id, branch_id, title, author, isbn, subject, language FROM library_title WHERE id = $1',
        [titleId],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such title.');
    return row;
  }

  /**
   * One change to one copy, under the copy's lock - the same lock issue takes,
   * so a withdrawal and an issue of the same copy cannot both go through.
   * When `unchanged` says the copy already reads as asked, nothing is written
   * or audited.
   */
  private async changeCopy(
    tenantId: string,
    userId: string,
    copyId: string,
    change: (client: PoolClient, copy: CopyRow, audit: AuditRecorder) => Promise<void>,
    unchanged?: (copy: CopyRow) => boolean,
  ): Promise<TitleView> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<CopyRow>(
        'SELECT id, branch_id, title_id, accession_no, status, price_paise, status_note, rack_id, shelf FROM library_copy WHERE id = $1',
        [copyId],
      );
      return rows[0];
    });
    if (!found) throw new NotFoundException('No such copy at this school.');
    await this.mayWriteAt(tenantId, userId, found.branch_id);

    const view = async (client: PoolClient, titleId: string) => {
      const { rows } = await client.query<TitleRow>(
        'SELECT id, branch_id, title, author, isbn, subject, language FROM library_title WHERE id = $1',
        [titleId],
      );
      return (await this.titlesWithCopies(client, rows))[0] as TitleView;
    };
    if (unchanged?.(found)) return this.db.withTenant(tenantId, (client) => view(client, found.title_id));

    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<CopyRow>(
        `SELECT id, branch_id, title_id, accession_no, status, price_paise, status_note, rack_id, shelf
           FROM library_copy WHERE id = $1 FOR UPDATE`,
        [copyId],
      );
      const copy = rows[0];
      if (!copy) throw new NotFoundException('No such copy at this school.');
      await change(client, copy, audit);
      return view(client, copy.title_id);
    });
  }

  /** What an import would do, row by row, without writing anything. */
  private async planImport(client: PoolClient, branchId: string, input: readonly ImportCatalogueRow[]) {
    interface NewTitle {
      id?: string;
      title: string;
      author: string | null;
      isbn: string | null;
      subject: string | null;
      language: string | null;
    }
    const { rows: held } = await client.query<{ id: string; title: string; author: string | null; isbn: string | null }>(
      'SELECT id, title, author, isbn FROM library_title WHERE branch_id = $1',
      [branchId],
    );
    const byIsbn = new Map<string, string>();
    const byName = new Map<string, string>();
    for (const t of held) {
      if (t.isbn) byIsbn.set(isbnKey(t.isbn), t.id);
      byName.set(nameKey(t.title, t.author), t.id);
    }
    const wanted = input.map((r) => r.accessionNo.trim().toLowerCase()).filter(Boolean);
    const { rows: taken } = await client.query<{ accession_no: string }>(
      'SELECT lower(accession_no) AS accession_no FROM library_copy WHERE lower(accession_no) = ANY($1::text[])',
      [wanted],
    );
    const inUse = new Set(taken.map((t) => t.accession_no));
    const racks = await this.racksAt(client, branchId);
    const rackByCode = new Map([...racks.values()].filter((r) => !r.retired_at).map((r) => [r.code.toLowerCase(), r]));

    const seen = new Set<string>();
    const newTitles = new Map<string, NewTitle>();
    const copies: {
      titleId: string | null;
      group: NewTitle | null;
      accessionNo: string;
      pricePaise: number | null;
      rackId: string | null;
      shelf: number | null;
    }[] = [];
    const outcomes: ImportCatalogueOutcome[] = input.map((raw, i) => {
      const accessionNo = raw.accessionNo.trim();
      const title = raw.title.trim();
      const author = clean(raw.author);
      const isbn = clean(raw.isbn);
      const refuse = (reason: string): ImportCatalogueOutcome => ({
        row: i + 1,
        accessionNo,
        title,
        action: 'refused',
        titleId: null,
        reason,
      });
      if (!title) return refuse('The row has no title.');
      if (title.length > 200) return refuse('A title is at most 200 characters.');
      if (author && author.length > 200) return refuse('An author is at most 200 characters.');
      if (isbn && !/^[0-9Xx-]{10,17}$/.test(isbn)) return refuse(`ISBN ${isbn} is not 10 to 17 digits, X and hyphens.`);
      const subject = clean(raw.subject);
      if (subject && subject.length > 80) return refuse('A subject is at most 80 characters.');
      const language = clean(raw.language);
      if (language && language.length > 40) return refuse('A language is at most 40 characters.');
      if (!accessionNo) return refuse('The row has no accession number.');
      if (!/^[A-Za-z0-9][A-Za-z0-9/._-]{0,39}$/.test(accessionNo)) {
        return refuse(`Accession number ${accessionNo} is not letters, digits and / . _ - up to 40 characters.`);
      }
      const key = accessionNo.toLowerCase();
      if (seen.has(key)) return refuse(`Accession number ${accessionNo} is on an earlier row.`);
      seen.add(key);
      if (inUse.has(key)) return refuse(`Accession number ${accessionNo} is already in use at this school.`);
      const rackCode = clean(raw.rack);
      const rack = rackCode ? rackByCode.get(rackCode.toLowerCase()) : undefined;
      if (rackCode && !rack) return refuse(`There is no rack ${rackCode} at this campus: add it first.`);
      if (raw.shelf !== undefined && !rack) return refuse('A shelf needs a rack.');
      if (rack && raw.shelf !== undefined && raw.shelf > rack.shelves) {
        return refuse(`Rack ${rack.code} has ${rack.shelves} shelves, not ${raw.shelf}.`);
      }
      const rackId = rack?.id ?? null;
      const shelf = rack ? (raw.shelf ?? null) : null;

      const existing = (isbn && byIsbn.get(isbnKey(isbn))) || (!isbn && byName.get(nameKey(title, author))) || null;
      const pricePaise = raw.pricePaise ?? null;
      if (existing) {
        copies.push({ titleId: existing, group: null, accessionNo, pricePaise, rackId, shelf });
        return { row: i + 1, accessionNo, title, action: 'add_copy', titleId: existing, reason: null };
      }
      const groupKey = isbn ? `isbn:${isbnKey(isbn)}` : `name:${nameKey(title, author)}`;
      let group = newTitles.get(groupKey);
      const first = !group;
      if (!group) {
        group = { title, author, isbn, subject, language };
        newTitles.set(groupKey, group);
      }
      copies.push({ titleId: null, group, accessionNo, pricePaise, rackId, shelf });
      return { row: i + 1, accessionNo, title, action: first ? 'new_title' : 'add_copy', titleId: null, reason: null };
    });

    const refused = outcomes.filter((o) => o.action === 'refused').length;
    return {
      newTitles,
      copies,
      result: {
        newTitles: newTitles.size,
        copiesAdded: copies.length,
        refused,
        rows: outcomes,
      },
    };
  }

  /** A mutation whose only conflicts are duplicate accession numbers. */
  private async mutateUnique<T>(fn: (client: PoolClient, audit: AuditRecorder) => Promise<T>): Promise<T> {
    try {
      return await this.db.mutate(fn);
    } catch (error) {
      if (isUniqueViolation(error, 'library_copy_accession_unique')) {
        throw new ConflictException('An accession number is already in use at this school.');
      }
      throw error;
    }
  }

  private noRepeats(copies: readonly NewCopy[]): void {
    const seen = new Set<string>();
    for (const copy of copies) {
      const key = copy.accessionNo.toLowerCase();
      if (seen.has(key)) throw new BadRequestException(`Accession number ${copy.accessionNo} is listed twice.`);
      seen.add(key);
    }
  }

  private async insertCopies(
    client: PoolClient,
    tenantId: string,
    title: TitleRow,
    copies: readonly NewCopy[],
  ): Promise<void> {
    const racks = await this.racksAt(client, title.branch_id);
    for (const copy of copies) {
      const place = placeOn(racks, copy.rackId ?? null, copy.shelf ?? null, copy.accessionNo);
      await client.query(
        `INSERT INTO library_copy (tenant_id, branch_id, title_id, accession_no, price_paise, rack_id, shelf)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [tenantId, title.branch_id, title.id, copy.accessionNo, copy.pricePaise ?? null, place.rackId, place.shelf],
      );
    }
  }

  private async titlesWithCopies(client: PoolClient, titles: readonly TitleRow[]): Promise<TitleView[]> {
    if (!titles.length) return [];
    const { rows } = await client.query<CopyRow>(
      `SELECT c.id, c.branch_id, c.title_id, c.accession_no, c.status, c.price_paise, c.status_note,
              c.rack_id, rk.code AS rack_code, c.shelf
         FROM library_copy c
         LEFT JOIN library_rack rk ON rk.tenant_id = c.tenant_id AND rk.id = c.rack_id
        WHERE c.title_id = ANY($1::uuid[]) ORDER BY c.accession_no`,
      [titles.map((t) => t.id)],
    );
    const { rows: queues } = await client.query<{ title_id: string; n: string }>(
      `SELECT title_id, count(*) AS n FROM library_hold
        WHERE title_id = ANY($1::uuid[]) AND state = 'waiting' GROUP BY title_id`,
      [titles.map((t) => t.id)],
    );
    const waiting = new Map(queues.map((q) => [q.title_id, Number(q.n)]));
    return titles.map((t) => {
      const copies: CopyView[] = rows
        .filter((c) => c.title_id === t.id)
        .map((c) => ({
          id: c.id,
          accessionNo: c.accession_no,
          status: c.status,
          pricePaise: c.price_paise,
          statusNote: c.status_note ?? null,
          rackId: c.rack_id ?? null,
          rackCode: c.rack_code ?? null,
          shelf: c.shelf ?? null,
        }));
      const live = copies.filter((c) => (LIVE as readonly string[]).includes(c.status));
      return {
        id: t.id,
        branchId: t.branch_id,
        title: t.title,
        author: t.author,
        isbn: t.isbn,
        subject: t.subject,
        language: t.language,
        copyCount: live.length,
        availableCount: live.filter((c) => c.status === 'available').length,
        waitingHolds: waiting.get(t.id) ?? 0,
        copies,
      };
    });
  }

  private async policyOf(client: PoolClient, branchId: string): Promise<LibraryPolicy> {
    const { rows } = await client.query<{
      loan_days: number;
      fine_per_day_paise: number;
      max_open_loans: number;
      max_renewals: number;
      hold_days: number;
    }>(
      `SELECT loan_days, fine_per_day_paise, max_open_loans, max_renewals, hold_days
         FROM library_policy WHERE branch_id = $1`,
      [branchId],
    );
    const row = rows[0];
    return row
      ? {
          branchId,
          loanDays: row.loan_days,
          finePerDayPaise: row.fine_per_day_paise,
          maxOpenLoans: row.max_open_loans,
          maxRenewals: row.max_renewals,
          holdDays: row.hold_days,
          configured: true,
        }
      : { branchId, ...DEFAULT_POLICY, configured: false };
  }

  /** The borrower must exist at the copy's own campus; anything else reads as not found. */
  private async borrowerAt(
    client: PoolClient,
    branchId: string,
    body: Pick<IssueLoan, 'studentId' | 'staffId'>,
  ): Promise<{ kind: 'student' | 'staff'; id: string; name: string }> {
    const student = Boolean(body.studentId);
    const { rows } = await client.query<{ id: string; full_name: string }>(
      `SELECT id, full_name FROM ${student ? 'student' : 'staff'} WHERE id = $1 AND branch_id = $2`,
      [student ? body.studentId : body.staffId, branchId],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException(`No such ${student ? 'pupil' : 'member of staff'} at this campus.`);
    return { kind: student ? 'student' : 'staff', id: row.id, name: row.full_name };
  }

  private async loanById(client: PoolClient, loanId: string, today: string): Promise<LoanView> {
    const { rows } = await client.query<LoanRow>(`${LOAN_SELECT} WHERE l.id = $1`, [loanId]);
    return loanOf(rows[0] as LoanRow, today);
  }
}

// ---------------------------------------------------------------- pure

/**
 * A loan's or a hold's reach: the campus filter, or - for a guardian and a pupil,
 * whose grants name no campus - the borrower being their own child or themselves.
 * $n says whether the caller is a guardian, $n+1 a pupil, $n+2 is their login.
 */
const BORROWED = (alias: string, n: number) =>
  `(($1::boolean OR ${alias}.branch_id = ANY($2::uuid[]))
     OR (${alias}.student_id IS NOT NULL AND (
          ($${n}::boolean AND EXISTS (SELECT 1 FROM student_guardian fg
                                       WHERE fg.student_id = ${alias}.student_id AND fg.user_id = $${n + 2}::uuid))
       OR ($${n + 1}::boolean AND EXISTS (SELECT 1 FROM student fs
                                           WHERE fs.id = ${alias}.student_id AND fs.user_id = $${n + 2}::uuid)))))
   AND ($3::uuid IS NULL OR ${alias}.branch_id = $3::uuid)`;

/** The campus filter every read shares: $1 everyone, $2 campuses reached, $3 one campus asked for. */
const CAMPUS = (alias: string) =>
  `($1::boolean OR ${alias}.branch_id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR ${alias}.branch_id = $3::uuid)`;

function loanOf(row: LoanRow, today: string): LoanView {
  const closed = row.returned_on !== null;
  const lateTo = closed ? (row.returned_on as string) : today;
  const finePaise = closed
    ? (row.fine_paise ?? 0)
    : overdueFine(row.due_on, today, row.fine_per_day_paise, row.price_paise);
  return {
    id: row.id,
    branchId: row.branch_id,
    copyId: row.copy_id,
    accessionNo: row.accession_no,
    titleId: row.title_id,
    title: row.title,
    borrower: {
      kind: row.student_id ? 'student' : 'staff',
      id: (row.student_id ?? row.staff_id) as string,
      name: row.borrower_name,
      label: row.borrower_label,
    },
    issuedOn: row.issued_on,
    dueOn: row.due_on,
    returnedOn: row.returned_on,
    outcome: row.outcome,
    daysOverdue: Math.max(0, daysBetween(row.due_on, lateTo)),
    finePaise,
    fineState: row.fine_state,
    fineNote: row.fine_note,
    renewals: row.renewals,
    rackCode: row.rack_code ?? null,
    shelf: row.shelf ?? null,
  };
}

function holdOf(row: HoldRow, today: string): HoldView {
  return {
    id: row.id,
    branchId: row.branch_id,
    titleId: row.title_id,
    title: row.title,
    borrower: {
      kind: row.student_id ? 'student' : 'staff',
      id: (row.student_id ?? row.staff_id) as string,
      name: row.borrower_name,
      label: row.borrower_label,
    },
    placedAt: new Date(row.placed_at).toISOString(),
    state: row.state,
    position: row.position === null ? null : Number(row.position),
    copyId: row.copy_id,
    accessionNo: row.state === 'ready' || row.state === 'fulfilled' ? row.accession_no : null,
    readyOn: row.ready_on,
    readyUntil: row.ready_until,
    expired: row.state === 'ready' && row.ready_until !== null && row.ready_until < today,
    loanId: row.loan_id,
    closedAt: row.closed_at ? new Date(row.closed_at).toISOString() : null,
    closeReason: row.close_reason,
  };
}

/** Whole paise for the days a book is late, never more than the book is worth when its price is known. */
export function overdueFine(dueOn: string, on: string, perDayPaise: number, pricePaise: number | null): number {
  const late = Math.max(0, daysBetween(dueOn, on));
  const fine = late * perDayPaise;
  return pricePaise === null ? fine : Math.min(fine, pricePaise);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function realDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function money(paise: number): string {
  const rupees = paise / 100;
  return `₹${Number.isInteger(rupees) ? rupees : rupees.toFixed(2)}`;
}

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** ISBNs compare without hyphens, and with an x as an X. */
function isbnKey(isbn: string): string {
  return isbn.replaceAll('-', '').toUpperCase();
}

/** A title without an ISBN is the same book when its title and author match, in any case and spacing. */
function nameKey(title: string, author: string | null): string {
  const norm = (v: string | null) => (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${norm(title)}|${norm(author)}`;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function pick(p: LibraryPolicy) {
  return {
    loanDays: p.loanDays,
    finePerDayPaise: p.finePerDayPaise,
    maxOpenLoans: p.maxOpenLoans,
    maxRenewals: p.maxRenewals,
    holdDays: p.holdDays,
  };
}

function rackOf(row: RackRow, copies: number, available: number): RackView {
  return {
    id: row.id,
    branchId: row.branch_id,
    code: row.code,
    name: row.name,
    shelves: row.shelves,
    retired: row.retired_at !== null,
    copies,
    available,
  };
}

/**
 * Where a new copy goes: on a live rack of its campus, on a shelf the rack has.
 * Nothing asked, nowhere: a copy may be catalogued before it is shelved.
 */
function placeOn(
  racks: ReadonlyMap<string, RackRow>,
  rackId: string | null,
  shelf: number | null,
  accessionNo: string,
): { rackId: string | null; shelf: number | null } {
  if (!rackId) {
    if (shelf !== null) throw new BadRequestException(`Copy ${accessionNo}: a shelf needs a rack.`);
    return { rackId: null, shelf: null };
  }
  const rack = racks.get(rackId);
  if (!rack) throw new BadRequestException(`Copy ${accessionNo}: that rack is not at this campus.`);
  if (rack.retired_at) throw new ConflictException(`Rack ${rack.code} is retired: choose another.`);
  if (shelf !== null && shelf > rack.shelves) {
    throw new BadRequestException(`Rack ${rack.code} has ${rack.shelves} shelves, not ${shelf}.`);
  }
  return { rackId, shelf };
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  const e = error as { code?: string; constraint?: string } | undefined;
  return e?.code === '23505' && e.constraint === constraint;
}

function actorLabel(): string {
  const context = currentContext();
  const label = context?.actorLabel ?? context?.userId;
  if (!label) throw new ForbiddenException('Not permitted.');
  return label;
}

function checkViolation(error: unknown, constraint: string): boolean {
  const e = error as { code?: string; constraint?: string } | undefined;
  return e?.code === '23514' && e.constraint === constraint;
}
