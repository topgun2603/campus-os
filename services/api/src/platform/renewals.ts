import {
  BadRequestException,
  Body,
  Controller,
  Get,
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
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { AdoptionService } from '../support/adoption.service';
import { noticeToSchool } from './announcements';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { PlansService, TENANTS_MODULE } from './plans.service';

/**
 * Renewals (owner, 2026-11-02, S4-PLT-27).
 *
 * Plans are sold by the year, so every school has a day its year runs out: the
 * anniversary of its first plan. A school still on trial is due the day the
 * trial ends. This lists who is due in a window, what they are worth a year,
 * and how likely they are to stay - adoption at risk or an invoice overdue is
 * high risk - with the outreach the platform has logged against each, and a
 * way to put a reminder in front of that one school.
 */
const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;
export const OUTCOMES = ['contacted', 'committed', 'at_risk', 'lost', 'note'] as const;
type Outcome = (typeof OUTCOMES)[number] | 'reminded';
export type Risk = 'high' | 'medium' | 'low';

export class RenewalTouch {
  @ApiProperty({ enum: [...OUTCOMES, 'reminded'] }) outcome!: Outcome;
  @ApiProperty() note!: string;
  @ApiProperty() by!: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
}

export class Renewal {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ enum: ['renewal', 'trial_end'] }) kind!: 'renewal' | 'trial_end';
  @ApiProperty({ format: 'date', description: 'The day the year runs out, or the trial ends (India).' }) dueOn!: string;
  @ApiProperty({ description: 'Days from today; negative is already past.' }) daysUntil!: number;
  @ApiProperty({ nullable: true, type: String }) planName!: string | null;
  @ApiProperty({ description: 'What it is worth a year at list price, in paise.' }) annualPaise!: number;
  @ApiProperty({ enum: ['high', 'medium', 'low'] }) risk!: Risk;
  @ApiProperty({ type: [String], description: 'Why, in words.' }) reasons!: string[];
  @ApiProperty({ nullable: true, type: Number }) adoptionScore!: number | null;
  @ApiProperty() overdueInvoices!: number;
  @ApiProperty() overduePaise!: number;
  @ApiProperty({ type: RenewalTouch, nullable: true }) lastTouch!: RenewalTouch | null;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) lastRemindedAt!: string | null;
}

export class RenewalBucket {
  @ApiProperty({ enum: ['lapsed', 'd30', 'd60', 'd90', 'later'] }) key!: string;
  @ApiProperty() schools!: number;
  @ApiProperty() annualPaise!: number;
}

export class RenewalPipeline {
  @ApiProperty({ format: 'date' }) from!: string;
  @ApiProperty({ format: 'date' }) to!: string;
  @ApiProperty({ type: [RenewalBucket] }) buckets!: RenewalBucket[];
  @ApiProperty({ description: 'ARR in the window held by high-risk schools.' }) atRiskPaise!: number;
  @ApiProperty() totalPaise!: number;
  @ApiProperty({ type: [Renewal], description: 'Soonest first.' }) items!: Renewal[];
}

export class LogTouch {
  @ApiProperty({ enum: OUTCOMES }) @IsIn(OUTCOMES) outcome!: (typeof OUTCOMES)[number];
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class RemindSchool {
  @ApiPropertyOptional({ maxLength: 600, description: 'The words on the banner; a standard reminder when left out.' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  message?: string;
}

/** Today's date in India, as YYYY-MM-DD. */
const istDate = (d: Date) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
const istDayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);

/** The next anniversary of `anchor` on or after `today` (both India dates). 29 Feb falls to 28 Feb. */
export function nextAnniversary(anchor: string, today: string): string {
  const [ay, am, ad] = anchor.split('-').map(Number) as [number, number, number];
  const [ty] = today.split('-').map(Number) as [number];
  for (let y = Math.max(ay + 1, ty - 1); ; y += 1) {
    const last = new Date(Date.UTC(y, am, 0)).getUTCDate();
    const candidate = `${y}-${String(am).padStart(2, '0')}-${String(Math.min(ad, last)).padStart(2, '0')}`;
    if (candidate >= today) return candidate;
  }
}

export function riskOf(input: { band: string | null; overdue: number; kind: 'renewal' | 'trial_end'; daysUntil: number; hasPlanNext: boolean }): {
  risk: Risk;
  reasons: string[];
} {
  const reasons: string[] = [];
  let risk: Risk = 'low';
  const raise = (to: Risk) => {
    if (to === 'high' || (to === 'medium' && risk === 'low')) risk = to;
  };
  if (input.overdue > 0) {
    raise('high');
    reasons.push(`${input.overdue} invoice(s) overdue`);
  }
  if (input.band === 'at_risk') {
    raise('high');
    reasons.push('Adoption is at risk');
  } else if (input.band === 'watch') {
    raise('medium');
    reasons.push('Adoption needs watching');
  } else if (input.band === 'no_data' || input.band === null) {
    raise('medium');
    reasons.push('No usage data yet');
  }
  if (input.kind === 'trial_end' && !input.hasPlanNext) {
    raise(input.daysUntil < 0 ? 'high' : 'medium');
    reasons.push(input.daysUntil < 0 ? 'Trial ended without a plan' : 'No plan chosen for after the trial');
  }
  return { risk, reasons };
}

function caller(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.actorLabel ?? 'The platform';
}

const inr = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

@Injectable()
export class RenewalsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly plans: PlansService,
    private readonly adoption: AdoptionService,
  ) {}

  async pipeline(fromRaw?: string, toRaw?: string, now: Date = new Date()): Promise<RenewalPipeline> {
    const today = istDate(now);
    const from = fromRaw ?? istDate(new Date(now.getTime() - 30 * DAY));
    const to = toRaw ?? istDate(new Date(now.getTime() + 90 * DAY));
    for (const d of [from, to]) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw new BadRequestException('from and to are days, as 2026-11-02.');
    }
    if (from > to) throw new BadRequestException('from must not be after to.');

    const [overview, adoption, facts] = await Promise.all([
      this.plans.overview(),
      this.adoption.overview().catch(() => null),
      this.db.withCurrentTenant(async (client) => ({
        firstPlan: (
          await client.query<{ school_id: string; first: Date }>(
            'SELECT school_id, min(effective_from) AS first FROM tenant_plan_change WHERE effective_from <= now() GROUP BY school_id',
          )
        ).rows,
        states: (
          await client.query<{ id: string; status: string; trial_ends_at: Date | null }>(
            'SELECT id, status, trial_ends_at FROM app_platform_school_states()',
          )
        ).rows,
        overdue: (
          await client.query<{ school_id: string; n: string; paise: string }>(
            `SELECT school_id, count(*) AS n, sum(total_paise) AS paise FROM platform_invoice
              WHERE status = 'issued' AND due_at < now() GROUP BY school_id`,
          )
        ).rows,
        touches: (
          await client.query<{ school_id: string; outcome: Outcome; note: string; by_label: string; at: Date }>(
            `SELECT DISTINCT ON (school_id) school_id, outcome, note, by_label, at FROM platform_renewal_touch
              WHERE outcome <> 'reminded' ORDER BY school_id, at DESC`,
          )
        ).rows,
        reminded: (
          await client.query<{ school_id: string; at: Date }>(
            `SELECT school_id, max(at) AS at FROM platform_renewal_touch WHERE outcome = 'reminded' GROUP BY school_id`,
          )
        ).rows,
      })),
    ]);

    const first = new Map(facts.firstPlan.map((r) => [r.school_id, istDate(r.first)]));
    const state = new Map(facts.states.map((r) => [r.id, r]));
    const overdue = new Map(facts.overdue.map((r) => [r.school_id, { n: Number(r.n), paise: Number(r.paise) }]));
    const touch = new Map(facts.touches.map((r) => [r.school_id, r]));
    const reminded = new Map(facts.reminded.map((r) => [r.school_id, r.at]));
    const band = new Map((adoption?.items ?? []).map((a) => [a.schoolId, a]));

    const items: Renewal[] = [];
    for (const school of overview.items) {
      const st = state.get(school.id);
      if (st && st.status !== 'active') continue;
      let kind: Renewal['kind'];
      let dueOn: string;
      if (school.plan && first.has(school.id)) {
        kind = 'renewal';
        dueOn = nextAnniversary(first.get(school.id)!, today);
      } else if (st?.trial_ends_at) {
        kind = 'trial_end';
        dueOn = istDate(st.trial_ends_at);
      } else {
        continue;
      }
      if (dueOn < from || dueOn > to) continue;
      const daysUntil = istDayNumber(dueOn) - istDayNumber(today);
      const a = band.get(school.id);
      const o = overdue.get(school.id) ?? { n: 0, paise: 0 };
      const { risk, reasons } = riskOf({ band: a?.band ?? null, overdue: o.n, kind, daysUntil, hasPlanNext: Boolean(school.plan || school.scheduled) });
      const t = touch.get(school.id);
      items.push({
        schoolId: school.id,
        schoolName: school.name,
        kind,
        dueOn,
        daysUntil,
        planName: school.plan?.name ?? school.scheduled?.plan.name ?? null,
        annualPaise: school.annualPaise,
        risk,
        reasons,
        adoptionScore: a?.score ?? null,
        overdueInvoices: o.n,
        overduePaise: o.paise,
        lastTouch: t ? { outcome: t.outcome, note: t.note, by: t.by_label, at: t.at.toISOString() } : null,
        lastRemindedAt: reminded.get(school.id)?.toISOString() ?? null,
      });
    }
    items.sort((x, y) => x.dueOn.localeCompare(y.dueOn) || y.annualPaise - x.annualPaise);

    const bucketOf = (d: number) => (d < 0 ? 'lapsed' : d <= 30 ? 'd30' : d <= 60 ? 'd60' : d <= 90 ? 'd90' : 'later');
    const buckets = ['lapsed', 'd30', 'd60', 'd90', 'later'].map((key) => {
      const mine = items.filter((i) => bucketOf(i.daysUntil) === key);
      return { key, schools: mine.length, annualPaise: mine.reduce((n, i) => n + i.annualPaise, 0) };
    });
    return {
      from,
      to,
      buckets,
      atRiskPaise: items.filter((i) => i.risk === 'high').reduce((n, i) => n + i.annualPaise, 0),
      totalPaise: items.reduce((n, i) => n + i.annualPaise, 0),
      items,
    };
  }

  private async find(schoolId: string): Promise<Renewal> {
    const wide = await this.pipeline('2000-01-01', '2999-12-31');
    const found = wide.items.find((i) => i.schoolId === schoolId);
    if (!found) throw new NotFoundException('That school has no renewal or trial end coming.');
    return found;
  }

  async log(schoolId: string, body: LogTouch): Promise<Renewal> {
    const label = caller();
    if (body.outcome === 'note' && !body.note?.trim()) throw new BadRequestException('A note needs words.');
    const renewal = await this.find(schoolId);
    await this.db.mutate(async (client, audit) => {
      await client.query(
        `INSERT INTO platform_renewal_touch (tenant_id, branch_id, school_id, renewal_on, outcome, note, by_label)
         SELECT app_current_tenant_id(), b.id, $1, $2, $3, $4, $5
           FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1`,
        [schoolId, renewal.dueOn, body.outcome, body.note?.trim() ?? '', label],
      );
      audit({
        action: 'renewal.touched',
        entityType: 'platform_renewal_touch',
        summary: `${renewal.schoolName} (due ${renewal.dueOn}): ${body.outcome.replace('_', ' ')}${body.note?.trim() ? ` - ${body.note.trim()}` : ''}`,
        after: { schoolId, dueOn: renewal.dueOn, outcome: body.outcome, note: body.note?.trim() ?? '' },
      });
    });
    return this.find(schoolId);
  }

  async remind(schoolId: string, body: RemindSchool): Promise<Renewal> {
    const label = caller();
    const renewal = await this.find(schoolId);
    const title =
      renewal.kind === 'renewal'
        ? `Your ${renewal.planName ?? ''} plan renews on ${longDate(renewal.dueOn)}`.replace('  ', ' ')
        : `Your trial ends on ${longDate(renewal.dueOn)}`;
    const text =
      body.message?.trim() ||
      (renewal.kind === 'renewal'
        ? `Your year with Realtime Schools runs out on ${longDate(renewal.dueOn)}${renewal.annualPaise ? ` (${inr(renewal.annualPaise)} a year at list price)` : ''}. Reply to your platform contact or raise a request in Support to renew, change plan, or ask anything.`
        : `Your trial runs out on ${longDate(renewal.dueOn)}. Choose a plan before then to keep everything you have set up. Raise a request in Support and we will help.`);
    // On screen until the day after it is due, and at least a week.
    const ends = new Date(Math.max(Date.parse(`${renewal.dueOn}T18:30:00Z`) + DAY, Date.now() + 7 * DAY));
    await this.db.mutate(async (client, audit) => {
      await noticeToSchool(client, audit, { schoolId, schoolName: renewal.schoolName, title, body: text, endsAt: ends, label, why: title });
      await client.query(
        `INSERT INTO platform_renewal_touch (tenant_id, branch_id, school_id, renewal_on, outcome, note, by_label)
         SELECT app_current_tenant_id(), b.id, $1, $2, 'reminded', $3, $4
           FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1`,
        [schoolId, renewal.dueOn, title, label],
      );
    });
    return this.find(schoolId);
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/renewals', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class RenewalsController {
  constructor(private readonly renewals: RenewalsService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getRenewalPipeline',
    summary: 'Renewals and trial ends due in a window, with ARR, risk and the outreach logged',
    description: 'from and to are days in India; 30 days back to 90 ahead when left out.',
  })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiOkResponse({ type: RenewalPipeline })
  @ApiBadRequestResponse({ description: 'A date that is not one, or a range the wrong way round.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  pipeline(@Query('from') from?: string, @Query('to') to?: string): Promise<RenewalPipeline> {
    return this.renewals.pipeline(from, to);
  }

  @Post(':schoolId/touches')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'logRenewalTouch', summary: 'Log outreach on a renewal: contacted, committed, at risk, lost, or a note. Audited.' })
  @ApiOkResponse({ type: Renewal })
  log(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: LogTouch): Promise<Renewal> {
    return this.renewals.log(schoolId, body);
  }

  @Post(':schoolId/remind')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'remindRenewal',
    summary: "Put a renewal reminder on that one school's console, as a banner until the day after it is due",
    description: 'No other school sees it. Logged as an outreach and audited.',
  })
  @ApiOkResponse({ type: Renewal })
  remind(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: RemindSchool): Promise<Renewal> {
    return this.renewals.remind(schoolId, body);
  }
}
