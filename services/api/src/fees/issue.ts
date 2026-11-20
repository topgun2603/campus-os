import {
  Body,
  ConflictException,
  Controller,
  HttpCode,
  Injectable,
  NotFoundException,
  Post,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { IsBoolean, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, Min } from 'class-validator';
import type { PoolClient } from 'pg';
import { RequirePermission } from '../authz/permission.decorator';
import { schoolDay } from '../dash/dash.service';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { rupees } from '../finance/finance.service';
import { exemptSeries } from '../inventory/kit-charges';
import { fareFor } from '../transport/fares';
import { structuresFor } from './fees.service';

/**
 * Issuing fee invoices for an instalment (S3-API-59, re-scoped by META-120).
 *
 * One invoice per pupil per instalment - invoice_one_per_instalment allows no
 * other - composed of three things: the structure in force that covers them
 * (their stream's, else their class's, else the campus default), the
 * new-admissions structure if they were admitted that year, and their bus
 * fare if they hold a seat on that instalment's due date. A family gets one
 * bill for the term, not three.
 *
 * The rules for which structure and which fare are structuresFor() and
 * fareFor(), the same statements the screens read, so what a pupil is shown
 * they will be billed is what they are billed.
 *
 * A dry run computes exactly what would be issued and writes nothing. Issuing
 * recomputes inside its own transaction, so the counts it reports are the
 * rows it wrote; the preview is the decision aid, never the source of truth.
 *
 * Idempotent: a pupil who already has a fees invoice for that year and
 * instalment is skipped and counted, so pressing it twice issues nothing the
 * second time. Nobody is billed zero. Concessions are not applied: no scheme
 * is attached to a pupil in the data, so they stay per invoice, as today.
 * GST: education fees are exempt; a run that would bill a head marked
 * taxable is refused, as kit charges are (ADR-0012).
 */

export class IssueInvoices {
  @ApiProperty({ format: 'uuid' }) @IsUUID() branchId!: string;
  @ApiProperty({ example: '2026-27' }) @IsString() @Matches(/^\d{4}-\d{2}$/) academicYear!: string;
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) @Max(12) instalmentNo!: number;
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this class; omitted means the whole campus.' })
  @IsOptional()
  @IsUUID()
  classId?: string;
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this section.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;
  @ApiPropertyOptional({ example: '2026-06-01', description: 'The issue date; today (IST) when omitted.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  issuedOn?: string;
  @ApiPropertyOptional({ default: false, description: 'Compute and write nothing.' })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class IssuePupil {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() admissionNo!: string;
  @ApiProperty() fullName!: string;
}

export class IssueClassTotal {
  @ApiPropertyOptional({ nullable: true, type: String }) className!: string | null;
  @ApiProperty() invoices!: number;
  @ApiProperty() totalPaise!: number;
  @ApiProperty({ example: '₹12,34,000' }) total!: string;
}

export class IssueResult {
  @ApiProperty() dryRun!: boolean;
  @ApiProperty() instalmentNo!: number;
  @ApiProperty({ description: 'Enrolled pupils in scope.' }) pupils!: number;
  @ApiProperty({ description: 'Invoices issued, or that would be.' }) invoices!: number;
  @ApiProperty() totalPaise!: number;
  @ApiProperty() total!: string;
  @ApiProperty({ description: 'Already had a fees invoice for this instalment; left alone.' }) alreadyBilled!: number;
  @ApiProperty({ description: 'Pupils with nothing to bill this instalment: no structure covers them, or it charges nothing in it.' })
  nothingToBill!: number;
  @ApiProperty({ type: [IssuePupil], description: 'Up to 50 pupils no structure in force covers, to fix before issuing.' })
  uncovered!: IssuePupil[];
  @ApiProperty({ description: 'How many pupils no structure covers, in all.' }) uncoveredCount!: number;
  @ApiProperty({ description: 'Of the invoices, how many carry an admission fee.' }) withAdmission!: number;
  @ApiProperty({ description: 'Of the invoices, how many carry a bus fare.' }) withTransport!: number;
  @ApiProperty({ type: [IssueClassTotal] }) byClass!: IssueClassTotal[];
}

interface Line {
  feeHeadId: string;
  head: string;
  description: string;
  amountPaise: number;
  dueOn: string | null;
  taxable: boolean;
}

interface Planned {
  studentId: string;
  className: string | null;
  structureId: string | null;
  lines: Line[];
  dueOn: string | null;
  admission: boolean;
  transport: boolean;
}

interface Plan {
  pupils: number;
  alreadyBilled: number;
  nothingToBill: number;
  uncovered: IssuePupil[];
  uncoveredCount: number;
  invoices: Planned[];
}

/** What issuing would write, computed inside whatever transaction the caller holds. */
async function plan(client: PoolClient, body: IssueInvoices): Promise<Plan> {
  const { rows: pupils } = await client.query<{
    id: string;
    admission_no: string;
    full_name: string;
    class_name: string | null;
    billed: boolean;
  }>(
    `SELECT st.id, st.admission_no, st.full_name, c.name AS class_name,
            EXISTS (SELECT 1 FROM invoice i
                     WHERE i.student_id = st.id AND i.purpose = 'fees'
                       AND i.academic_year = $2 AND i.instalment_no = $3) AS billed
       FROM student st
       LEFT JOIN section sec ON sec.id = st.section_id
       LEFT JOIN class c ON c.id = sec.class_id
      WHERE st.branch_id = $1 AND st.status = 'enrolled'
        AND ($4::uuid IS NULL OR sec.class_id = $4::uuid)
        AND ($5::uuid IS NULL OR st.section_id = $5::uuid)
      ORDER BY c.ordinal NULLS LAST, sec.name NULLS LAST, st.full_name, st.id`,
    [body.branchId, body.academicYear, body.instalmentNo, body.classId ?? null, body.sectionId ?? null],
  );
  const ids = pupils.map((p) => p.id);
  const structures = await structuresFor(client, ids, body.academicYear);
  const fares = await fareFor(client, ids, body.academicYear, body.instalmentNo);

  // Every structure line for this instalment, by structure, read once.
  const structureIds = [
    ...new Set([...structures.values()].flatMap((s) => [s.standard, s.admission]).filter((x): x is string => !!x)),
  ];
  const { rows: lines } = await client.query<{
    structure_id: string;
    fee_head_id: string;
    head: string;
    taxable: boolean;
    amount_paise: string;
    due_on: string | null;
  }>(
    `SELECT l.structure_id, l.fee_head_id, h.name AS head, h.taxable, l.amount_paise::text, l.due_on::text
       FROM fee_structure_line l JOIN fee_head h ON h.id = l.fee_head_id
      WHERE l.structure_id = ANY($1::uuid[]) AND l.instalment_no = $2 AND l.amount_paise > 0
      ORDER BY h.ordinal, h.name`,
    [structureIds, body.instalmentNo],
  );
  const { rows: transportHeads } = await client.query<{ id: string; name: string; taxable: boolean }>(
    'SELECT id, name, taxable FROM fee_head WHERE id = ANY($1::uuid[])',
    [[...new Set([...fares.values()].map((f) => f.feeHeadId))]],
  );
  const headOf = new Map(transportHeads.map((h) => [h.id, h]));
  const linesOf = (sid: string | null) => (sid ? lines.filter((l) => l.structure_id === sid) : []);

  const result: Plan = { pupils: pupils.length, alreadyBilled: 0, nothingToBill: 0, uncovered: [], uncoveredCount: 0, invoices: [] };
  for (const p of pupils) {
    if (p.billed) {
      result.alreadyBilled += 1;
      continue;
    }
    const s = structures.get(p.id);
    if (!s?.standard && !s?.admission) {
      result.uncoveredCount += 1;
      if (result.uncovered.length < 50) result.uncovered.push({ studentId: p.id, admissionNo: p.admission_no, fullName: p.full_name });
    }
    // One line per fee head: invoice_line_one_per_head. Two sources on one
    // head (an admission fee typed onto Tuition) are added together.
    const byHead = new Map<string, Line>();
    const add = (line: Line) => {
      const had = byHead.get(line.feeHeadId);
      if (had) {
        had.amountPaise += line.amountPaise;
        had.dueOn = [had.dueOn, line.dueOn].filter((d): d is string => !!d).sort()[0] ?? null;
      } else byHead.set(line.feeHeadId, { ...line });
    };
    for (const l of [...linesOf(s?.standard ?? null), ...linesOf(s?.admission ?? null)]) {
      add({ feeHeadId: l.fee_head_id, head: l.head, description: l.head, amountPaise: Number(l.amount_paise), dueOn: l.due_on, taxable: l.taxable });
    }
    const fare = fares.get(p.id);
    if (fare) {
      const head = headOf.get(fare.feeHeadId);
      add({
        feeHeadId: fare.feeHeadId,
        head: head?.name ?? 'Transport',
        description: `${head?.name ?? 'Transport'} - ${fare.routeName}, ${fare.stopName}`,
        amountPaise: fare.amountPaise,
        dueOn: fare.dueOn,
        taxable: head?.taxable ?? false,
      });
    }
    const billed = [...byHead.values()];
    if (billed.reduce((sum, l) => sum + l.amountPaise, 0) === 0) {
      result.nothingToBill += 1;
      continue;
    }
    result.invoices.push({
      studentId: p.id,
      className: p.class_name,
      structureId: s?.standard ?? s?.admission ?? null,
      lines: billed,
      dueOn: billed.map((l) => l.dueOn).filter((d): d is string => !!d).sort()[0] ?? null,
      admission: linesOf(s?.admission ?? null).length > 0,
      transport: !!fare,
    });
  }
  return result;
}

/** Days to pay when no line says when it is due, counted from the issue date. */
const FALLBACK_DUE_DAYS = 15;

function summarise(p: Plan, body: IssueInvoices, dryRun: boolean): IssueResult {
  const totalOf = (inv: Planned) => inv.lines.reduce((sum, l) => sum + l.amountPaise, 0);
  const total = p.invoices.reduce((sum, inv) => sum + totalOf(inv), 0);
  const classes = new Map<string | null, { invoices: number; totalPaise: number }>();
  for (const inv of p.invoices) {
    const c = classes.get(inv.className) ?? { invoices: 0, totalPaise: 0 };
    c.invoices += 1;
    c.totalPaise += totalOf(inv);
    classes.set(inv.className, c);
  }
  return {
    dryRun,
    instalmentNo: body.instalmentNo,
    pupils: p.pupils,
    invoices: p.invoices.length,
    totalPaise: total,
    total: rupees(total),
    alreadyBilled: p.alreadyBilled,
    nothingToBill: p.nothingToBill,
    uncovered: p.uncovered,
    uncoveredCount: p.uncoveredCount,
    withAdmission: p.invoices.filter((i) => i.admission).length,
    withTransport: p.invoices.filter((i) => i.transport).length,
    byClass: [...classes].map(([className, c]) => ({ className, invoices: c.invoices, totalPaise: c.totalPaise, total: rupees(c.totalPaise) })),
  };
}

@Injectable()
export class IssueService {
  constructor(private readonly db: DatabaseService) {}

  async issue(body: IssueInvoices): Promise<IssueResult> {
    // The campus must be this school's. Row level security would show another
    // school's campus as empty, but "nobody to bill" is the wrong answer to a
    // campus that is not yours: it is not found.
    const campus = await this.db.withCurrentTenant(async (client) =>
      (await client.query('SELECT 1 FROM branch WHERE id = $1', [body.branchId])).rowCount,
    );
    if (!campus) throw new NotFoundException('No such campus at this school.');
    if (body.dryRun) {
      const preview = await this.db.withCurrentTenant((client) => plan(client, body));
      return summarise(preview, body, true);
    }
    const issuedOn = body.issuedOn ?? schoolDay(new Date());
    return this.db.mutate(async (client, audit) => {
      // One run at a time per campus and instalment: a second press waits for
      // the first and then finds everyone already billed.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `fee-issue:${body.branchId}:${body.academicYear}:${body.instalmentNo}`,
      ]);
      const p = await plan(client, body);
      const taxable = p.invoices.flatMap((i) => i.lines).find((l) => l.taxable);
      if (taxable) {
        throw new ConflictException(
          `The "${taxable.head}" fee head is marked taxable, and fee invoices do not work out GST, so nothing was issued. ` +
            'Mark it exempt if the school does not charge GST on it.',
        );
      }
      if (p.invoices.length === 0) {
        throw new UnprocessableEntityException(
          `Nobody to bill for instalment ${body.instalmentNo}: ${p.alreadyBilled} already billed, ${p.nothingToBill} with nothing to bill` +
            (p.uncoveredCount ? `, ${p.uncoveredCount} covered by no structure in force` : '') +
            '.',
        );
      }
      const series = await exemptSeries(client, body.branchId, issuedOn);
      for (const inv of p.invoices) {
        await this.write(client, audit, body, issuedOn, series, inv);
      }
      audit({
        action: 'fee.instalment_issued',
        entityType: 'branch',
        entityId: body.branchId,
        branchId: body.branchId,
        summary: `${body.academicYear} instalment ${body.instalmentNo}: ${p.invoices.length} invoices`,
        after: summarise(p, body, false),
      });
      return summarise(p, body, false);
    });
  }

  private async write(client: PoolClient, audit: AuditRecorder, body: IssueInvoices, issuedOn: string, series: string, inv: Planned) {
    const { rows: numbered } = await client.query<{ serial: number; number: string }>(
      'SELECT serial, number FROM invoice_next_number($1)',
      [series],
    );
    const next = numbered[0];
    if (!next) throw new Error(`Invoice series ${series} returned no number`);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO invoice
         (tenant_id, branch_id, student_id, number, structure_id, academic_year, instalment_no,
          issued_on, due_on, status, series_id, serial, purpose)
       VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7::date,
               greatest(coalesce($8::date, $7::date + $9::int), $7::date), 'issued', $10, $11, 'fees')
       RETURNING id`,
      [body.branchId, inv.studentId, next.number, inv.structureId, body.academicYear, body.instalmentNo,
        issuedOn, inv.dueOn, FALLBACK_DUE_DAYS, series, next.serial],
    );
    const invoiceId = rows[0]!.id;
    for (const l of inv.lines) {
      await client.query(
        `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4)`,
        [invoiceId, l.feeHeadId, l.description, l.amountPaise],
      );
    }
    const total = inv.lines.reduce((sum, l) => sum + l.amountPaise, 0);
    audit({
      action: 'invoice.issued',
      entityType: 'invoice',
      entityId: invoiceId,
      branchId: body.branchId,
      summary: `${next.number}: ${rupees(total)}, ${body.academicYear} instalment ${body.instalmentNo}`,
      after: { studentId: inv.studentId, number: next.number, totalPaise: total, lines: inv.lines.length, admission: inv.admission, transport: inv.transport },
    });
  }
}

@ApiTags('fees')
@Controller({ path: 'fees', version: '1' })
export class IssueController {
  constructor(private readonly issuing: IssueService) {}

  @Post('invoices/issue')
  @HttpCode(200)
  @RequirePermission({ module: 'invoicing_payments', level: 'A', branchFrom: 'body', branchKey: 'branchId' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'issueFeeInvoices',
    summary: 'Bill an instalment: one invoice per pupil, from their fees, admission fee and bus fare',
    description:
      'For every enrolled pupil on the campus (or one class or section): the structure in force that ' +
      'covers them, the new-admissions structure if they were admitted that year, and their bus fare if ' +
      'they hold a seat on the due date, on one invoice. dryRun computes the same and writes nothing. ' +
      'Pupils already billed for the instalment are left alone, so issuing twice issues nothing more. ' +
      'Admin on invoicing and payments: this sends money demands to families.',
  })
  @ApiOkResponse({ type: IssueResult })
  @ApiConflictResponse({ description: 'A fee head on the run is taxable, or the campus has no fees invoice series.' })
  @ApiUnprocessableEntityResponse({ description: 'Nobody to bill: all billed, nothing priced, or no structure in force.' })
  @ApiForbiddenResponse({ description: 'Not Admin on invoicing and payments, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such campus at this school.' })
  issue(@Body() body: IssueInvoices): Promise<IssueResult> {
    return this.issuing.issue(body);
  }
}
