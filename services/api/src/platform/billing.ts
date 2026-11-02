import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsISO8601, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { PlansService, TENANTS_MODULE } from './plans.service';

/**
 * The platform bills its schools (owner, 2026-11-01, S4-PLT-21).
 *
 * Invoices are made for a month, one per school on a plan, at the plan's
 * price - per student per year (enrolled students x the price / 12) or one
 * price a month - plus GST at 18%: CGST and SGST when the school is in the
 * platform's state, IGST when it is not. A school still inside its trial for
 * the whole month is not billed. Paid by hand with a reference until Razorpay
 * is connected (S4-PAY-05); a wrong invoice is voided with a reason, never
 * deleted. Everything is audited in the platform's trail.
 */
export const GST_BP = 1800;
const DUE_DAYS = 15;
const PLATFORM_STATE = (): string => process.env['PLATFORM_STATE_CODE']?.trim() || '33';

export class Invoice {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'CO-2026-11-0001' }) number!: string;
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ nullable: true, type: String }) schoolState!: string | null;
  @ApiProperty({ format: 'date', example: '2026-11-01' }) month!: string;
  @ApiProperty() planName!: string;
  @ApiProperty({ enum: ['per_school_month', 'per_student_year'] }) priceBasis!: 'per_school_month' | 'per_student_year';
  @ApiProperty() students!: number;
  @ApiProperty({ description: 'Per student per year, or per month, in paise.' }) unitPaise!: number;
  @ApiProperty() taxablePaise!: number;
  @ApiProperty() cgstPaise!: number;
  @ApiProperty() sgstPaise!: number;
  @ApiProperty() igstPaise!: number;
  @ApiProperty() totalPaise!: number;
  @ApiProperty({ enum: ['issued', 'paid', 'void'] }) status!: 'issued' | 'paid' | 'void';
  @ApiProperty({ description: 'Issued, past its due date and unpaid.' }) overdue!: boolean;
  @ApiProperty({ format: 'date-time' }) issuedAt!: string;
  @ApiProperty({ format: 'date-time' }) dueAt!: string;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) paidAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) paidReference!: string | null;
  @ApiProperty({ nullable: true, type: String }) voidReason!: string | null;
}

export class BillingTotals {
  @ApiProperty() billedPaise!: number;
  @ApiProperty() collectedPaise!: number;
  @ApiProperty() outstandingPaise!: number;
  @ApiProperty() overduePaise!: number;
  @ApiProperty() overdueSchools!: number;
  @ApiProperty() gstPaise!: number;
  @ApiProperty() invoices!: number;
}

export class Billing {
  @ApiProperty({ format: 'date' }) from!: string;
  @ApiProperty({ format: 'date' }) to!: string;
  @ApiProperty({ type: BillingTotals }) totals!: BillingTotals;
  @ApiProperty({ type: [Invoice] }) invoices!: Invoice[];
}

export class RunBilling {
  @ApiProperty({ example: '2026-11' }) @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month!: string;
}

export class BillingRun {
  @ApiProperty() made!: number;
  @ApiProperty({ description: 'Already invoiced for that month.' }) alreadyBilled!: number;
  @ApiProperty({ description: 'On a trial that covers the whole month.' }) inTrial!: number;
  @ApiProperty({ description: 'On no plan: nothing to bill.' }) noPlan!: number;
  @ApiProperty({ description: 'On a plan but owing nothing: no enrolled students on a per-student plan.' }) nothingDue!: number;
}

export class MarkPaid {
  @ApiProperty({ description: 'The bank, UPI or cheque reference.' }) @IsString() @MinLength(3) @MaxLength(120) reference!: string;
  @ApiPropertyOptional({ format: 'date-time', description: 'When it was paid; now when left out.' }) @IsOptional() @IsISO8601() paidAt?: string;
}

export class VoidInvoice {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

interface Row {
  id: string;
  number: string;
  school_id: string;
  school_name: string;
  school_state: string | null;
  period_month: string;
  plan_name: string;
  price_basis: Invoice['priceBasis'];
  students: number;
  unit_paise: string;
  taxable_paise: string;
  cgst_paise: string;
  sgst_paise: string;
  igst_paise: string;
  total_paise: string;
  status: Invoice['status'];
  issued_at: Date;
  due_at: Date;
  paid_at: Date | null;
  paid_reference: string | null;
  void_reason: string | null;
}

/** The tax on an amount: split in-state, whole out of state; rounded so the parts add up. */
export function gst(taxable: number, schoolState: string | null, platformState: string): { cgst: number; sgst: number; igst: number } {
  const tax = Math.round((taxable * GST_BP) / 10_000);
  if (schoolState && schoolState === platformState) {
    const cgst = Math.floor(tax / 2);
    return { cgst, sgst: tax - cgst, igst: 0 };
  }
  return { cgst: 0, sgst: 0, igst: tax };
}

/** What a school owes for a month before tax. */
export function monthlyCharge(plan: { priceBasis: string; perStudentYearPaise: number; monthlyPaise: number }, students: number): number {
  return plan.priceBasis === 'per_student_year' ? Math.round((students * plan.perStudentYearPaise) / 12) : plan.monthlyPaise;
}

const toInvoice = (r: Row, now = Date.now()): Invoice => ({
  id: r.id,
  number: r.number,
  schoolId: r.school_id,
  schoolName: r.school_name,
  schoolState: r.school_state,
  month: r.period_month,
  planName: r.plan_name,
  priceBasis: r.price_basis,
  students: r.students,
  unitPaise: Number(r.unit_paise),
  taxablePaise: Number(r.taxable_paise),
  cgstPaise: Number(r.cgst_paise),
  sgstPaise: Number(r.sgst_paise),
  igstPaise: Number(r.igst_paise),
  totalPaise: Number(r.total_paise),
  status: r.status,
  overdue: r.status === 'issued' && r.due_at.getTime() < now,
  issuedAt: r.issued_at.toISOString(),
  dueAt: r.due_at.toISOString(),
  paidAt: r.paid_at?.toISOString() ?? null,
  paidReference: r.paid_reference,
  voidReason: r.void_reason,
});

const COLUMNS = `id, number, school_id, school_name, school_state, period_month::text AS period_month, plan_name, price_basis,
  students, unit_paise, taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise, status, issued_at, due_at,
  paid_at, paid_reference, void_reason`;

@Injectable()
export class BillingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly plans: PlansService,
  ) {}

  async list(from: string, to: string): Promise<Billing> {
    const invoices = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT ${COLUMNS} FROM platform_invoice
          WHERE period_month BETWEEN date_trunc('month', $1::date)::date AND $2::date
          ORDER BY period_month DESC, number DESC`,
        [from, to],
      );
      return rows.map((r) => toInvoice(r));
    });
    const live = invoices.filter((i) => i.status !== 'void');
    const overdue = live.filter((i) => i.overdue);
    return {
      from,
      to,
      invoices,
      totals: {
        invoices: live.length,
        billedPaise: sum(live.map((i) => i.totalPaise)),
        collectedPaise: sum(live.filter((i) => i.status === 'paid').map((i) => i.totalPaise)),
        outstandingPaise: sum(live.filter((i) => i.status === 'issued').map((i) => i.totalPaise)),
        overduePaise: sum(overdue.map((i) => i.totalPaise)),
        overdueSchools: new Set(overdue.map((i) => i.schoolId)).size,
        gstPaise: sum(live.map((i) => i.cgstPaise + i.sgstPaise + i.igstPaise)),
      },
    };
  }

  /** Invoices every school on a plan for a month it has not been invoiced for. */
  async run(month: string): Promise<BillingRun> {
    const label = caller();
    const first = `${month}-01`;
    const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1));
    const [overview, list] = await Promise.all([this.plans.overview(), this.plans.listPlans()]);
    const planById = new Map(list.items.map((p) => [p.id, p]));
    const result: BillingRun = { made: 0, alreadyBilled: 0, inTrial: 0, noPlan: 0, nothingDue: 0 };

    await this.db.mutate(async (client, audit) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`platform_billing:${month}`]);
      const { rows: states } = await client.query<{ id: string; trial_ends_at: Date | null; status: string }>(
        'SELECT id, trial_ends_at, status FROM app_platform_school_states()',
      );
      const stateOf = new Map(states.map((s) => [s.id, s]));
      const { rows: counts } = await client.query<{ id: string; students: string }>('SELECT * FROM app_platform_school_students()');
      const students = new Map(counts.map((c) => [c.id, Number(c.students)]));
      const { rows: states2 } = await client.query<{ id: string; state_code: string | null }>(
        'SELECT id, state_code FROM app_platform_school_state_codes()',
      );
      const stateCode = new Map(states2.map((s) => [s.id, s.state_code]));
      const { rows: billed } = await client.query<{ school_id: string }>(
        "SELECT school_id FROM platform_invoice WHERE period_month = $1::date AND status <> 'void'",
        [first],
      );
      const already = new Set(billed.map((b) => b.school_id));
      const { rows: seq } = await client.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM platform_invoice WHERE period_month = $1::date',
        [first],
      );
      let next = Number(seq[0]?.n ?? 0);
      const branch = (await client.query<{ id: string }>(
        'SELECT id FROM branch WHERE tenant_id = app_current_tenant_id() ORDER BY created_at, id LIMIT 1',
      )).rows[0]?.id;
      if (!branch) throw new ConflictException('The platform has no campus to file invoices under.');

      for (const school of overview.items) {
        const plan = school.plan ? planById.get(school.plan.id) : undefined;
        if (!plan) {
          result.noPlan += 1;
          continue;
        }
        if (already.has(school.id)) {
          result.alreadyBilled += 1;
          continue;
        }
        const trial = stateOf.get(school.id)?.trial_ends_at;
        if (trial && trial.getTime() >= monthEnd.getTime()) {
          result.inTrial += 1;
          continue;
        }
        const count = students.get(school.id) ?? 0;
        const taxable = monthlyCharge(plan, count);
        // A rupee-nothing invoice is noise a school would have to ask about.
        if (taxable === 0) {
          result.nothingDue += 1;
          continue;
        }
        const state = stateCode.get(school.id) ?? null;
        const tax = gst(taxable, state, PLATFORM_STATE());
        next += 1;
        const number = `CO-${month}-${String(next).padStart(4, '0')}`;
        await client.query(
          `INSERT INTO platform_invoice
             (tenant_id, branch_id, number, school_id, school_name, school_state, period_month, plan_id, plan_name, price_basis,
              students, unit_paise, taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise, due_at, created_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
                   now() + make_interval(days => $17), $18)`,
          [
            branch,
            number,
            school.id,
            school.name,
            state,
            first,
            plan.id,
            plan.name,
            plan.priceBasis,
            count,
            plan.priceBasis === 'per_student_year' ? plan.perStudentYearPaise : plan.monthlyPaise,
            taxable,
            tax.cgst,
            tax.sgst,
            tax.igst,
            taxable + tax.cgst + tax.sgst + tax.igst,
            DUE_DAYS,
            label,
          ],
        );
        result.made += 1;
      }
      audit({
        action: 'billing.run',
        entityType: 'platform_invoice',
        summary: `Invoiced ${result.made} ${result.made === 1 ? 'school' : 'schools'} for ${month}`,
        after: { month, ...result },
      });
    });
    return result;
  }

  async markPaid(id: string, body: MarkPaid): Promise<Invoice> {
    return this.change(id, async (client, before, audit) => {
      if (before.status !== 'issued') throw new ConflictException(`This invoice is ${before.status}.`);
      await client.query(
        "UPDATE platform_invoice SET status = 'paid', paid_at = coalesce($2::timestamptz, now()), paid_reference = $3 WHERE id = $1",
        [id, body.paidAt ?? null, body.reference.trim()],
      );
      audit({
        action: 'billing.paid',
        entityType: 'platform_invoice',
        entityId: id,
        summary: `Recorded payment for ${before.number}, ${before.school_name}`,
        reason: body.reference.trim(),
      });
    });
  }

  async void(id: string, body: VoidInvoice): Promise<Invoice> {
    return this.change(id, async (client, before, audit) => {
      if (before.status === 'void') throw new ConflictException('This invoice is already void.');
      await client.query("UPDATE platform_invoice SET status = 'void', void_reason = $2 WHERE id = $1", [id, body.reason.trim()]);
      audit({
        action: 'billing.voided',
        entityType: 'platform_invoice',
        entityId: id,
        summary: `Voided ${before.number}, ${before.school_name}`,
        reason: body.reason.trim(),
        before: { status: before.status },
        after: { status: 'void' },
      });
    });
  }

  /** The GST report for a span, as CSV a CA can open. */
  async gstCsv(from: string, to: string): Promise<string> {
    const { invoices } = await this.list(from, to);
    const rupees = (p: number) => (p / 100).toFixed(2);
    const header = ['Invoice', 'Month', 'School', 'State code', 'Plan', 'Students', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total', 'Status', 'Paid on', 'Reference'];
    const lines = invoices
      .filter((i) => i.status !== 'void')
      .map((i) =>
        [
          i.number,
          i.month.slice(0, 7),
          i.schoolName,
          i.schoolState ?? '',
          i.planName,
          String(i.students),
          rupees(i.taxablePaise),
          rupees(i.cgstPaise),
          rupees(i.sgstPaise),
          rupees(i.igstPaise),
          rupees(i.totalPaise),
          i.status,
          i.paidAt?.slice(0, 10) ?? '',
          i.paidReference ?? '',
        ]
          .map(csvCell)
          .join(','),
      );
    return [header.join(','), ...lines].join('\r\n') + '\r\n';
  }

  private async change(
    id: string,
    act: (client: PoolClient, before: Row, audit: Parameters<Parameters<DatabaseService['mutate']>[0]>[1]) => Promise<void>,
  ): Promise<Invoice> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<Row>(`SELECT ${COLUMNS} FROM platform_invoice WHERE id = $1 FOR UPDATE`, [id]);
      if (!rows[0]) throw new NotFoundException('No such invoice.');
      await act(client, rows[0], audit);
    });
    const { rows } = await this.db.withCurrentTenant((client) => client.query<Row>(`SELECT ${COLUMNS} FROM platform_invoice WHERE id = $1`, [id]));
    return toInvoice(rows[0]!);
  }
}

/** A spreadsheet cell: quoted when it must be, and never a formula. */
function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function caller(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.actorLabel ?? 'The platform';
}

function span(from?: string, to?: string): { from: string; to: string } {
  const shape = /^\d{4}-\d{2}-\d{2}$/;
  if (from === undefined && to === undefined) {
    const now = new Date();
    return { from: `${now.getUTCFullYear()}-01-01`, to: now.toISOString().slice(0, 10) };
  }
  if (!from || !to || !shape.test(from) || !shape.test(to)) throw new BadRequestException('from and to are both YYYY-MM-DD.');
  if (from > to) throw new BadRequestException('from is after to.');
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 1100) throw new BadRequestException('A span is at most three years.');
  return { from, to };
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/billing', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getBilling',
    summary: 'Invoices for the months between from and to, with billed, collected, outstanding, overdue and GST',
    description: 'from and to are YYYY-MM-DD, inclusive by month; this year so far when both are left out.',
  })
  @ApiOkResponse({ type: Billing })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  list(@Query('from') from?: string, @Query('to') to?: string): Promise<Billing> {
    const s = span(from, to);
    return this.billing.list(s.from, s.to);
  }

  @Get('gst.csv')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="campus-os-gst.csv"')
  @ApiProduces('text/csv')
  @ApiOperation({ operationId: 'getGstReport', summary: 'The GST report for a span: one line per invoice, CGST, SGST and IGST' })
  @ApiOkResponse({ description: 'CSV.' })
  gst(@Query('from') from?: string, @Query('to') to?: string): Promise<string> {
    const s = span(from, to);
    return this.billing.gstCsv(s.from, s.to);
  }

  @Post('run')
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'runBilling',
    summary: 'Invoice every school on a plan for a month: per student or per school, plus GST',
    description: 'A school already invoiced for that month, on no plan, or in a trial covering the month is skipped and counted.',
  })
  @ApiCreatedResponse({ type: BillingRun })
  run(@Body() body: RunBilling): Promise<BillingRun> {
    return this.billing.run(body.month);
  }

  @Post(':id/paid')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'markInvoicePaid', summary: 'Record a payment by hand, with its bank, UPI or cheque reference' })
  @ApiOkResponse({ type: Invoice })
  paid(@Param('id', ParseUUIDPipe) id: string, @Body() body: MarkPaid): Promise<Invoice> {
    return this.billing.markPaid(id, body);
  }

  @Post(':id/void')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'voidInvoice', summary: 'Void a wrong invoice, with a reason. It stays on record.' })
  @ApiOkResponse({ type: Invoice })
  void(@Param('id', ParseUUIDPipe) id: string, @Body() body: VoidInvoice): Promise<Invoice> {
    return this.billing.void(id, body);
  }
}
