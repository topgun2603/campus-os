import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { ScopeService } from '../authz/scope.service';
import { schoolDay } from '../dash/dash.service';
import { csvOf } from '../careers/careers-pipeline';
import type {
  CloseStockCheck,
  LibraryReport,
  LibraryReportQuery,
  ScanOutcome,
  ScanResult,
  StockCheckList,
  StockCheckView,
  StockCopy,
} from './library-reports.dto';
import type { LibraryCampusQuery } from './library.dto';

const NOT_AT_CAMPUS = 'Not permitted at this campus.';
const MISSING_SHOWN = 500;

interface Reach {
  readonly everyone: boolean;
  readonly branchIds: readonly string[];
}

interface CheckRow {
  id: string;
  branch_id: string;
  state: 'open' | 'closed';
  started_at: Date;
  started_by_label: string;
  closed_at: Date | null;
  closed_by_label: string | null;
  missing: number | null;
  marked_lost: number | null;
  note: string | null;
}

interface CopyRow {
  copy_id: string;
  accession_no: string;
  title_id: string;
  title: string;
  status: string;
  rack_code: string | null;
  shelf: number | null;
}

/**
 * Library reports and the stock check (S4-API-130).
 *
 * **Reports are of a campus, over a range.** What was issued and returned, the
 * titles borrowed most, pupils' borrowing by class, and the fines fixed on the
 * loans that closed in the range - charged, and how much of that was settled,
 * waived or is still owed. The same reach as every other library read: the
 * campuses the caller's grants name. A family's grant names none, so a parent
 * or a pupil reads zeros rather than the school's figures.
 *
 * **The overdue list leaves the system as a spreadsheet**, with pupils' names in
 * it, so each download is recorded in the audit trail.
 *
 * **A stock check is a walk of the shelves.** One open check per campus.
 * Scanning a copy marks it seen, once. Missing is what the records put on the
 * shelf - available, or set aside for a hold - and nobody scanned, counted when
 * asked. Closing can record the missing as lost, each copy with its own audit
 * event; a copy set aside for a hold is left alone, because a hold is waiting
 * on it and the desk should let the hold go first.
 */
@Injectable()
export class LibraryReportsService {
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

  private reaches(reach: Reach, branchId: string): boolean {
    return reach.everyone || reach.branchIds.includes(branchId);
  }

  // ----------------------------------------------------------- reports

  async report(tenantId: string, userId: string, query: LibraryReportQuery): Promise<LibraryReport> {
    const { from, to } = range(query.from, query.to);
    const reach = await this.reachOf(tenantId, userId);
    const today = this.today();
    return this.db.withTenant(tenantId, async (client) => {
      const args = [reach.everyone, reach.branchIds, query.branchId ?? null, from, to, today];
      const { rows: counts } = await client.query<{
        issued: string;
        returned: string;
        lost: string;
        staff_loans: string;
        returned_late: string;
        overdue_now: string;
        charged: string;
        settled: string;
        waived: string;
        owed: string;
      }>(
        `SELECT count(*) FILTER (WHERE l.issued_on BETWEEN $4::date AND $5::date) AS issued,
                count(*) FILTER (WHERE l.outcome = 'returned' AND l.returned_on BETWEEN $4::date AND $5::date) AS returned,
                count(*) FILTER (WHERE l.outcome = 'lost' AND l.returned_on BETWEEN $4::date AND $5::date) AS lost,
                count(*) FILTER (WHERE l.staff_id IS NOT NULL AND l.issued_on BETWEEN $4::date AND $5::date) AS staff_loans,
                count(*) FILTER (WHERE l.outcome = 'returned' AND l.returned_on BETWEEN $4::date AND $5::date
                                   AND l.returned_on > l.due_on) AS returned_late,
                count(*) FILTER (WHERE l.returned_on IS NULL AND l.due_on < $6::date) AS overdue_now,
                coalesce(sum(l.fine_paise) FILTER (WHERE l.returned_on BETWEEN $4::date AND $5::date), 0) AS charged,
                coalesce(sum(l.fine_paise) FILTER (WHERE l.returned_on BETWEEN $4::date AND $5::date
                                                     AND l.fine_state = 'settled'), 0) AS settled,
                coalesce(sum(l.fine_paise) FILTER (WHERE l.returned_on BETWEEN $4::date AND $5::date
                                                     AND l.fine_state = 'waived'), 0) AS waived,
                coalesce(sum(l.fine_paise) FILTER (WHERE l.returned_on BETWEEN $4::date AND $5::date
                                                     AND l.fine_state = 'due'), 0) AS owed
           FROM library_loan l
          WHERE ${CAMPUS('l')}`,
        args,
      );
      const { rows: titles } = await client.query<{ title_id: string; title: string; author: string | null; loans: string }>(
        `SELECT t.id AS title_id, t.title, t.author, count(*) AS loans
           FROM library_loan l
           JOIN library_copy c ON c.tenant_id = l.tenant_id AND c.id = l.copy_id
           JOIN library_title t ON t.tenant_id = c.tenant_id AND t.id = c.title_id
          WHERE ${CAMPUS('l')} AND l.issued_on BETWEEN $4::date AND $5::date
          GROUP BY t.id, t.title, t.author
          ORDER BY count(*) DESC, t.title, t.id
          LIMIT 10`,
        args.slice(0, 5),
      );
      const { rows: classes } = await client.query<{
        class_id: string | null;
        class_name: string | null;
        loans: string;
        borrowers: string;
      }>(
        `SELECT k.id AS class_id, k.name AS class_name, count(*) AS loans, count(DISTINCT l.student_id) AS borrowers
           FROM library_loan l
           JOIN student s ON s.tenant_id = l.tenant_id AND s.id = l.student_id
           LEFT JOIN section sec ON sec.tenant_id = s.tenant_id AND sec.id = s.section_id
           LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
          WHERE ${CAMPUS('l')} AND l.issued_on BETWEEN $4::date AND $5::date
          GROUP BY k.id, k.name, k.ordinal
          ORDER BY count(*) DESC, k.ordinal NULLS LAST, k.name`,
        args.slice(0, 5),
      );
      const c = counts[0];
      const n = (v: string | undefined) => Number(v ?? 0);
      return {
        from,
        to,
        issued: n(c?.issued),
        returned: n(c?.returned),
        lost: n(c?.lost),
        staffLoans: n(c?.staff_loans),
        returnedLate: n(c?.returned_late),
        overdueNow: n(c?.overdue_now),
        mostBorrowed: titles.map((t) => ({ titleId: t.title_id, title: t.title, author: t.author, loans: n(t.loans) })),
        byClass: classes.map((k) => ({
          classId: k.class_id,
          className: k.class_name,
          loans: n(k.loans),
          borrowers: n(k.borrowers),
        })),
        fines: {
          chargedPaise: n(c?.charged),
          settledPaise: n(c?.settled),
          waivedPaise: n(c?.waived),
          owedPaise: n(c?.owed),
        },
      };
    });
  }

  /**
   * Every loan out past its due day, as a spreadsheet: the worst first. The
   * download is audited, because it carries pupils' names out of the system.
   */
  async overdueCsv(tenantId: string, userId: string, query: LibraryCampusQuery): Promise<string> {
    const reach = await this.reachOf(tenantId, userId);
    const today = this.today();
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        accession_no: string;
        title: string;
        borrower: string;
        kind: string;
        label: string | null;
        campus: string;
        issued_on: string;
        due_on: string;
        days: number;
        fine: number;
      }>(
        `SELECT c.accession_no, t.title,
                coalesce(st.full_name, sf.full_name) AS borrower,
                CASE WHEN l.student_id IS NOT NULL THEN 'Pupil' ELSE 'Staff' END AS kind,
                CASE WHEN l.student_id IS NOT NULL THEN nullif(concat_ws(' ', k.name, sec.name), '')
                     ELSE sf.employee_no END AS label,
                b.name AS campus,
                to_char(l.issued_on, 'YYYY-MM-DD') AS issued_on,
                to_char(l.due_on, 'YYYY-MM-DD') AS due_on,
                ($4::date - l.due_on)::int AS days,
                (($4::date - l.due_on) * l.fine_per_day_paise)::int AS fine
           FROM library_loan l
           JOIN library_copy c ON c.tenant_id = l.tenant_id AND c.id = l.copy_id
           JOIN library_title t ON t.tenant_id = c.tenant_id AND t.id = c.title_id
           JOIN branch b ON b.tenant_id = l.tenant_id AND b.id = l.branch_id
           LEFT JOIN student st ON st.tenant_id = l.tenant_id AND st.id = l.student_id
           LEFT JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
           LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
           LEFT JOIN staff sf ON sf.tenant_id = l.tenant_id AND sf.id = l.staff_id
          WHERE ${CAMPUS('l')} AND l.returned_on IS NULL AND l.due_on < $4::date
          ORDER BY l.due_on, c.accession_no`,
        [reach.everyone, reach.branchIds, query.branchId ?? null, today],
      );
      audit({
        action: 'library.overdue_exported',
        entityType: 'library_loan',
        ...(query.branchId ? { branchId: query.branchId } : {}),
        summary: `The overdue list was downloaded: ${rows.length} loan${rows.length === 1 ? '' : 's'}`,
        after: { rows: rows.length, asOf: today },
      });
      return csvOf(
        ['Accession no', 'Title', 'Borrower', 'Pupil or staff', 'Class or employee no', 'Campus', 'Issued', 'Due', 'Days overdue', 'Fine so far (₹)'],
        rows.map((r) => [
          r.accession_no,
          r.title,
          r.borrower,
          r.kind,
          r.label,
          r.campus,
          r.issued_on,
          r.due_on,
          r.days,
          (r.fine / 100).toFixed(2),
        ]),
      );
    });
  }

  // ------------------------------------------------------- stock check

  async listChecks(tenantId: string, userId: string, query: LibraryCampusQuery): Promise<StockCheckList> {
    const reach = await this.reachOf(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<CheckRow>(
        `${CHECK_SELECT} WHERE ${CAMPUS('k')} ORDER BY k.started_at DESC, k.id DESC LIMIT 20`,
        [reach.everyone, reach.branchIds, query.branchId ?? null],
      );
      const items: StockCheckView[] = [];
      for (const row of rows) items.push(await this.viewOf(client, row, false));
      return { items };
    });
  }

  async getCheck(tenantId: string, userId: string, checkId: string): Promise<StockCheckView> {
    const reach = await this.reachOf(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const row = await checkById(client, checkId);
      if (!row) throw new NotFoundException('No such stock check at this school.');
      if (!this.reaches(reach, row.branch_id)) throw new ForbiddenException(NOT_AT_CAMPUS);
      return this.viewOf(client, row, true);
    });
  }

  async startCheck(tenantId: string, userId: string, branchId: string): Promise<StockCheckView> {
    const reach = await this.reachOf(tenantId, userId);
    const label = actorLabel();
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rowCount } = await client.query('SELECT 1 FROM branch WHERE id = $1', [branchId]);
        if (!rowCount || !this.reaches(reach, branchId)) throw new ForbiddenException(NOT_AT_CAMPUS);
        const { rows } = await client.query<CheckRow>(
          `INSERT INTO library_stock_check (tenant_id, branch_id, started_by_label)
           VALUES (app_current_tenant_id(), $1, $2)
           RETURNING id, branch_id, state, started_at, started_by_label, closed_at, closed_by_label, missing, marked_lost, note`,
          [branchId, label],
        );
        const row = rows[0] as CheckRow;
        const view = await this.viewOf(client, row, true);
        audit({
          action: 'library.stock_check_started',
          entityType: 'library_stock_check',
          entityId: row.id,
          branchId,
          summary: `A stock check began, with ${view.expected} cop${view.expected === 1 ? 'y' : 'ies'} on the shelf by the records`,
          after: { expected: view.expected, onLoan: view.onLoan },
        });
        return view;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'library_stock_check_one_open')) {
        throw new ConflictException('A stock check is already open at this campus. Close it before starting another.');
      }
      throw error;
    }
  }

  async scan(tenantId: string, userId: string, checkId: string, accessionNo: string): Promise<ScanOutcome> {
    const number = accessionNo.trim();
    if (!number) throw new BadRequestException('Scan or type an accession number.');
    const reach = await this.reachOf(tenantId, userId);
    const label = actorLabel();
    const found = await this.db.withTenant(tenantId, async (client) => {
      const check = await checkById(client, checkId);
      if (!check) throw new NotFoundException('No such stock check at this school.');
      if (!this.reaches(reach, check.branch_id)) throw new ForbiddenException(NOT_AT_CAMPUS);
      if (check.state !== 'open') throw new ConflictException('This stock check is closed.');
      const copy = await copyAt(client, check.branch_id, number);
      const { rowCount } = copy
        ? await client.query('SELECT 1 FROM library_stock_seen WHERE check_id = $1 AND copy_id = $2', [check.id, copy.copy_id])
        : { rowCount: 0 };
      return { check, copy, already: (rowCount ?? 0) > 0 };
    });
    // Already counted: a second scan is not a second sighting, and writes nothing.
    if (found.copy && found.already) {
      return { result: 'again', copy: copyOf(found.copy), check: await this.withViewOf(tenantId, found.check) };
    }
    // Not a copy of this campus: nothing to record, and nothing to audit.
    if (!found.copy) {
      return { result: 'unknown', copy: null, check: await this.withViewOf(tenantId, found.check) };
    }
    const copy = found.copy;
    return this.db.mutate(async (client, audit) => {
      const check = await checkById(client, checkId, true);
      if (!check || check.state !== 'open') throw new ConflictException('This stock check is closed.');
      const { rowCount } = await client.query(
        `INSERT INTO library_stock_seen (tenant_id, branch_id, check_id, copy_id, seen_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [check.branch_id, check.id, copy.copy_id, label],
      );
      const result: ScanResult = !rowCount
        ? 'again'
        : copy.status === 'on_loan' || copy.status === 'lost' || copy.status === 'withdrawn'
          ? copy.status
          : 'seen';
      if (rowCount) {
        audit({
          action: 'library.stock_copy_seen',
          entityType: 'library_copy',
          entityId: copy.copy_id,
          branchId: check.branch_id,
          summary:
            result === 'seen'
              ? `Copy ${copy.accession_no} was found on the shelf`
              : `Copy ${copy.accession_no} was found on the shelf, though the records say ${copy.status.replace('_', ' ')}`,
          after: { checkId: check.id, status: copy.status },
        });
      } else {
        // Two scans of one copy at the same moment: the other one counted it.
        // This transaction still writes its audit line, as every write does.
        audit({
          action: 'library.stock_copy_seen_again',
          entityType: 'library_copy',
          entityId: copy.copy_id,
          branchId: check.branch_id,
          summary: `Copy ${copy.accession_no} was scanned again`,
          after: { checkId: check.id },
        });
      }
      return { result, copy: copyOf(copy), check: await this.viewOf(client, check, false) };
    });
  }

  async closeCheck(tenantId: string, userId: string, checkId: string, body: CloseStockCheck): Promise<StockCheckView> {
    const reach = await this.reachOf(tenantId, userId);
    const label = actorLabel();
    const note = body.note?.trim() || null;
    const today = this.today();
    return this.db.mutate(async (client, audit) => {
      const check = await checkById(client, checkId, true);
      if (!check) throw new NotFoundException('No such stock check at this school.');
      if (!this.reaches(reach, check.branch_id)) throw new ForbiddenException(NOT_AT_CAMPUS);
      if (check.state !== 'open') throw new ConflictException('This stock check is already closed.');

      const missing = await missingCopies(client, check, null);
      // A copy set aside for a hold is waiting on someone: the desk lets the
      // hold go first. Only a copy that is simply on the shelf is written off.
      const writeOff = body.markMissingLost ? missing.filter((m) => m.status === 'available') : [];
      for (const copy of writeOff) {
        await client.query(
          `UPDATE library_copy SET status = 'lost', status_note = $2
            WHERE id = $1 AND status = 'available'`,
          [copy.copy_id, `Not found at the stock check of ${today}`],
        );
        audit({
          action: 'library.copy_lost_at_stock_check',
          entityType: 'library_copy',
          entityId: copy.copy_id,
          branchId: check.branch_id,
          summary: `Copy ${copy.accession_no} of “${copy.title}” was not found at the stock check, and is recorded lost`,
          before: { status: 'available' },
          after: { status: 'lost', checkId: check.id },
        });
      }
      const { rows } = await client.query<CheckRow>(
        `UPDATE library_stock_check
            SET state = 'closed', closed_at = now(), closed_by_label = $2, missing = $3, marked_lost = $4, note = $5
          WHERE id = $1
          RETURNING id, branch_id, state, started_at, started_by_label, closed_at, closed_by_label, missing, marked_lost, note`,
        [check.id, label, missing.length, writeOff.length, note],
      );
      const closed = rows[0] as CheckRow;
      const view = await this.viewOf(client, closed, false);
      audit({
        action: 'library.stock_check_closed',
        entityType: 'library_stock_check',
        entityId: check.id,
        branchId: check.branch_id,
        summary:
          `A stock check closed: ${view.seen} seen, ${missing.length} missing` +
          (writeOff.length ? `, ${writeOff.length} recorded lost` : ''),
        ...(note ? { reason: note } : {}),
        before: { state: 'open' },
        after: { state: 'closed', seen: view.seen, missing: missing.length, markedLost: writeOff.length },
      });
      return view;
    });
  }

  // ----------------------------------------------------------- helpers

  private withViewOf(tenantId: string, check: CheckRow): Promise<StockCheckView> {
    return this.db.withTenant(tenantId, (client) => this.viewOf(client, check, false));
  }

  /**
   * A check's counts. Missing is counted now while the check is open, and is
   * what the close recorded once it is closed: the copies it wrote off are
   * lost now, so counting them again would find none of them missing.
   */
  private async viewOf(client: PoolClient, check: CheckRow, withList: boolean): Promise<StockCheckView> {
    const { rows } = await client.query<{ seen: string; expected: string; on_loan: string }>(
      `SELECT (SELECT count(*) FROM library_stock_seen s WHERE s.check_id = $1) AS seen,
              (SELECT count(*) FROM library_copy c WHERE c.branch_id = $2 AND c.status IN ('available', 'on_hold')) AS expected,
              (SELECT count(*) FROM library_copy c WHERE c.branch_id = $2 AND c.status = 'on_loan') AS on_loan`,
      [check.id, check.branch_id],
    );
    const open = check.state === 'open';
    const missing = open ? await missingCopies(client, check, withList ? MISSING_SHOWN : 0) : [];
    const missingCount = open ? await countMissing(client, check) : (check.missing ?? 0);
    return {
      id: check.id,
      branchId: check.branch_id,
      state: check.state,
      startedAt: check.started_at.toISOString(),
      startedBy: check.started_by_label,
      closedAt: check.closed_at?.toISOString() ?? null,
      closedBy: check.closed_by_label,
      markedLost: check.marked_lost,
      note: check.note,
      seen: Number(rows[0]?.seen ?? 0),
      expected: Number(rows[0]?.expected ?? 0),
      onLoan: Number(rows[0]?.on_loan ?? 0),
      missing: missingCount,
      missingCopies: withList ? missing.map(copyOf) : [],
    };
  }
}

// ---------------------------------------------------------------- pure

/** The campus filter every read shares: $1 everyone, $2 campuses reached, $3 one campus asked for. */
const CAMPUS = (alias: string) =>
  `($1::boolean OR ${alias}.branch_id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR ${alias}.branch_id = $3::uuid)`;

const CHECK_SELECT = `SELECT k.id, k.branch_id, k.state, k.started_at, k.started_by_label, k.closed_at,
                             k.closed_by_label, k.missing, k.marked_lost, k.note
                        FROM library_stock_check k`;

async function checkById(client: PoolClient, checkId: string, lock = false): Promise<CheckRow | undefined> {
  const { rows } = await client.query<CheckRow>(`${CHECK_SELECT} WHERE k.id = $1${lock ? ' FOR UPDATE' : ''}`, [checkId]);
  return rows[0];
}

async function copyAt(client: PoolClient, branchId: string, accessionNo: string): Promise<CopyRow | undefined> {
  const { rows } = await client.query<CopyRow>(
    `SELECT c.id AS copy_id, c.accession_no, t.id AS title_id, t.title, c.status, rk.code AS rack_code, c.shelf
       FROM library_copy c
       JOIN library_title t ON t.tenant_id = c.tenant_id AND t.id = c.title_id
       LEFT JOIN library_rack rk ON rk.tenant_id = c.tenant_id AND rk.id = c.rack_id
      WHERE c.branch_id = $1 AND lower(c.accession_no) = lower($2)
      LIMIT 1`,
    [branchId, accessionNo],
  );
  return rows[0];
}

const MISSING_WHERE = `c.branch_id = $1 AND c.status IN ('available', 'on_hold')
   AND NOT EXISTS (SELECT 1 FROM library_stock_seen s WHERE s.check_id = $2 AND s.copy_id = c.id)`;

/** On the shelf by the records, and not seen. `limit` null for all of them. */
async function missingCopies(client: PoolClient, check: CheckRow, limit: number | null): Promise<CopyRow[]> {
  if (limit === 0) return [];
  const { rows } = await client.query<CopyRow>(
    `SELECT c.id AS copy_id, c.accession_no, t.id AS title_id, t.title, c.status, rk.code AS rack_code, c.shelf
       FROM library_copy c
       JOIN library_title t ON t.tenant_id = c.tenant_id AND t.id = c.title_id
       LEFT JOIN library_rack rk ON rk.tenant_id = c.tenant_id AND rk.id = c.rack_id
      WHERE ${MISSING_WHERE}
      -- Rack by rack and shelf by shelf, so the list is walked in one pass round the room.
      ORDER BY rk.code NULLS LAST, c.shelf NULLS LAST, c.accession_no
      ${limit === null ? '' : `LIMIT ${Number(limit)}`}`,
    [check.branch_id, check.id],
  );
  return rows;
}

async function countMissing(client: PoolClient, check: CheckRow): Promise<number> {
  const { rows } = await client.query<{ n: string }>(
    `SELECT count(*) AS n FROM library_copy c WHERE ${MISSING_WHERE}`,
    [check.branch_id, check.id],
  );
  return Number(rows[0]?.n ?? 0);
}

function copyOf(row: CopyRow): StockCopy {
  return {
    copyId: row.copy_id,
    accessionNo: row.accession_no,
    titleId: row.title_id,
    title: row.title,
    status: row.status,
    rackCode: row.rack_code ?? null,
    shelf: row.shelf ?? null,
  };
}

/** A range of days, from before to, at most a year. */
function range(from: string, to: string): { from: string; to: string } {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) throw new BadRequestException('from and to must be real days.');
  if (b < a) throw new BadRequestException('to is before from.');
  if (b - a > 366 * 86_400_000) throw new BadRequestException('A report covers a year at most.');
  return { from, to };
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
