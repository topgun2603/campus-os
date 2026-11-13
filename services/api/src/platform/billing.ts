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
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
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
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsISO8601, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { PoolClient } from 'pg';
import { registerJob, runJob } from '../common/job-runs';
import { DatabaseService } from '../database/database.service';
import { currentContext, runInTenantContext } from '../database/tenant-context';
import {
  type BillingProfileShape,
  CALENDAR_MONTHLY,
  type Covered,
  type Cycle,
  equalTerms,
  indiaToday,
  lastDay,
  MONTH_DAY,
  periodCharge,
  periodFor,
  previousMonth,
  termProblem,
  topUpFor,
} from './billing-periods';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { platformBranch, PlansService, readRoster, TENANTS_MODULE } from './plans.service';

/**
 * The platform bills its schools (owner, 2026-11-01, S4-PLT-21).
 *
 * A billing run for a month invoices each school on a plan, in advance, for
 * the period of its cycle that month opens - a year, a term or a month on the
 * school's own billing year (S4-PLT-69, billing-periods.ts) - at the plan's
 * price: enrolled students x the price per student per year x months / 12,
 * or the monthly price x months. Plus GST at 18%: CGST and SGST when the
 * school is in the platform's state, IGST when it is not. A school still
 * inside its trial for the whole month is not billed; a period already
 * billed is not billed again.
 *
 * Students added during a paid period are billed by a monthly top-up
 * (S4-PLT-70): when a month's highest enrolled count goes above what the
 * period is paid for, the added students for the months left in it. Never a
 * refund or a credit. An hourly pass does both on its own; the manual run is
 * for catch-up, and says what it would do with dryRun. Paid by hand with a reference until Razorpay
 * is connected (S4-PAY-05); a wrong invoice is voided with a reason, never
 * deleted. Everything is audited in the platform's trail.
 */
export const GST_BP = 1800;
const DUE_DAYS = 15;
const AUTO_EVERY_MS = 3_600_000;
const AUTO_LABEL = 'Billing (automatic)';
const BILLING_LOCK = 'platform_billing';
const PLATFORM_STATE = (): string => process.env['PLATFORM_STATE_CODE']?.trim() || '33';

export class Invoice {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'CO-2026-11-0001' }) number!: string;
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ nullable: true, type: String }) schoolState!: string | null;
  @ApiProperty({ format: 'date', example: '2026-11-01', description: 'The month the invoice was made for.' }) month!: string;
  @ApiProperty({ enum: ['period', 'top_up'], description: 'A period billed in advance, or students added during one.' })
  kind!: 'period' | 'top_up';
  @ApiProperty({ format: 'date', example: '2026-06-01' }) periodStart!: string;
  @ApiProperty({ format: 'date', example: '2027-05-31', description: 'The last day covered.' }) periodEnd!: string;
  @ApiProperty({ description: 'Calendar months charged.' }) months!: number;
  @ApiProperty() planName!: string;
  @ApiProperty({ enum: ['per_school_month', 'per_student_year'] }) priceBasis!: 'per_school_month' | 'per_student_year';
  @ApiProperty({ description: 'Students charged on this invoice.' }) students!: number;
  @ApiProperty({ description: 'Students the period is paid for, this invoice included.' }) paidStudents!: number;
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
  @ApiPropertyOptional({ description: 'Say what the run would make, and make nothing.' }) @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class PlannedInvoice {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ enum: ['period', 'top_up'] }) kind!: 'period' | 'top_up';
  @ApiProperty({ format: 'date' }) periodStart!: string;
  @ApiProperty({ format: 'date' }) periodEnd!: string;
  @ApiProperty() months!: number;
  @ApiProperty({ description: 'Students charged: enrolled at the period start, or added for a top-up.' }) students!: number;
  @ApiProperty({ description: 'Students the period is paid for after this invoice.' }) paidStudents!: number;
  @ApiProperty() taxablePaise!: number;
  @ApiProperty() totalPaise!: number;
}

export class BillingRun {
  @ApiProperty() made!: number;
  @ApiProperty({ description: 'That month is already covered by a period invoiced before.' }) alreadyBilled!: number;
  @ApiProperty({ description: 'On a trial that covers the whole month.' }) inTrial!: number;
  @ApiProperty({ description: 'On no plan: nothing to bill.' }) noPlan!: number;
  @ApiProperty({ description: 'On a plan but owing nothing: no enrolled students on a per-student plan.' }) nothingDue!: number;
  @ApiProperty({ description: 'The period starts later this month; the scheduled pass bills it on the day.' }) notYet!: number;
  @ApiProperty({ description: 'Top-ups for students added during the month before.' }) topUps!: number;
  @ApiProperty({ type: [PlannedInvoice], description: 'Each invoice made - or, on a dry run, that would be.' }) invoices!: PlannedInvoice[];
}

interface Pass {
  month: string;
  /** The last day a period may start on to be billed; null bills the month's periods ahead. */
  upTo: string | null;
  /** The month whose top-ups to bill; null for none. */
  topUpMonth: string | null;
  label: string;
}

interface IssueRow {
  state: string | null;
  tax: { cgst: number; sgst: number; igst: number };
  planId: string | null;
  planName: string;
  priceBasis: string;
  unitPaise: number;
  periodInvoiceId: string | null;
}

interface TopUpRow {
  id: string;
  school_id: string;
  school_name: string;
  school_state: string | null;
  plan_id: string | null;
  plan_name: string;
  unit_paise: string;
  start: string;
  end: string;
  months: number;
  paid: number;
  done: boolean;
}

/** A scheduled pass that found nothing to do: rolled back, so it leaves no audit row behind. */
class NothingChanged extends Error {
  constructor(readonly result: BillingRun) {
    super('Nothing changed.');
  }
}

/** Today's enrolled count for every school, raised to the highest seen today. The number of schools counted or raised. */
async function countStudents(client: PoolClient, today: string): Promise<number> {
  const branch = await platformBranch(client);
  const { rowCount } = await client.query(
    `INSERT INTO platform_school_student_day (tenant_id, branch_id, school_id, day, students)
     SELECT app_current_tenant_id(), $1, s.id, $2::date, s.students::int FROM app_platform_school_students() s
     ON CONFLICT (tenant_id, school_id, day) DO UPDATE SET students = EXCLUDED.students, counted_at = now()
      WHERE platform_school_student_day.students < EXCLUDED.students`,
    [branch, today],
  );
  return rowCount ?? 0;
}

export class MarkPaid {
  @ApiProperty({ description: 'The bank, UPI or cheque reference.' }) @IsString() @MinLength(3) @MaxLength(120) reference!: string;
  @ApiPropertyOptional({ format: 'date-time', description: 'When it was paid; now when left out.' }) @IsOptional() @IsISO8601() paidAt?: string;
}

export class VoidInvoice {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

const CYCLES: Cycle[] = ['yearly', 'term', 'monthly'];

export class SetBillingProfile {
  @ApiProperty({ enum: CYCLES }) @IsIn(CYCLES) cycle!: Cycle;
  @ApiProperty({ example: '06-01', description: "The billing year's first day, MM-DD, a day from 01 to 28: the school's academic-year start." })
  @Matches(MONTH_DAY, { message: 'yearStart is MM-DD, a day from 01 to 28.' })
  yearStart!: string;
  @ApiPropertyOptional({
    type: [String],
    example: ['06-01', '10-01', '02-01'],
    description: "Each term's first day, MM-DD, the first being yearStart. Three equal terms when left out.",
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(6)
  @IsString({ each: true })
  termStarts?: string[];
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

export class BillingProfile {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty({ enum: CYCLES }) cycle!: Cycle;
  @ApiProperty({ example: '06-01' }) yearStart!: string;
  @ApiProperty({ type: [String], example: ['06-01', '10-01', '02-01'] }) termStarts!: string[];
  @ApiProperty() reason!: string;
  @ApiProperty({ format: 'date-time' }) setAt!: string;
  @ApiProperty() setBy!: string;
}

export class SchoolBillingProfile {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty({ type: BillingProfile, nullable: true, description: 'None: billed monthly, by calendar month.' })
  current!: BillingProfile | null;
  @ApiProperty({ type: [BillingProfile], description: 'Every profile the school has had, newest first.' })
  history!: BillingProfile[];
}

interface ProfileRow {
  id: string;
  school_id: string;
  cycle: Cycle;
  year_start: string;
  term_starts: string[];
  reason: string;
  set_at: Date;
  set_by_label: string;
}

const toProfile = (r: ProfileRow): BillingProfile => ({
  id: r.id,
  schoolId: r.school_id,
  cycle: r.cycle,
  yearStart: r.year_start,
  termStarts: r.term_starts,
  reason: r.reason,
  setAt: r.set_at.toISOString(),
  setBy: r.set_by_label,
});

const PROFILE_COLUMNS = 'id, school_id, cycle, year_start, term_starts, reason, set_at, set_by_label';

interface Row {
  id: string;
  number: string;
  school_id: string;
  school_name: string;
  school_state: string | null;
  period_month: string;
  kind: Invoice['kind'];
  period_start: string;
  period_end: string;
  months: number;
  paid_students: number;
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
  return periodCharge(plan, students, 1);
}

const toInvoice = (r: Row, now = Date.now()): Invoice => ({
  id: r.id,
  number: r.number,
  schoolId: r.school_id,
  schoolName: r.school_name,
  schoolState: r.school_state,
  month: r.period_month,
  kind: r.kind,
  periodStart: r.period_start,
  periodEnd: r.period_end,
  months: r.months,
  planName: r.plan_name,
  priceBasis: r.price_basis,
  students: r.students,
  paidStudents: r.paid_students,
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

const COLUMNS = `id, number, school_id, school_name, school_state, period_month::text AS period_month, kind,
  period_start::text AS period_start, period_end::text AS period_end, months, paid_students, plan_name, price_basis,
  students, unit_paise, taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise, status, issued_at, due_at,
  paid_at, paid_reference, void_reason`;

@Injectable()
export class BillingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Billing');
  private timer: NodeJS.Timeout | null = null;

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

  onModuleInit(): void {
    if (process.env['NODE_ENV'] === 'test' || !process.env['DATABASE_URL'] || process.env['BILLING_AUTO_MS'] === '0') return;
    registerJob('billing', 'Billing: periods and top-ups', AUTO_EVERY_MS);
    this.timer = setInterval(() => void runJob('billing', () => this.automatic()), AUTO_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * The manual run, for catch-up: every school's period the month opens, and
   * the top-ups for the month before once that month has ended. With dryRun,
   * what it would make, written nowhere.
   */
  async run(body: RunBilling): Promise<BillingRun> {
    const { label } = caller();
    const before = previousMonth(body.month);
    const pass: Pass = { month: body.month, upTo: null, topUpMonth: before < indiaToday().slice(0, 7) ? before : null, label };
    if (body.dryRun) return this.db.withCurrentTenant((client) => this.bill(client, pass, false));
    return this.db.mutate(async (client, audit) => {
      const result = await this.bill(client, pass, true);
      audit({
        action: 'billing.run',
        entityType: 'platform_invoice',
        summary: `Invoiced ${result.made} ${result.made === 1 ? 'school' : 'schools'} for ${body.month}, and ${result.topUps} top-up${result.topUps === 1 ? '' : 's'}`,
        after: { month: body.month, ...result },
      });
      return result;
    });
  }

  /**
   * The scheduled pass (S4-PLT-70), hourly: counts each school's enrolled
   * students for the day, bills every period whose start has come - today's,
   * or one missed while the API was down - and, from the 1st, the top-ups for
   * the month just ended. Each runs once whatever the timing: the billing lock
   * makes passes take turns, and the database refuses a second invoice for a
   * period or for a month's top-up. Audited when it changed anything.
   */
  async automatic(today: string = indiaToday()): Promise<BillingRun | null> {
    const platform = await this.db.platformTenantId();
    if (!platform) return null;
    const context = { tenantId: platform, actorLabel: AUTO_LABEL };
    const month = today.slice(0, 7);
    return runInTenantContext(context, async () => {
      try {
        return await this.db.mutateAsTenant(context, async (client, audit) => {
          await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [BILLING_LOCK]);
          const counted = await countStudents(client, today);
          const result = await this.bill(client, { month, upTo: today, topUpMonth: previousMonth(month), label: AUTO_LABEL }, true);
          if (!counted && !result.made && !result.topUps) throw new NothingChanged(result);
          if (result.made || result.topUps) this.logger.log(`Billed ${result.made} period(s) and ${result.topUps} top-up(s) on ${today}.`);
          audit({
            action: 'billing.automatic',
            entityType: 'platform_invoice',
            summary: `Billing on ${today}: ${result.made} period invoice${result.made === 1 ? '' : 's'}, ${result.topUps} top-up${result.topUps === 1 ? '' : 's'}, ${counted} school count${counted === 1 ? '' : 's'} raised`,
            after: { day: today, counted, ...result },
          });
          return result;
        });
      } catch (error) {
        if (error instanceof NothingChanged) return error.result;
        throw error;
      }
    });
  }

  /**
   * One billing pass in the caller's transaction: the period each school's
   * cycle opens in `month` (only once its start is on or before `upTo`, when
   * given), then the top-ups for `topUpMonth`. Writes only when `write`.
   */
  private async bill(client: PoolClient, pass: Pass, write: boolean): Promise<BillingRun> {
    const { month, upTo, topUpMonth, label } = pass;
    const first = `${month}-01`;
    const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1));
    const [overview, list] = await Promise.all([this.plans.overview(), this.plans.listPlans()]);
    const planById = new Map(list.items.map((p) => [p.id, p]));
    const result: BillingRun = { made: 0, alreadyBilled: 0, inTrial: 0, noPlan: 0, nothingDue: 0, notYet: 0, topUps: 0, invoices: [] };

    // One lock for every month: a period reaches past its month, so passes take turns.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [BILLING_LOCK]);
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
    // The live periods that could cover this month or start after it.
    const { rows: billed } = await client.query<{ school_id: string; start: string; end: string }>(
      `SELECT school_id, period_start::text AS start, period_end::text AS end FROM platform_invoice
        WHERE kind = 'period' AND status <> 'void' AND period_end >= $1::date`,
      [first],
    );
    const covered = new Map<string, Covered[]>();
    for (const b of billed) covered.set(b.school_id, [...(covered.get(b.school_id) ?? []), { start: b.start, end: b.end }]);
    const profiles = await readProfiles(client);
    const { rows: seq } = await client.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM platform_invoice WHERE period_month = $1::date',
      [first],
    );
    let next = Number(seq[0]?.n ?? 0);
    const branch = await platformBranch(client);

    const issue = async (invoice: PlannedInvoice, row: IssueRow): Promise<void> => {
      result.invoices.push(invoice);
      if (!write) return;
      next += 1;
      await client.query(
        `INSERT INTO platform_invoice
           (tenant_id, branch_id, number, school_id, school_name, school_state, period_month, plan_id, plan_name, price_basis,
            students, unit_paise, taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise, due_at, created_by_label,
            kind, period_start, period_end, months, paid_students, period_invoice_id)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
                 now() + make_interval(days => $17), $18, $19, $20::date, $21::date, $22, $23, $24)`,
        [
          branch,
          `CO-${month}-${String(next).padStart(4, '0')}`,
          invoice.schoolId,
          invoice.schoolName,
          row.state,
          first,
          row.planId,
          row.planName,
          row.priceBasis,
          invoice.students,
          row.unitPaise,
          invoice.taxablePaise,
          row.tax.cgst,
          row.tax.sgst,
          row.tax.igst,
          invoice.totalPaise,
          DUE_DAYS,
          label,
          invoice.kind,
          invoice.periodStart,
          invoice.periodEnd,
          invoice.months,
          invoice.paidStudents,
          row.periodInvoiceId,
        ],
      );
    };

    for (const school of overview.items) {
      const plan = school.plan ? planById.get(school.plan.id) : undefined;
      if (!plan) {
        result.noPlan += 1;
        continue;
      }
      const period = periodFor(profiles.get(school.id) ?? CALENDAR_MONTHLY, month, covered.get(school.id) ?? []);
      if (!period) {
        result.alreadyBilled += 1;
        continue;
      }
      if (upTo && period.start > upTo) {
        result.notYet += 1;
        continue;
      }
      const trial = stateOf.get(school.id)?.trial_ends_at;
      if (trial && trial.getTime() >= monthEnd.getTime()) {
        result.inTrial += 1;
        continue;
      }
      // The students enrolled as the period opens: the run is made at its start.
      const count = students.get(school.id) ?? 0;
      const taxable = periodCharge(plan, count, period.months);
      // A rupee-nothing invoice is noise a school would have to ask about.
      if (taxable === 0) {
        result.nothingDue += 1;
        continue;
      }
      const state = stateCode.get(school.id) ?? null;
      const tax = gst(taxable, state, PLATFORM_STATE());
      await issue(
        {
          schoolId: school.id,
          schoolName: school.name,
          kind: 'period',
          periodStart: period.start,
          periodEnd: period.end,
          months: period.months,
          students: count,
          paidStudents: count,
          taxablePaise: taxable,
          totalPaise: taxable + tax.cgst + tax.sgst + tax.igst,
        },
        {
          state,
          tax,
          planId: plan.id,
          planName: plan.name,
          priceBasis: plan.priceBasis,
          unitPaise: plan.priceBasis === 'per_student_year' ? plan.perStudentYearPaise : plan.monthlyPaise,
          periodInvoiceId: null,
        },
      );
      result.made += 1;
    }

    if (topUpMonth) {
      const from = `${topUpMonth}-01`;
      const to = lastDay(topUpMonth);
      // Per-student periods that charged the month, with what each is paid for so far and whether the month is topped up.
      const { rows: periods } = await client.query<TopUpRow>(
        `SELECT p.id, p.school_id, p.school_name, p.school_state, p.plan_id, p.plan_name, p.unit_paise::text AS unit_paise,
                p.period_start::text AS start, p.period_end::text AS end, p.months,
                greatest(p.paid_students, coalesce(max(t.paid_students), 0)) AS paid,
                coalesce(bool_or(t.period_start = greatest($1::date, p.period_start)), false) AS done
           FROM platform_invoice p
           LEFT JOIN platform_invoice t ON t.period_invoice_id = p.id AND t.kind = 'top_up' AND t.status <> 'void'
          WHERE p.kind = 'period' AND p.status <> 'void' AND p.price_basis = 'per_student_year'
            AND p.period_start <= $2::date AND p.period_end >= $1::date
          GROUP BY p.id
          ORDER BY p.school_name, p.period_start`,
        [from, to],
      );
      const { rows: days } = await client.query<{ school_id: string; day: string; students: number }>(
        'SELECT school_id, day::text AS day, students FROM platform_school_student_day WHERE day BETWEEN $1::date AND $2::date',
        [from, to],
      );
      for (const p of periods) {
        if (p.done) continue;
        // The month's peak, on the days the period covers.
        const peak = Math.max(
          0,
          ...days.filter((d) => d.school_id === p.school_id && d.day >= p.start && d.day <= p.end).map((d) => d.students),
        );
        const top = topUpFor(
          { start: p.start, end: p.end, months: p.months, paidStudents: p.paid, unitPaise: Number(p.unit_paise) },
          topUpMonth,
          peak,
        );
        if (!top || top.taxablePaise === 0) continue;
        const tax = gst(top.taxablePaise, p.school_state, PLATFORM_STATE());
        await issue(
          {
            schoolId: p.school_id,
            schoolName: p.school_name,
            kind: 'top_up',
            periodStart: top.start,
            periodEnd: top.end,
            months: top.months,
            students: top.students,
            paidStudents: top.paidStudents,
            taxablePaise: top.taxablePaise,
            totalPaise: top.taxablePaise + tax.cgst + tax.sgst + tax.igst,
          },
          {
            state: p.school_state,
            tax,
            planId: p.plan_id,
            planName: p.plan_name,
            priceBasis: 'per_student_year',
            unitPaise: Number(p.unit_paise),
            periodInvoiceId: p.id,
          },
        );
        result.topUps += 1;
      }
    }
    return result;
  }

  /** How a school is billed now, and every way it was before. */
  async profile(schoolId: string): Promise<SchoolBillingProfile> {
    return this.db.withCurrentTenant(async (client) => {
      if (!(await readRoster(client)).some((r) => r.id === schoolId)) throw new NotFoundException('No such school.');
      const { rows } = await client.query<ProfileRow>(
        `SELECT ${PROFILE_COLUMNS} FROM school_billing_profile WHERE school_id = $1 ORDER BY set_at DESC`,
        [schoolId],
      );
      const history = rows.map(toProfile);
      return { schoolId, current: history[0] ?? null, history };
    });
  }

  /**
   * Sets how a school is billed from its next run: the cycle, the billing
   * year's start and the term starts, three equal terms when none are given.
   * A new row, never an edit; the same profile again is refused. Invoices
   * already made are not touched.
   */
  async setProfile(schoolId: string, body: SetBillingProfile): Promise<BillingProfile> {
    const me = caller();
    const termStarts = body.termStarts ?? equalTerms(body.yearStart);
    const problem = termProblem(body.yearStart, termStarts);
    if (problem) throw new BadRequestException(problem);
    const reason = body.reason.trim();

    let made: ProfileRow | undefined;
    await this.db.mutate(async (client, audit) => {
      const branchId = await platformBranch(client);
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`billing_profile:${schoolId}`]);
      const school = (await readRoster(client)).find((r) => r.id === schoolId);
      if (!school) throw new NotFoundException('No such school.');
      const before = (await readProfiles(client, schoolId)).get(schoolId) ?? null;
      const after: BillingProfileShape = { cycle: body.cycle, yearStart: body.yearStart, termStarts };
      if (before && JSON.stringify(before) === JSON.stringify(after)) {
        throw new ConflictException(`${school.name} is already billed that way.`);
      }
      const { rows } = await client.query<ProfileRow>(
        `INSERT INTO school_billing_profile
           (tenant_id, branch_id, school_id, cycle, year_start, term_starts, reason, set_by, set_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5::text[], $6, $7, $8)
         RETURNING ${PROFILE_COLUMNS}`,
        [branchId, schoolId, body.cycle, body.yearStart, termStarts, reason, me.userId, me.label],
      );
      made = rows[0]!;
      audit({
        action: 'tenant.billing_profile_set',
        entityType: 'school_billing_profile',
        entityId: made.id,
        branchId,
        summary: `Billed ${school.name} ${body.cycle === 'term' ? 'per term' : body.cycle}, the year from ${body.yearStart}`,
        reason,
        before: before ?? { ...CALENDAR_MONTHLY, none: true },
        after: { schoolId, ...after },
      });
    });
    return toProfile(made!);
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
    const header = ['Invoice', 'Month', 'Period from', 'Period to', 'School', 'State code', 'Plan', 'Students', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total', 'Status', 'Paid on', 'Reference'];
    const lines = invoices
      .filter((i) => i.status !== 'void')
      .map((i) =>
        [
          i.number,
          i.month.slice(0, 7),
          i.periodStart,
          i.periodEnd,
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

function caller(): { userId: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { userId: context.userId, label: context.actorLabel ?? 'The platform' };
}

/** The profile in force for each school - its latest - or for one. */
async function readProfiles(client: PoolClient, schoolId?: string): Promise<Map<string, BillingProfileShape>> {
  const { rows } = await client.query<{ school_id: string; cycle: Cycle; year_start: string; term_starts: string[] }>(
    `SELECT DISTINCT ON (school_id) school_id, cycle, year_start, term_starts
       FROM school_billing_profile
      WHERE $1::uuid IS NULL OR school_id = $1
      ORDER BY school_id, set_at DESC`,
    [schoolId ?? null],
  );
  return new Map(rows.map((r) => [r.school_id, { cycle: r.cycle, yearStart: r.year_start, termStarts: r.term_starts }]));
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
    summary: 'Invoice every school on a plan, in advance, for the year, term or month its cycle opens in a month, plus GST',
    description:
      'Each school is billed from the first day of the month not yet covered to its next period start: a whole year, term or month, or what is left of one. A school whose month is already covered, on no plan, or in a trial covering the month is skipped and counted. Top-ups for students added during the month before are billed too, once that month has ended. The hourly pass does all of this on its own; dryRun says what the run would make and makes nothing.',
  })
  @ApiCreatedResponse({ type: BillingRun })
  run(@Body() body: RunBilling): Promise<BillingRun> {
    return this.billing.run(body);
  }

  @Get('profiles/:schoolId')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getSchoolBillingProfile',
    summary: "How a school is billed: yearly, per term or monthly, on its own billing year, with every earlier profile",
  })
  @ApiOkResponse({ type: SchoolBillingProfile })
  profile(@Param('schoolId', ParseUUIDPipe) schoolId: string): Promise<SchoolBillingProfile> {
    return this.billing.profile(schoolId);
  }

  @Put('profiles/:schoolId')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'setSchoolBillingProfile',
    summary: 'Bill a school yearly, per term or monthly, in advance, from its billing year start and term dates',
    description: 'Applies from the next billing run; invoices already made stay. Three equal terms when termStarts is left out.',
  })
  @ApiOkResponse({ type: BillingProfile })
  setProfile(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: SetBillingProfile): Promise<BillingProfile> {
    return this.billing.setProfile(schoolId, body);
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
