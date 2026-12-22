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
import type {
  AddCopies,
  CopyView,
  CreateTitle,
  FineState,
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
  ReturnLoan,
  SetLibraryPolicy,
  StaffBorrowerList,
  StaffBorrowerQuery,
  TitlePage,
  TitleSearchQuery,
  TitleView,
  UpdateTitle,
} from './library.dto';

const NOT_AT_CAMPUS = 'Not permitted at this campus.';
const DEFAULT_POLICY = { loanDays: 14, finePerDayPaise: 100, maxOpenLoans: 3 } as const;
const MAX_LOAN_DAYS = 180;
const DEFAULT_PAGE_SIZE = 25;

interface Reach {
  readonly everyone: boolean;
  readonly branchIds: readonly string[];
}

interface CopyRow {
  id: string;
  branch_id: string;
  title_id: string;
  accession_no: string;
  status: CopyView['status'];
  price_paise: number | null;
  status_note?: string | null;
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
         l.outcome, l.fine_per_day_paise, l.fine_paise, l.fine_state, l.fine_note
    FROM library_loan l
    JOIN library_copy c ON c.tenant_id = l.tenant_id AND c.id = l.copy_id
    JOIN library_title t ON t.tenant_id = c.tenant_id AND t.id = c.title_id
    LEFT JOIN student st ON st.tenant_id = l.tenant_id AND st.id = l.student_id
    LEFT JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
    LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
    LEFT JOIN staff sf ON sf.tenant_id = l.tenant_id AND sf.id = l.staff_id`;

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
  ) {}

  /** Today at the school. A method so a test could stand it on a known day. */
  today(): string {
    return schoolDay(new Date());
  }

  // ------------------------------------------------------------- reach

  private async reachOf(tenantId: string, userId: string): Promise<Reach> {
    const scope = await this.scope.studentScope(tenantId, userId);
    return { everyone: scope.everyone, branchIds: scope.branchIds };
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
      const { rows: counts } = await client.query<{ titles: string; copies: string }>(
        `SELECT (SELECT count(*) FROM library_title t WHERE ${CAMPUS('t')}) AS titles,
                (SELECT count(*) FROM library_copy c WHERE ${CAMPUS('c')}
                    AND c.status IN ('available', 'on_loan')) AS copies`,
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
                         WHERE ca.tenant_id = t.tenant_id AND ca.title_id = t.id AND ca.status = 'available'))`;
      const args = [
        reach.everyone,
        reach.branchIds,
        query.branchId ?? null,
        like,
        stripped,
        query.availableOnly === true,
      ];
      const { rows: total } = await client.query<{ n: string }>(
        `SELECT count(*) AS n FROM library_title t WHERE ${where}`,
        args,
      );
      const { rows } = await client.query<TitleRow>(
        `SELECT t.id, t.branch_id, t.title, t.author, t.isbn, t.subject, t.language
           FROM library_title t WHERE ${where}
          ORDER BY lower(t.title), t.id LIMIT $7 OFFSET $8`,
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
      const where = `${CAMPUS('l')}
        AND (CASE $4::text
               WHEN 'open' THEN l.returned_on IS NULL
               WHEN 'overdue' THEN l.returned_on IS NULL AND l.due_on < $5::date
               WHEN 'returned' THEN l.returned_on IS NOT NULL
               WHEN 'owed' THEN l.fine_state = 'due'
               ELSE true END)
        AND ($6::text IS NULL OR t.title ILIKE $6 OR c.accession_no ILIKE $6
             OR coalesce(st.full_name, sf.full_name) ILIKE $6)
        AND ($7::uuid IS NULL OR l.student_id = $7)`;
      const args = [reach.everyone, reach.branchIds, query.branchId ?? null, status, today, like, query.studentId ?? null];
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
          LIMIT $8 OFFSET $9`,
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

    return this.mutateUnique(async (client, audit) => {
      await this.insertCopies(client, tenantId, current, body.copies);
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
    return this.changeCopy(tenantId, userId, copyId, async (client, copy, audit) => {
      if (copy.status !== 'withdrawn' && copy.status !== 'lost') {
        throw new ConflictException(`Copy ${copy.accession_no} is ${copy.status.replace('_', ' ')}, not off the shelf.`);
      }
      await client.query("UPDATE library_copy SET status = 'available', status_note = NULL WHERE id = $1", [copy.id]);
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
    return this.mutateUnique(async (client, audit) => {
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
        `INSERT INTO library_copy (tenant_id, branch_id, title_id, accession_no, price_paise)
         SELECT $1, $2, c.title_id, c.accession_no, c.price_paise
           FROM unnest($3::uuid[], $4::text[], $5::int[]) AS c(title_id, accession_no, price_paise)`,
        [
          tenantId,
          body.branchId,
          copies.map((c) => c.titleId),
          copies.map((c) => c.accessionNo),
          copies.map((c) => c.pricePaise),
        ],
      );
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
        if (copy.status !== 'available') {
          throw new ConflictException(
            copy.status === 'on_loan'
              ? `Copy ${copy.accession_no} is already out on loan.`
              : `Copy ${copy.accession_no} is ${copy.status} and cannot be issued.`,
          );
        }

        const borrower = await this.borrowerAt(client, copy.branch_id, body);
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
        const loan = await this.loanById(client, (rows[0] as { id: string }).id, today);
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

    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        id: string;
        copy_id: string;
        due_on: string;
        returned_on: string | null;
        fine_per_day_paise: number;
        price_paise: number | null;
        accession_no: string;
      }>(
        `SELECT l.id, l.copy_id, to_char(l.due_on, 'YYYY-MM-DD') AS due_on,
                to_char(l.returned_on, 'YYYY-MM-DD') AS returned_on,
                l.fine_per_day_paise, c.price_paise, c.accession_no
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

  // ---------------------------------------------------- policy and stock

  async setPolicy(tenantId: string, userId: string, body: SetLibraryPolicy): Promise<LibraryPolicy> {
    await this.mayWriteAt(tenantId, userId, body.branchId);
    const before = await this.db.withTenant(tenantId, (client) => this.policyOf(client, body.branchId));
    if (
      before.configured &&
      before.loanDays === body.loanDays &&
      before.finePerDayPaise === body.finePerDayPaise &&
      before.maxOpenLoans === body.maxOpenLoans
    ) {
      return before;
    }
    return this.db.mutate(async (client, audit) => {
      await client.query(
        `INSERT INTO library_policy (tenant_id, branch_id, loan_days, fine_per_day_paise, max_open_loans)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, branch_id) DO UPDATE
           SET loan_days = EXCLUDED.loan_days,
               fine_per_day_paise = EXCLUDED.fine_per_day_paise,
               max_open_loans = EXCLUDED.max_open_loans`,
        [tenantId, body.branchId, body.loanDays, body.finePerDayPaise, body.maxOpenLoans],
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
        'SELECT id, branch_id, title_id, accession_no, status, price_paise, status_note FROM library_copy WHERE id = $1',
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
        `SELECT id, branch_id, title_id, accession_no, status, price_paise, status_note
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

    const seen = new Set<string>();
    const newTitles = new Map<string, NewTitle>();
    const copies: { titleId: string | null; group: NewTitle | null; accessionNo: string; pricePaise: number | null }[] =
      [];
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

      const existing = (isbn && byIsbn.get(isbnKey(isbn))) || (!isbn && byName.get(nameKey(title, author))) || null;
      const pricePaise = raw.pricePaise ?? null;
      if (existing) {
        copies.push({ titleId: existing, group: null, accessionNo, pricePaise });
        return { row: i + 1, accessionNo, title, action: 'add_copy', titleId: existing, reason: null };
      }
      const groupKey = isbn ? `isbn:${isbnKey(isbn)}` : `name:${nameKey(title, author)}`;
      let group = newTitles.get(groupKey);
      const first = !group;
      if (!group) {
        group = { title, author, isbn, subject, language };
        newTitles.set(groupKey, group);
      }
      copies.push({ titleId: null, group, accessionNo, pricePaise });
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
    for (const copy of copies) {
      await client.query(
        `INSERT INTO library_copy (tenant_id, branch_id, title_id, accession_no, price_paise)
         VALUES ($1, $2, $3, $4, $5)`,
        [tenantId, title.branch_id, title.id, copy.accessionNo, copy.pricePaise ?? null],
      );
    }
  }

  private async titlesWithCopies(client: PoolClient, titles: readonly TitleRow[]): Promise<TitleView[]> {
    if (!titles.length) return [];
    const { rows } = await client.query<CopyRow>(
      `SELECT id, branch_id, title_id, accession_no, status, price_paise, status_note
         FROM library_copy WHERE title_id = ANY($1::uuid[]) ORDER BY accession_no`,
      [titles.map((t) => t.id)],
    );
    return titles.map((t) => {
      const copies: CopyView[] = rows
        .filter((c) => c.title_id === t.id)
        .map((c) => ({
          id: c.id,
          accessionNo: c.accession_no,
          status: c.status,
          pricePaise: c.price_paise,
          statusNote: c.status_note ?? null,
        }));
      const live = copies.filter((c) => c.status === 'available' || c.status === 'on_loan');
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
        copies,
      };
    });
  }

  private async policyOf(client: PoolClient, branchId: string): Promise<LibraryPolicy> {
    const { rows } = await client.query<{
      loan_days: number;
      fine_per_day_paise: number;
      max_open_loans: number;
    }>('SELECT loan_days, fine_per_day_paise, max_open_loans FROM library_policy WHERE branch_id = $1', [branchId]);
    const row = rows[0];
    return row
      ? {
          branchId,
          loanDays: row.loan_days,
          finePerDayPaise: row.fine_per_day_paise,
          maxOpenLoans: row.max_open_loans,
          configured: true,
        }
      : { branchId, ...DEFAULT_POLICY, configured: false };
  }

  /** The borrower must exist at the copy's own campus; anything else reads as not found. */
  private async borrowerAt(
    client: PoolClient,
    branchId: string,
    body: IssueLoan,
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
  return { loanDays: p.loanDays, finePerDayPaise: p.finePerDayPaise, maxOpenLoans: p.maxOpenLoans };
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
