import { BadRequestException, Body, Controller, Get, Injectable, Put, Query, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min, ValidateNested } from 'class-validator';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';

/**
 * Support response times (owner, 2026-11-02, S4-PLT-33): how fast the
 * platform answers and resolves a school's ticket, against a target for each
 * priority, which open tickets are breaching it now, each operator's share,
 * and how the schools rated the help. Wall-clock time, from the ticket's
 * creation to the first operator message and to closing (0231).
 */
const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;
export const PRIORITIES = ['urgent', 'normal', 'low'] as const;
type Priority = (typeof PRIORITIES)[number];
export const DEFAULT_TARGETS: Record<Priority, { firstReplyMinutes: number; resolveMinutes: number }> = {
  urgent: { firstReplyMinutes: 120, resolveMinutes: 1440 },
  normal: { firstReplyMinutes: 480, resolveMinutes: 4320 },
  low: { firstReplyMinutes: 1440, resolveMinutes: 10080 },
};

export class SupportTarget {
  @ApiProperty({ minimum: 5, maximum: 43200 }) @IsInt() @Min(5) @Max(43_200) firstReplyMinutes!: number;
  @ApiProperty({ minimum: 15, maximum: 129600 }) @IsInt() @Min(15) @Max(129_600) resolveMinutes!: number;
}

export class SupportTargets {
  @ApiProperty({ type: SupportTarget }) @ValidateNested() @Type(() => SupportTarget) urgent!: SupportTarget;
  @ApiProperty({ type: SupportTarget }) @ValidateNested() @Type(() => SupportTarget) normal!: SupportTarget;
  @ApiProperty({ type: SupportTarget }) @ValidateNested() @Type(() => SupportTarget) low!: SupportTarget;
}

export class Breach {
  @ApiProperty({ format: 'uuid' }) ticketId!: string;
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() school!: string;
  @ApiProperty() number!: number;
  @ApiProperty() subject!: string;
  @ApiProperty({ enum: PRIORITIES }) priority!: string;
  @ApiProperty({ enum: ['no_reply', 'not_resolved'] }) breach!: 'no_reply' | 'not_resolved';
  @ApiProperty({ description: 'Minutes past the target.' }) minutesOver!: number;
  @ApiProperty({ nullable: true, type: String }) assignedTo!: string | null;
}

export class OperatorTimes {
  @ApiProperty() operator!: string;
  @ApiProperty() tickets!: number;
  @ApiProperty() resolved!: number;
  @ApiProperty({ nullable: true, type: Number }) medianFirstReplyMinutes!: number | null;
  @ApiProperty({ nullable: true, type: Number }) averageRating!: number | null;
}

export class SupportTimes {
  @ApiProperty({ format: 'date' }) from!: string;
  @ApiProperty({ format: 'date' }) to!: string;
  @ApiProperty({ type: SupportTargets }) targets!: SupportTargets;
  @ApiProperty() tickets!: number;
  @ApiProperty() answered!: number;
  @ApiProperty() resolved!: number;
  @ApiProperty({ nullable: true, type: Number }) medianFirstReplyMinutes!: number | null;
  @ApiProperty({ nullable: true, type: Number }) p90FirstReplyMinutes!: number | null;
  @ApiProperty({ nullable: true, type: Number }) medianResolveMinutes!: number | null;
  @ApiProperty({ nullable: true, type: Number, description: '0 to 1, of the tickets answered.' }) firstReplyOnTarget!: number | null;
  @ApiProperty({ nullable: true, type: Number, description: '0 to 1, of the tickets resolved.' }) resolveOnTarget!: number | null;
  @ApiProperty({ nullable: true, type: Number }) averageRating!: number | null;
  @ApiProperty() ratings!: number;
  @ApiProperty({ type: [Number], description: 'How many 1s, 2s, 3s, 4s and 5s.' }) ratingCounts!: number[];
  @ApiProperty({ type: [Breach], description: 'Open tickets past a target now, worst first - whenever they were raised.' }) breaches!: Breach[];
  @ApiProperty({ type: [OperatorTimes] }) operators!: OperatorTimes[];
}

interface Row {
  ticket_id: string;
  tenant_id: string;
  school: string;
  number: number;
  subject: string;
  priority: Priority;
  category: string;
  status: string;
  assigned_to_label: string | null;
  created_at: Date;
  first_reply_at: Date | null;
  closed_at: Date | null;
  rating: number | null;
}

const minutes = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 60_000);

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

/** What is past its target now: no operator reply, or not closed, in time. */
export function breachesOf(rows: Row[], targets: SupportTargets, now: Date): Breach[] {
  const out: Breach[] = [];
  for (const r of rows) {
    if (r.status === 'closed') continue;
    const target = targets[r.priority] ?? targets.normal;
    const age = minutes(r.created_at, now);
    const breach =
      !r.first_reply_at && age > target.firstReplyMinutes
        ? { breach: 'no_reply' as const, minutesOver: age - target.firstReplyMinutes }
        : age > target.resolveMinutes
          ? { breach: 'not_resolved' as const, minutesOver: age - target.resolveMinutes }
          : null;
    if (breach) {
      out.push({ ticketId: r.ticket_id, schoolId: r.tenant_id, school: r.school, number: r.number, subject: r.subject, priority: r.priority, assignedTo: r.assigned_to_label, ...breach });
    }
  }
  const rank = (b: Breach) => (b.priority === 'urgent' ? 0 : b.priority === 'normal' ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || b.minutesOver - a.minutesOver);
}

export function summarise(rows: Row[], targets: SupportTargets) {
  const answered = rows.filter((r) => r.first_reply_at);
  const resolved = rows.filter((r) => r.closed_at);
  const firstReply = answered.map((r) => minutes(r.created_at, r.first_reply_at!));
  const resolve = resolved.map((r) => minutes(r.created_at, r.closed_at!));
  const onTarget = (list: Row[], at: (r: Row) => Date, key: 'firstReplyMinutes' | 'resolveMinutes') =>
    list.length ? list.filter((r) => minutes(r.created_at, at(r)) <= (targets[r.priority] ?? targets.normal)[key]).length / list.length : null;
  const rated = rows.filter((r) => r.rating !== null);
  const average = (list: Row[]) => (list.length ? Math.round((list.reduce((n, r) => n + r.rating!, 0) / list.length) * 10) / 10 : null);
  const byOperator = new Map<string, Row[]>();
  for (const r of rows) {
    const who = r.assigned_to_label ?? 'Unassigned';
    byOperator.set(who, [...(byOperator.get(who) ?? []), r]);
  }
  return {
    tickets: rows.length,
    answered: answered.length,
    resolved: resolved.length,
    medianFirstReplyMinutes: percentile(firstReply, 50),
    p90FirstReplyMinutes: percentile(firstReply, 90),
    medianResolveMinutes: percentile(resolve, 50),
    firstReplyOnTarget: onTarget(answered, (r) => r.first_reply_at!, 'firstReplyMinutes'),
    resolveOnTarget: onTarget(resolved, (r) => r.closed_at!, 'resolveMinutes'),
    averageRating: average(rated),
    ratings: rated.length,
    ratingCounts: [1, 2, 3, 4, 5].map((n) => rated.filter((r) => r.rating === n).length),
    operators: [...byOperator.entries()]
      .map(([operator, list]) => ({
        operator,
        tickets: list.length,
        resolved: list.filter((r) => r.closed_at).length,
        medianFirstReplyMinutes: percentile(list.filter((r) => r.first_reply_at).map((r) => minutes(r.created_at, r.first_reply_at!)), 50),
        averageRating: average(list.filter((r) => r.rating !== null)),
      }))
      .sort((a, b) => b.tickets - a.tickets),
  };
}

const istDate = (d: Date) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
const startOfDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - IST);

@Injectable()
export class SupportTimesService {
  constructor(private readonly db: DatabaseService) {}

  private async targets(): Promise<SupportTargets> {
    const rows = await this.db.withCurrentTenant(async (client) =>
      (await client.query<{ priority: Priority; first_reply_minutes: number; resolve_minutes: number }>('SELECT priority, first_reply_minutes, resolve_minutes FROM platform_support_target')).rows,
    );
    const out = { ...DEFAULT_TARGETS } as SupportTargets;
    for (const r of rows) out[r.priority] = { firstReplyMinutes: r.first_reply_minutes, resolveMinutes: r.resolve_minutes };
    return out;
  }

  async times(fromRaw?: string, toRaw?: string, now: Date = new Date()): Promise<SupportTimes> {
    const to = toRaw ?? istDate(now);
    const from = fromRaw ?? istDate(new Date(now.getTime() - 29 * DAY));
    for (const d of [from, to]) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw new BadRequestException('from and to are days, as 2026-11-02.');
    }
    if (from > to) throw new BadRequestException('from must not be after to.');
    const targets = await this.targets();
    const { inRange, open } = await this.db.withCurrentTenant(async (client) => ({
      inRange: (await client.query<Row>('SELECT * FROM app_platform_support_times($1, $2)', [startOfDay(from), new Date(startOfDay(to).getTime() + DAY)])).rows,
      open: (
        await client.query<Row>("SELECT * FROM app_platform_support_times('2000-01-01', now() + interval '1 day') WHERE status <> 'closed'")
      ).rows,
    }));
    return { from, to, targets, ...summarise(inRange, targets), breaches: breachesOf(open, targets, now) };
  }

  async setTargets(body: SupportTargets): Promise<SupportTimes> {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
    const label = context.actorLabel ?? 'The platform';
    for (const p of PRIORITIES) {
      if (body[p].resolveMinutes < body[p].firstReplyMinutes) throw new BadRequestException(`For ${p}, resolving cannot be faster than the first reply.`);
    }
    const before = await this.targets();
    await this.db.mutate(async (client, audit) => {
      for (const p of PRIORITIES) {
        await client.query(
          `INSERT INTO platform_support_target (tenant_id, branch_id, priority, first_reply_minutes, resolve_minutes, updated_by_label)
           SELECT app_current_tenant_id(), b.id, $1, $2, $3, $4
             FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1
           ON CONFLICT (tenant_id, priority) DO UPDATE SET first_reply_minutes = EXCLUDED.first_reply_minutes,
             resolve_minutes = EXCLUDED.resolve_minutes, updated_by_label = EXCLUDED.updated_by_label, updated_at = now()`,
          [p, body[p].firstReplyMinutes, body[p].resolveMinutes, label],
        );
      }
      audit({ action: 'support.targets_set', entityType: 'platform_support_target', summary: 'Set the support response targets', before, after: body });
    });
    return this.times();
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/support', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class SupportTimesController {
  constructor(private readonly times: SupportTimesService) {}

  @Get('times')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getSupportTimes',
    summary: 'First reply and resolution against targets, breaches open now, per operator, and the schools’ ratings',
    description: 'from and to are days in India, inclusive, for tickets raised in them; the last 30 days when left out.',
  })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiOkResponse({ type: SupportTimes })
  @ApiBadRequestResponse({ description: 'A date that is not one, or a range the wrong way round.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  get(@Query('from') from?: string, @Query('to') to?: string): Promise<SupportTimes> {
    return this.times.times(from, to);
  }

  @Put('targets')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'setSupportTargets', summary: 'How fast to reply to and resolve a ticket of each priority. Audited.' })
  @ApiOkResponse({ type: SupportTimes })
  setTargets(@Body() body: SupportTargets): Promise<SupportTimes> {
    return this.times.setTargets(body);
  }
}
