import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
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
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { PoolClient } from 'pg';
import { registerJob, runJob } from '../common/job-runs';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { noticeToSchool } from './announcements';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';
import { SchoolsService } from './schools.service';

/**
 * Following up overdue platform invoices (owner, 2026-11-02, S4-PLT-32).
 *
 * A school whose invoice is past due is reminded - a banner on its own
 * console, by hand or on a schedule - and, once it is far enough behind, the
 * platform is told it could suspend it. It never suspends on its own: a
 * person confirms, with a reason, through the same audited status change the
 * school page uses. A school that has promised to pay can be snoozed, with a
 * note saying so.
 */
const DAY = 86_400_000;
const AUTO_EVERY_MS = 3_600_000;
const AUTO_LABEL = 'Platform billing (automatic)';

export type DunningState = 'grace' | 'remind_due' | 'reminded' | 'propose_suspension' | 'snoozed' | 'suspended';

export class DunningPolicy {
  @ApiProperty({ description: 'Remind once the oldest unpaid invoice is this many days past due.' }) remindAfterDays!: number;
  @ApiProperty({ description: 'And again every this many days while it stays unpaid.' }) remindEveryDays!: number;
  @ApiProperty({ description: 'Propose suspending the school after this many days.' }) suspendAfterDays!: number;
  @ApiProperty({ description: 'Send due reminders on their own, hourly. Never suspends.' }) autoRemind!: boolean;
  @ApiProperty({ nullable: true, type: String }) updatedBy!: string | null;
}

export class SetDunningPolicy {
  @ApiProperty() @IsInt() @Min(0) @Max(365) remindAfterDays!: number;
  @ApiProperty() @IsInt() @Min(1) @Max(90) remindEveryDays!: number;
  @ApiProperty() @IsInt() @Min(1) @Max(365) suspendAfterDays!: number;
  @ApiProperty() @IsBoolean() autoRemind!: boolean;
}

export class DunningEvent {
  @ApiProperty({ enum: ['reminded', 'snoozed', 'suspended'] }) kind!: string;
  @ApiProperty() note!: string;
  @ApiProperty() automatic!: boolean;
  @ApiProperty() by!: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) snoozeUntil!: string | null;
}

export class OverdueSchool {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty() schoolStatus!: string;
  @ApiProperty() invoices!: number;
  @ApiProperty({ type: [String] }) invoiceNumbers!: string[];
  @ApiProperty() overduePaise!: number;
  @ApiProperty({ description: 'Days the oldest unpaid invoice is past due.' }) daysOverdue!: number;
  @ApiProperty({ enum: ['grace', 'remind_due', 'reminded', 'propose_suspension', 'snoozed', 'suspended'] }) state!: DunningState;
  @ApiProperty({ type: DunningEvent, nullable: true }) lastReminder!: DunningEvent | null;
  @ApiProperty({ type: DunningEvent, nullable: true }) lastEvent!: DunningEvent | null;
}

export class DunningBoard {
  @ApiProperty({ type: DunningPolicy }) policy!: DunningPolicy;
  @ApiProperty() overduePaise!: number;
  @ApiProperty() remindDue!: number;
  @ApiProperty() proposed!: number;
  @ApiProperty({ type: [OverdueSchool], description: 'Furthest behind first.' }) items!: OverdueSchool[];
}

export class RemindOverdue {
  @ApiPropertyOptional({ maxLength: 600, description: 'The words on the banner; a standard reminder when left out.' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  message?: string;
}

export class SnoozeOverdue {
  @ApiProperty({ minimum: 1, maximum: 60 }) @IsInt() @Min(1) @Max(60) days!: number;
  @ApiProperty({ description: 'Why: what the school promised.' }) @IsString() @MinLength(3) @MaxLength(500) note!: string;
}

export class SuspendOverdue {
  @ApiProperty({ description: 'Shown to the school and kept on the record.' }) @IsString() @MinLength(8) @MaxLength(500) reason!: string;
}

interface PolicyRow {
  remind_after_days: number;
  remind_every_days: number;
  suspend_after_days: number;
  auto_remind: boolean;
  updated_by_label: string | null;
}

interface EventRow {
  school_id: string;
  kind: string;
  note: string;
  automatic: boolean;
  by_label: string;
  at: Date;
  snooze_until: Date | null;
}

const DEFAULTS: PolicyRow = { remind_after_days: 3, remind_every_days: 7, suspend_after_days: 45, auto_remind: false, updated_by_label: null };

const toEvent = (e: EventRow): DunningEvent => ({
  kind: e.kind,
  note: e.note,
  automatic: e.automatic,
  by: e.by_label,
  at: e.at.toISOString(),
  snoozeUntil: e.snooze_until?.toISOString() ?? null,
});

/** Where a school stands, from its debt, what was last done, and the policy. Pure, so the rules are tested alone. */
export function stateOf(input: {
  daysOverdue: number;
  schoolStatus: string;
  lastReminderAt: Date | null;
  snoozedUntil: Date | null;
  policy: Pick<PolicyRow, 'remind_after_days' | 'remind_every_days' | 'suspend_after_days'>;
  now: Date;
}): DunningState {
  const { daysOverdue, policy, now } = input;
  if (input.schoolStatus === 'suspended') return 'suspended';
  if (input.snoozedUntil && input.snoozedUntil > now) return 'snoozed';
  if (daysOverdue >= policy.suspend_after_days) return 'propose_suspension';
  if (daysOverdue < policy.remind_after_days) return 'grace';
  if (!input.lastReminderAt || now.getTime() - input.lastReminderAt.getTime() >= policy.remind_every_days * DAY) return 'remind_due';
  return 'reminded';
}

const inr = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;

function operator(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.actorLabel ?? 'The platform';
}

@Injectable()
export class DunningService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Dunning');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly schools: SchoolsService,
  ) {}

  onModuleInit(): void {
    if (process.env['NODE_ENV'] === 'test' || !process.env['DATABASE_URL'] || process.env['DUNNING_SWEEP_MS'] === '0') return;
    registerJob('dunning', 'Overdue reminders', AUTO_EVERY_MS);
    this.timer = setInterval(() => void runJob('dunning', () => this.automatic()), AUTO_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async policyIn(client: PoolClient): Promise<PolicyRow> {
    const { rows } = await client.query<PolicyRow>(
      'SELECT remind_after_days, remind_every_days, suspend_after_days, auto_remind, updated_by_label FROM platform_dunning_policy',
    );
    return rows[0] ?? DEFAULTS;
  }

  private async boardIn(client: PoolClient, now = new Date()): Promise<DunningBoard> {
    const policy = await this.policyIn(client);
    const debts = (
      await client.query<{ school_id: string; n: string; paise: string; oldest: Date; numbers: string[] }>(
        `SELECT school_id, count(*) AS n, sum(total_paise) AS paise, min(due_at) AS oldest, array_agg(number ORDER BY due_at) AS numbers
           FROM platform_invoice WHERE status = 'issued' AND due_at < now() GROUP BY school_id`,
      )
    ).rows;
    const schools = new Map(
      (await client.query<{ id: string; name: string; status: string }>('SELECT id, name, status FROM app_platform_school_states()')).rows.map((s) => [s.id, s]),
    );
    const events = (
      await client.query<EventRow>(
        'SELECT school_id, kind, note, automatic, by_label, at, snooze_until FROM platform_dunning_event ORDER BY at DESC',
      )
    ).rows;
    const items: OverdueSchool[] = debts.map((d) => {
      const mine = events.filter((e) => e.school_id === d.school_id);
      const reminder = mine.find((e) => e.kind === 'reminded') ?? null;
      const snooze = mine.find((e) => e.kind === 'snoozed') ?? null;
      const school = schools.get(d.school_id);
      const daysOverdue = Math.max(0, Math.floor((now.getTime() - d.oldest.getTime()) / DAY));
      return {
        schoolId: d.school_id,
        schoolName: school?.name ?? '',
        schoolStatus: school?.status ?? 'active',
        invoices: Number(d.n),
        invoiceNumbers: d.numbers,
        overduePaise: Number(d.paise),
        daysOverdue,
        state: stateOf({ daysOverdue, schoolStatus: school?.status ?? 'active', lastReminderAt: reminder?.at ?? null, snoozedUntil: snooze?.snooze_until ?? null, policy, now }),
        lastReminder: reminder ? toEvent(reminder) : null,
        lastEvent: mine[0] ? toEvent(mine[0]) : null,
      };
    });
    items.sort((a, b) => b.daysOverdue - a.daysOverdue || b.overduePaise - a.overduePaise);
    return {
      policy: {
        remindAfterDays: policy.remind_after_days,
        remindEveryDays: policy.remind_every_days,
        suspendAfterDays: policy.suspend_after_days,
        autoRemind: policy.auto_remind,
        updatedBy: policy.updated_by_label,
      },
      overduePaise: items.reduce((n, i) => n + i.overduePaise, 0),
      remindDue: items.filter((i) => i.state === 'remind_due').length,
      proposed: items.filter((i) => i.state === 'propose_suspension').length,
      items,
    };
  }

  board(): Promise<DunningBoard> {
    return this.db.withCurrentTenant((client) => this.boardIn(client));
  }

  async setPolicy(body: SetDunningPolicy): Promise<DunningBoard> {
    if (body.suspendAfterDays <= body.remindAfterDays) throw new BadRequestException('Suspension has to come after the first reminder.');
    const label = operator();
    await this.db.mutate(async (client, audit) => {
      const before = await this.policyIn(client);
      await client.query(
        `INSERT INTO platform_dunning_policy (tenant_id, branch_id, remind_after_days, remind_every_days, suspend_after_days, auto_remind, updated_by_label)
         SELECT app_current_tenant_id(), b.id, $1, $2, $3, $4, $5
           FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1
         ON CONFLICT (tenant_id) DO UPDATE SET remind_after_days = EXCLUDED.remind_after_days, remind_every_days = EXCLUDED.remind_every_days,
           suspend_after_days = EXCLUDED.suspend_after_days, auto_remind = EXCLUDED.auto_remind,
           updated_by_label = EXCLUDED.updated_by_label, updated_at = now()`,
        [body.remindAfterDays, body.remindEveryDays, body.suspendAfterDays, body.autoRemind, label],
      );
      audit({
        action: 'dunning.policy_set',
        entityType: 'platform_dunning_policy',
        summary: `Overdue follow-up: remind after ${body.remindAfterDays} days, every ${body.remindEveryDays}, propose suspension after ${body.suspendAfterDays}; automatic reminders ${body.autoRemind ? 'on' : 'off'}`,
        before,
        after: body,
      });
    });
    return this.board();
  }

  private async record(client: PoolClient, school: OverdueSchool, kind: string, label: string, extra: { note?: string; snoozeUntil?: Date; automatic?: boolean } = {}): Promise<void> {
    await client.query(
      `INSERT INTO platform_dunning_event (tenant_id, branch_id, school_id, kind, overdue_paise, days_overdue, note, snooze_until, automatic, by_label)
       SELECT app_current_tenant_id(), b.id, $1, $2, $3, $4, $5, $6, $7, $8
         FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1`,
      [school.schoolId, kind, school.overduePaise, school.daysOverdue, extra.note ?? '', extra.snoozeUntil ?? null, extra.automatic ?? false, label],
    );
  }

  private async remindIn(client: PoolClient, audit: AuditRecorder, school: OverdueSchool, label: string, message: string | undefined, automatic: boolean): Promise<void> {
    const title = `${school.invoices === 1 ? 'An invoice is' : `${school.invoices} invoices are`} overdue: ${inr(school.overduePaise)}`;
    const body =
      message?.trim() ||
      `${school.invoiceNumbers.join(', ')} ${school.invoices === 1 ? 'is' : 'are'} past due by ${school.daysOverdue} day${school.daysOverdue === 1 ? '' : 's'}. ` +
        'Please pay from Billing, or raise a request in Support if something is wrong with the invoice.';
    await noticeToSchool(client, audit, { schoolId: school.schoolId, schoolName: school.schoolName, title, body, endsAt: new Date(Date.now() + 7 * DAY), label, why: title });
    await this.record(client, school, 'reminded', label, { automatic });
  }

  private async one(client: PoolClient, schoolId: string): Promise<OverdueSchool> {
    const found = (await this.boardIn(client)).items.find((i) => i.schoolId === schoolId);
    if (!found) throw new NotFoundException('That school owes nothing overdue.');
    return found;
  }

  async remind(schoolId: string, body: RemindOverdue): Promise<DunningBoard> {
    const label = operator();
    await this.db.mutate(async (client, audit) => {
      const school = await this.one(client, schoolId);
      if (school.schoolStatus !== 'active') throw new ConflictException('The school is suspended; a banner would not be seen.');
      await this.remindIn(client, audit, school, label, body.message, false);
    });
    return this.board();
  }

  async snooze(schoolId: string, body: SnoozeOverdue): Promise<DunningBoard> {
    const label = operator();
    await this.db.mutate(async (client, audit) => {
      const school = await this.one(client, schoolId);
      const until = new Date(Date.now() + body.days * DAY);
      await this.record(client, school, 'snoozed', label, { note: body.note.trim(), snoozeUntil: until });
      audit({
        action: 'dunning.snoozed',
        entityType: 'platform_dunning_event',
        summary: `Snoozed follow-up on ${school.schoolName} for ${body.days} days: ${body.note.trim()}`,
        after: { schoolId, days: body.days, note: body.note.trim() },
      });
    });
    return this.board();
  }

  /** A person's decision, never the schedule's: the school page's audited status change, with the reason. */
  async suspend(schoolId: string, body: SuspendOverdue): Promise<DunningBoard> {
    const label = operator();
    const school = await this.db.withCurrentTenant((client) => this.one(client, schoolId));
    if (school.state !== 'propose_suspension') {
      throw new ConflictException(`${school.schoolName} is not yet ${(await this.board()).policy.suspendAfterDays} days overdue, or is snoozed.`);
    }
    await this.schools.setStatus(schoolId, { status: 'suspended', reason: body.reason.trim() });
    await this.db.mutate(async (client, audit) => {
      await this.record(client, school, 'suspended', label, { note: body.reason.trim() });
      audit({
        action: 'dunning.suspended',
        entityType: 'platform_dunning_event',
        summary: `Suspended ${school.schoolName} for ${inr(school.overduePaise)} overdue ${school.daysOverdue} days: ${body.reason.trim()}`,
        after: { schoolId, overduePaise: school.overduePaise, daysOverdue: school.daysOverdue },
      });
    });
    return this.board();
  }

  /** The hourly pass: reminders that are due, when the policy says so. It never suspends. */
  async automatic(): Promise<number> {
    const platform = await this.db.platformTenantId();
    if (!platform) return 0;
    return this.db.withTenant(platform, async (client) => {
      const board = await this.boardIn(client);
      if (!board.policy.autoRemind) return 0;
      const due = board.items.filter((i) => i.state === 'remind_due' && i.schoolStatus === 'active');
      for (const school of due) {
        await this.db.mutateAsTenant({ tenantId: platform, actorLabel: AUTO_LABEL }, (c, audit) => this.remindIn(c, audit, school, AUTO_LABEL, undefined, true));
      }
      if (due.length) this.logger.log(`Reminded ${due.length} school(s) of overdue invoices.`);
      return due.length;
    });
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/overdue', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class DunningController {
  constructor(private readonly dunning: DunningService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getOverdueBoard', summary: 'Schools with overdue platform invoices, where each stands, and the follow-up policy' })
  @ApiOkResponse({ type: DunningBoard })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  board(): Promise<DunningBoard> {
    return this.dunning.board();
  }

  @Put('policy')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'setOverduePolicy', summary: 'When to remind, how often, when to propose suspension, and whether reminders go out on their own. Audited.' })
  @ApiOkResponse({ type: DunningBoard })
  setPolicy(@Body() body: SetDunningPolicy): Promise<DunningBoard> {
    return this.dunning.setPolicy(body);
  }

  @Post(':schoolId/remind')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'remindOverdue', summary: "Put an overdue reminder on that school's console, for a week. Audited." })
  @ApiOkResponse({ type: DunningBoard })
  @ApiConflictResponse({ description: 'The school is suspended.' })
  remind(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: RemindOverdue): Promise<DunningBoard> {
    return this.dunning.remind(schoolId, body);
  }

  @Post(':schoolId/snooze')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'snoozeOverdue', summary: 'Hold follow-up on a school for some days, saying why. Audited.' })
  @ApiOkResponse({ type: DunningBoard })
  snooze(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: SnoozeOverdue): Promise<DunningBoard> {
    return this.dunning.snooze(schoolId, body);
  }

  @Post(':schoolId/suspend')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'suspendOverdue',
    summary: 'Suspend a school proposed for suspension, with a reason. A person decides; the schedule never does.',
  })
  @ApiOkResponse({ type: DunningBoard })
  @ApiConflictResponse({ description: 'Not yet far enough overdue, or snoozed.' })
  suspend(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: SuspendOverdue): Promise<DunningBoard> {
    return this.dunning.suspend(schoolId, body);
  }
}
