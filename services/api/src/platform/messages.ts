import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, Max, Min, ValidateIf } from 'class-validator';
import { DatabaseService } from '../database/database.service';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { PlansService, TENANTS_MODULE } from './plans.service';

/**
 * Message usage (owner, 2026-11-02, S4-PLT-30): what each school sent - texts
 * in segments, WhatsApp messages - against its plan's monthly allowance, and
 * what the excess is worth at the plan's overage price. Counted from what was
 * actually sent (0228), so a failed message costs nothing and is shown apart.
 */
const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;

export class PlanAllowance {
  @ApiProperty({ format: 'uuid' }) planId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: Number, nullable: true, description: 'Texts (SMS segments) a month; null is unlimited.' }) smsAllowanceMonth!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'WhatsApp messages a month; null is unlimited.' }) whatsappAllowanceMonth!: number | null;
  @ApiProperty({ description: 'Price of each text beyond the allowance, in paise.' }) smsOveragePaise!: number;
  @ApiProperty({ description: 'Price of each WhatsApp message beyond the allowance, in paise.' }) whatsappOveragePaise!: number;
}

export class SetAllowance {
  @ApiProperty({ type: Number, nullable: true }) @ValidateIf((_o, v) => v !== null) @IsInt() @Min(0) @Max(10_000_000) smsAllowanceMonth!: number | null;
  @ApiProperty({ type: Number, nullable: true }) @ValidateIf((_o, v) => v !== null) @IsInt() @Min(0) @Max(10_000_000) whatsappAllowanceMonth!: number | null;
  @ApiProperty() @IsOptional() @IsInt() @Min(0) @Max(100_000) smsOveragePaise!: number;
  @ApiProperty() @IsOptional() @IsInt() @Min(0) @Max(100_000) whatsappOveragePaise!: number;
}

export class SchoolMessages {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ nullable: true, type: String }) planName!: string | null;
  @ApiProperty({ description: 'Texts sent.' }) sms!: number;
  @ApiProperty({ description: 'SMS segments those texts were billed as.' }) smsSegments!: number;
  @ApiProperty() smsFailed!: number;
  @ApiProperty() whatsapp!: number;
  @ApiProperty() whatsappFailed!: number;
  @ApiProperty({ description: 'Push notifications: free, for context.' }) push!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'The allowance for this range (monthly x days / 30); null is unlimited.' }) smsAllowance!: number | null;
  @ApiProperty({ type: Number, nullable: true }) whatsappAllowance!: number | null;
  @ApiProperty() smsOver!: number;
  @ApiProperty() whatsappOver!: number;
  @ApiProperty({ description: 'What the excess is worth at the plan’s overage prices, in paise.' }) overagePaise!: number;
}

export class MessageUsage {
  @ApiProperty({ format: 'date' }) from!: string;
  @ApiProperty({ format: 'date' }) to!: string;
  @ApiProperty() days!: number;
  @ApiProperty() smsSegments!: number;
  @ApiProperty() whatsapp!: number;
  @ApiProperty() push!: number;
  @ApiProperty() failed!: number;
  @ApiProperty() overagePaise!: number;
  @ApiProperty() schoolsOver!: number;
  @ApiProperty({ type: [SchoolMessages], description: 'Most texts first.' }) items!: SchoolMessages[];
  @ApiProperty({ type: [PlanAllowance] }) plans!: PlanAllowance[];
}

const istDate = (d: Date) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
const startOfDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - IST);

/** A monthly allowance for a range of days, rounded down; null stays unlimited. */
export const prorate = (monthly: number | null, days: number): number | null => (monthly === null ? null : Math.floor((monthly * days) / 30));

export function overageOf(used: number, allowance: number | null): number {
  return allowance === null ? 0 : Math.max(0, used - allowance);
}

interface PlanRow {
  id: string;
  name: string;
  sms_allowance_month: number | null;
  whatsapp_allowance_month: number | null;
  sms_overage_paise: number;
  whatsapp_overage_paise: number;
}

@Injectable()
export class MessagesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly plans: PlansService,
  ) {}

  async usage(fromRaw?: string, toRaw?: string, now: Date = new Date()): Promise<MessageUsage> {
    const today = istDate(now);
    const from = fromRaw ?? `${today.slice(0, 8)}01`;
    const to = toRaw ?? today;
    for (const d of [from, to]) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw new BadRequestException('from and to are days, as 2026-11-02.');
    }
    if (from > to) throw new BadRequestException('from must not be after to.');
    const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
    if (days > 366) throw new BadRequestException('A range is at most a year.');

    const [overview, data] = await Promise.all([
      this.plans.overview(),
      this.db.withCurrentTenant(async (client) => ({
        rows: (
          await client.query<{ tenant_id: string; name: string; sms: string; sms_segments: string; sms_failed: string; whatsapp: string; whatsapp_failed: string; push: string }>(
            'SELECT * FROM app_platform_message_usage($1, $2)',
            [startOfDay(from), new Date(startOfDay(to).getTime() + DAY)],
          )
        ).rows,
        plans: (
          await client.query<PlanRow>(
            `SELECT id, name, sms_allowance_month, whatsapp_allowance_month, sms_overage_paise, whatsapp_overage_paise
               FROM plan WHERE state = 'active' ORDER BY monthly_paise, name`,
          )
        ).rows,
      })),
    ]);
    const planById = new Map(data.plans.map((p) => [p.id, p]));
    const planOf = new Map(overview.items.map((s) => [s.id, s.plan?.id ?? null]));

    const items: SchoolMessages[] = data.rows.map((r) => {
      const plan = planById.get(planOf.get(r.tenant_id) ?? '') ?? null;
      const smsSegments = Number(r.sms_segments);
      const whatsapp = Number(r.whatsapp);
      const smsAllowance = plan ? prorate(plan.sms_allowance_month, days) : null;
      const whatsappAllowance = plan ? prorate(plan.whatsapp_allowance_month, days) : null;
      const smsOver = overageOf(smsSegments, smsAllowance);
      const whatsappOver = overageOf(whatsapp, whatsappAllowance);
      return {
        schoolId: r.tenant_id,
        schoolName: r.name,
        planName: plan?.name ?? null,
        sms: Number(r.sms),
        smsSegments,
        smsFailed: Number(r.sms_failed),
        whatsapp,
        whatsappFailed: Number(r.whatsapp_failed),
        push: Number(r.push),
        smsAllowance,
        whatsappAllowance,
        smsOver,
        whatsappOver,
        overagePaise: plan ? smsOver * plan.sms_overage_paise + whatsappOver * plan.whatsapp_overage_paise : 0,
      };
    });
    items.sort((a, b) => b.smsSegments + b.whatsapp - (a.smsSegments + a.whatsapp) || a.schoolName.localeCompare(b.schoolName));
    return {
      from,
      to,
      days,
      smsSegments: items.reduce((n, i) => n + i.smsSegments, 0),
      whatsapp: items.reduce((n, i) => n + i.whatsapp, 0),
      push: items.reduce((n, i) => n + i.push, 0),
      failed: items.reduce((n, i) => n + i.smsFailed + i.whatsappFailed, 0),
      overagePaise: items.reduce((n, i) => n + i.overagePaise, 0),
      schoolsOver: items.filter((i) => i.smsOver > 0 || i.whatsappOver > 0).length,
      items,
      plans: data.plans.map(toAllowance),
    };
  }

  async setAllowance(planId: string, body: SetAllowance): Promise<PlanAllowance> {
    const row = await this.db.mutate(async (client, audit) => {
      const { rows: before } = await client.query<PlanRow>(
        'SELECT id, name, sms_allowance_month, whatsapp_allowance_month, sms_overage_paise, whatsapp_overage_paise FROM plan WHERE id = $1 FOR UPDATE',
        [planId],
      );
      if (!before[0]) throw new NotFoundException('No such plan.');
      const { rows } = await client.query<PlanRow>(
        `UPDATE plan SET sms_allowance_month = $2, whatsapp_allowance_month = $3, sms_overage_paise = $4, whatsapp_overage_paise = $5
          WHERE id = $1
          RETURNING id, name, sms_allowance_month, whatsapp_allowance_month, sms_overage_paise, whatsapp_overage_paise`,
        [planId, body.smsAllowanceMonth, body.whatsappAllowanceMonth, body.smsOveragePaise ?? 0, body.whatsappOveragePaise ?? 0],
      );
      audit({
        action: 'plan.message_allowance_set',
        entityType: 'plan',
        entityId: planId,
        summary: `Set ${before[0].name}'s message allowance`,
        before: toAllowance(before[0]),
        after: toAllowance(rows[0]!),
      });
      return rows[0]!;
    });
    return toAllowance(row);
  }
}

const toAllowance = (p: PlanRow): PlanAllowance => ({
  planId: p.id,
  name: p.name,
  smsAllowanceMonth: p.sms_allowance_month,
  whatsappAllowanceMonth: p.whatsapp_allowance_month,
  smsOveragePaise: p.sms_overage_paise,
  whatsappOveragePaise: p.whatsapp_overage_paise,
});

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Get('messages')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getMessageUsage',
    summary: 'Texts and WhatsApp messages each school sent in a range, against its plan’s allowance, with the overage valued',
    description: 'from and to are days in India, inclusive; this month so far when left out; at most a year.',
  })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiOkResponse({ type: MessageUsage })
  @ApiBadRequestResponse({ description: 'A date that is not one, a range the wrong way round, or over a year.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  usage(@Query('from') from?: string, @Query('to') to?: string): Promise<MessageUsage> {
    return this.messages.usage(from, to);
  }

  @Put('plans/:planId/message-allowance')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'setPlanMessageAllowance', summary: 'A plan’s monthly allowance of texts and WhatsApp messages, and the price of each beyond it. Audited.' })
  @ApiOkResponse({ type: PlanAllowance })
  setAllowance(@Param('planId', ParseUUIDPipe) planId: string, @Body() body: SetAllowance): Promise<PlanAllowance> {
    return this.messages.setAllowance(planId, body);
  }
}
