import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { PoolClient } from 'pg';
import { PermissionService } from '../authz/permission.service';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';

/**
 * NPS (owner, 2026-11-02, S4-PLT-41): "how likely are you to recommend us",
 * 0 to 10 and a comment, at most once a calendar quarter per person.
 *
 * Who is asked is not a role name. In the console: whoever holds the school's
 * `support` cell at W - the people who may speak to the platform, a principal
 * by preset. In the parent app: whoever is a guardian of a child here. A
 * support session (an operator acting as someone) is never asked.
 *
 * Answers are the school's rows (nps_response, forced RLS). The platform reads
 * them through app_platform_nps: score, comment, audience and school, and a
 * name and phone only where the person said we may call. Promoters 9-10,
 * passives 7-8, detractors 0-6; NPS is promoters less detractors, in percent.
 */
const IST = 5.5 * 3_600_000;
export const APPS = ['console', 'parent'] as const;
type App = (typeof APPS)[number];
type Audience = 'staff' | 'parent';

export function quarterOf(d: Date): string {
  const ist = new Date(d.getTime() + IST);
  return `${ist.getUTCFullYear()}-Q${Math.floor(ist.getUTCMonth() / 3) + 1}`;
}

export function npsOf(scores: readonly number[]): { nps: number | null; promoters: number; passives: number; detractors: number } {
  const promoters = scores.filter((s) => s >= 9).length;
  const detractors = scores.filter((s) => s <= 6).length;
  const passives = scores.length - promoters - detractors;
  return { nps: scores.length ? Math.round(((promoters - detractors) / scores.length) * 100) : null, promoters, passives, detractors };
}

export class MyNps {
  @ApiProperty({ description: 'Whether to ask now: eligible, and not yet answered or dismissed this quarter.' }) ask!: boolean;
  @ApiProperty({ example: '2026-Q4' }) quarter!: string;
}

export class AnswerNps {
  @ApiProperty({ enum: APPS }) @IsIn(APPS) app!: App;
  @ApiPropertyOptional({ minimum: 0, maximum: 10, description: 'Left out: "not now", and not asked again this quarter.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  score?: number;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) comment?: string;
  @ApiPropertyOptional({ description: 'May the platform call about this answer? Shares your name and phone with the platform.' })
  @IsOptional()
  @IsBoolean()
  mayContact?: boolean;
}

export class NpsFigure {
  @ApiProperty({ nullable: true, type: Number, description: '-100 to 100; null with no answers.' }) nps!: number | null;
  @ApiProperty() responses!: number;
  @ApiProperty() promoters!: number;
  @ApiProperty() passives!: number;
  @ApiProperty() detractors!: number;
}

export class NpsQuarter extends NpsFigure {
  @ApiProperty({ example: '2026-Q4' }) quarter!: string;
}

export class NpsSchool {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ type: NpsFigure }) all!: NpsFigure;
  @ApiProperty({ type: NpsFigure }) staff!: NpsFigure;
  @ApiProperty({ type: NpsFigure }) parents!: NpsFigure;
  @ApiProperty({ format: 'date-time' }) lastAt!: string;
}

export class NpsAnswer {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ enum: ['staff', 'parent'] }) audience!: Audience;
  @ApiProperty() score!: number;
  @ApiProperty() comment!: string;
  @ApiProperty({ nullable: true, type: String, description: 'Only when they agreed to be contacted.' }) contactName!: string | null;
  @ApiProperty({ nullable: true, type: String }) contactPhone!: string | null;
  @ApiProperty({ format: 'date-time' }) at!: string;
}

export class NpsOverview {
  @ApiProperty({ format: 'date-time' }) since!: string;
  @ApiProperty({ type: NpsFigure }) all!: NpsFigure;
  @ApiProperty({ type: NpsFigure }) staff!: NpsFigure;
  @ApiProperty({ type: NpsFigure }) parents!: NpsFigure;
  @ApiProperty({ type: [NpsQuarter], description: 'Oldest first.' }) trend!: NpsQuarter[];
  @ApiProperty({ type: [NpsSchool], description: 'Lowest NPS first.' }) schools!: NpsSchool[];
  @ApiProperty({ type: [NpsAnswer], description: 'Scores 0 to 6, newest first: who to call.' }) detractors!: NpsAnswer[];
  @ApiProperty({ type: [NpsAnswer], description: 'Answers with a comment, newest first, at most 50.' }) comments!: NpsAnswer[];
}

interface Row {
  id: string;
  tenant_id: string;
  school: string;
  audience: Audience;
  quarter: string;
  score: number;
  comment: string;
  contact_name: string | null;
  contact_phone: string | null;
  created_at: Date;
}

/** The overview from the platform's rows. Pure. */
export function overviewOf(rows: readonly Row[], since: Date): NpsOverview {
  const fig = (xs: readonly Row[]) => ({ ...npsOf(xs.map((r) => r.score)), responses: xs.length });
  const answer = (r: Row): NpsAnswer => ({
    id: r.id,
    schoolId: r.tenant_id,
    schoolName: r.school,
    audience: r.audience,
    score: r.score,
    comment: r.comment,
    contactName: r.contact_name,
    contactPhone: r.contact_phone,
    at: r.created_at.toISOString(),
  });
  const quarters = [...new Set(rows.map((r) => r.quarter))].sort();
  const bySchool = new Map<string, Row[]>();
  for (const r of rows) bySchool.set(r.tenant_id, [...(bySchool.get(r.tenant_id) ?? []), r]);
  const newest = [...rows].sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
  return {
    since: since.toISOString(),
    all: fig(rows),
    staff: fig(rows.filter((r) => r.audience === 'staff')),
    parents: fig(rows.filter((r) => r.audience === 'parent')),
    trend: quarters.map((quarter) => ({ quarter, ...fig(rows.filter((r) => r.quarter === quarter)) })),
    schools: [...bySchool.values()]
      .map((xs) => ({
        schoolId: xs[0]!.tenant_id,
        schoolName: xs[0]!.school,
        all: fig(xs),
        staff: fig(xs.filter((r) => r.audience === 'staff')),
        parents: fig(xs.filter((r) => r.audience === 'parent')),
        lastAt: xs.reduce((m, r) => (r.created_at > m ? r.created_at : m), xs[0]!.created_at).toISOString(),
      }))
      .sort((a, b) => (a.all.nps ?? 0) - (b.all.nps ?? 0) || a.schoolName.localeCompare(b.schoolName)),
    detractors: newest.filter((r) => r.score <= 6).map(answer),
    comments: newest.filter((r) => r.comment.trim()).slice(0, 50).map(answer),
  };
}

@Injectable()
export class NpsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
  ) {}

  private who() {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
    return context as typeof context & { userId: string };
  }

  private async eligible(client: PoolClient, app: App, tenantId: string, userId: string): Promise<boolean> {
    if (app === 'parent') {
      const { rowCount } = await client.query('SELECT 1 FROM student_guardian WHERE user_id = $1 LIMIT 1', [userId]);
      return (rowCount ?? 0) > 0;
    }
    return this.permissions.isAllowed({ tenantId, userId, module: 'support', level: 'W' });
  }

  async mine(app: App, now = new Date()): Promise<MyNps> {
    const who = this.who();
    const quarter = quarterOf(now);
    if (who.impersonatedBy) return { ask: false, quarter };
    const ask = await this.db.withCurrentTenant(async (client) => {
      if (!(await this.eligible(client, app, who.tenantId, who.userId))) return false;
      const { rowCount } = await client.query('SELECT 1 FROM nps_response WHERE user_id = $1 AND quarter = $2', [who.userId, quarter]);
      return (rowCount ?? 0) === 0;
    });
    return { ask, quarter };
  }

  async answer(body: AnswerNps, now = new Date()): Promise<MyNps> {
    const who = this.who();
    if (who.impersonatedBy) throw new ForbiddenException('Not from inside a support session.');
    const quarter = quarterOf(now);
    const dismissed = body.score === undefined;
    if (dismissed && (body.comment?.trim() || body.mayContact)) throw new BadRequestException('A comment or a call needs a score.');
    await this.db.mutate(async (client, audit) => {
      if (!(await this.eligible(client, body.app, who.tenantId, who.userId))) throw new ForbiddenException('Not asked here.');
      const me = (await client.query<{ full_name: string; phone: string | null }>('SELECT full_name, phone FROM app_user WHERE id = $1', [who.userId])).rows[0];
      const contact = !dismissed && body.mayContact === true;
      const { rowCount } = await client.query(
        `INSERT INTO nps_response (tenant_id, user_id, audience, quarter, score, comment, may_contact, contact_name, contact_phone)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT ON CONSTRAINT nps_response_once_a_quarter DO NOTHING`,
        [
          who.userId,
          body.app === 'parent' ? 'parent' : 'staff',
          quarter,
          dismissed ? null : body.score,
          dismissed ? '' : (body.comment?.trim() ?? ''),
          contact,
          contact ? (me?.full_name ?? 'Unnamed') : null,
          contact ? (me?.phone ?? null) : null,
        ],
      );
      if (!rowCount) throw new ConflictException('Already answered this quarter.');
      audit({
        action: dismissed ? 'nps.dismissed' : 'nps.answered',
        entityType: 'nps_response',
        summary: dismissed ? `Not now to the ${quarter} survey` : `Answered the ${quarter} survey: ${body.score} of 10${contact ? ', may be contacted' : ''}`,
        after: { quarter, audience: body.app === 'parent' ? 'parent' : 'staff', score: body.score ?? null, mayContact: contact },
      });
    });
    return { ask: false, quarter };
  }

  async overview(months = 12, now = new Date()): Promise<NpsOverview> {
    const since = new Date(now.getTime() - months * 30.4 * 86_400_000);
    const rows = await this.db.withCurrentTenant(
      async (client) => (await client.query<Row>('SELECT * FROM app_platform_nps($1)', [since])).rows,
    );
    return overviewOf(rows, since);
  }
}

@ApiTags('me')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'me/nps', version: '1' })
export class MyNpsController {
  constructor(private readonly nps: NpsService) {}

  @Get()
  @ApiOperation({ operationId: 'getMyNps', summary: 'Whether to ask this person the quarter’s recommend-us question in this app' })
  @ApiQuery({ name: 'app', enum: APPS })
  @ApiOkResponse({ type: MyNps })
  mine(@Query('app') app: string): Promise<MyNps> {
    if (!(APPS as readonly string[]).includes(app)) throw new BadRequestException('app is console or parent.');
    return this.nps.mine(app as App);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'answerMyNps',
    summary: 'Answer 0 to 10 with an optional comment, or "not now" with no score. Once a quarter. Audited.',
  })
  @ApiOkResponse({ type: MyNps })
  @ApiForbiddenResponse({ description: 'Not someone this app asks, or inside a support session.' })
  @ApiConflictResponse({ description: 'Already answered or dismissed this quarter.' })
  answer(@Body() body: AnswerNps): Promise<MyNps> {
    return this.nps.answer(body);
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/nps', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformNpsController {
  constructor(private readonly nps: NpsService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getNpsOverview',
    summary: 'NPS across schools: overall, principals and parents, the trend by quarter, per school, detractors to call and comments',
    description: 'A parent or principal is named only where they agreed to be contacted.',
  })
  @ApiQuery({ name: 'months', required: false, type: Number })
  @ApiOkResponse({ type: NpsOverview })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  overview(@Query('months') months?: string): Promise<NpsOverview> {
    const m = months === undefined ? 12 : Number(months);
    if (!Number.isInteger(m) || m < 1 || m > 36) throw new BadRequestException('months is 1 to 36.');
    return this.nps.overview(m);
  }
}
