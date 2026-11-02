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
  Patch,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';
import { BOARDS, type Board } from './schools.dto';

/**
 * The sales pipeline (owner, 2026-11-02, S4-PLT-37).
 *
 * A lead is a school we are trying to sign. It moves enquiry, demo booked,
 * demo done, trial (a real school opened for it, S4-PLT-10), then won or lost
 * with a reason - and always carries the next step, its date and the operator
 * who owns it, because a lead with no next step is a lead nobody is working.
 *
 * Every move is appended to platform_lead_stage, and the figures are read
 * from those moves: how many leads reached each stage (conversion) and how
 * long they sat in each one before moving (time in stage). The platform's
 * only: forced RLS on the platform tenant, behind platform_tenants.
 */
export const STAGES = ['enquiry', 'demo_booked', 'demo_done', 'trial', 'won', 'lost'] as const;
export type Stage = (typeof STAGES)[number];
export const SOURCES = ['website', 'referral', 'event', 'call', 'partner', 'other'] as const;
export type Source = (typeof SOURCES)[number];
export const LOST_REASONS = ['price', 'timing', 'competitor', 'no_response', 'not_a_fit', 'other'] as const;
export type LostReason = (typeof LOST_REASONS)[number];
/** The stages a lead passes through on the way to won, in order. */
const LADDER: readonly Stage[] = ['enquiry', 'demo_booked', 'demo_done', 'trial', 'won'];

const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;
const istDate = (d: Date) => new Date(d.getTime() + IST).toISOString().slice(0, 10);

export class LeadMove {
  @ApiProperty({ enum: STAGES, nullable: true, type: String }) from!: Stage | null;
  @ApiProperty({ enum: STAGES }) to!: Stage;
  @ApiProperty() note!: string;
  @ApiProperty() by!: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
}

export class Lead {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty() city!: string;
  @ApiProperty({ nullable: true, enum: BOARDS, type: String }) board!: Board | null;
  @ApiProperty({ nullable: true, type: Number }) students!: number | null;
  @ApiProperty() contactName!: string;
  @ApiProperty() contactPhone!: string;
  @ApiProperty() contactEmail!: string;
  @ApiProperty({ enum: SOURCES }) source!: Source;
  @ApiProperty({ enum: STAGES }) stage!: Stage;
  @ApiProperty({ format: 'date-time' }) stageSince!: string;
  @ApiProperty({ description: 'Whole days in the current stage.' }) daysInStage!: number;
  @ApiProperty({ nullable: true, enum: LOST_REASONS, type: String }) lostReason!: LostReason | null;
  @ApiProperty() lostNote!: string;
  @ApiProperty() nextStep!: string;
  @ApiProperty({ nullable: true, type: String, format: 'date' }) nextStepOn!: string | null;
  @ApiProperty({ description: 'An open lead whose next step is dated before today, or has none.' }) stale!: boolean;
  @ApiProperty({ nullable: true, type: String, format: 'uuid' }) ownerId!: string | null;
  @ApiProperty({ nullable: true, type: String }) ownerName!: string | null;
  @ApiProperty({ nullable: true, type: String, format: 'uuid', description: 'The school opened for its trial.' }) schoolId!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: [LeadMove], description: 'Oldest first.' }) moves!: LeadMove[];
}

export class LeadStageCount {
  @ApiProperty({ enum: STAGES }) stage!: Stage;
  @ApiProperty() leads!: number;
  @ApiProperty({ description: 'Students across those leads, where known.' }) students!: number;
}

export class LeadConversion {
  @ApiProperty({ enum: LADDER }) stage!: Stage;
  @ApiProperty({ description: 'Leads that ever reached this stage.' }) reached!: number;
  @ApiProperty({ description: 'reached over every lead, 0 to 1.' }) rate!: number;
}

export class LeadStageTime {
  @ApiProperty({ enum: STAGES }) stage!: Stage;
  @ApiProperty({ nullable: true, type: Number, description: 'Median whole days a lead spent here before moving on; null with no move yet.' })
  medianDays!: number | null;
  @ApiProperty() samples!: number;
}

export class LeadOwner {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
}

export class LeadPipeline {
  @ApiProperty({ type: [LeadStageCount] }) stages!: LeadStageCount[];
  @ApiProperty({ type: [LeadConversion] }) conversion!: LeadConversion[];
  @ApiProperty({ nullable: true, type: Number, description: 'Won over won and lost, 0 to 1; null before anything closed.' })
  winRate!: number | null;
  @ApiProperty({ type: [LeadStageTime] }) timeInStage!: LeadStageTime[];
  @ApiProperty({ description: 'Open leads with no next step, or one dated before today.' }) stale!: number;
  @ApiProperty({ type: [LeadOwner], description: 'Who a lead can be given to: the platform team.' }) owners!: LeadOwner[];
  @ApiProperty({ type: [Lead], description: 'Next step soonest first; closed leads last.' }) items!: Lead[];
}

const PHONE = /^\+?[0-9 -]{6,20}$/;

export class LeadDetails {
  @ApiProperty({ minLength: 2, maxLength: 160 }) @IsString() @MinLength(2) @MaxLength(160) schoolName!: string;
  @ApiPropertyOptional({ maxLength: 80 }) @IsOptional() @IsString() @MaxLength(80) city?: string;
  @ApiPropertyOptional({ enum: BOARDS }) @IsOptional() @IsIn(BOARDS) board?: Board;
  @ApiPropertyOptional({ minimum: 0, maximum: 100000 }) @IsOptional() @IsInt() @Min(0) @Max(100000) students?: number;
  @ApiPropertyOptional({ maxLength: 120 }) @IsOptional() @IsString() @MaxLength(120) contactName?: string;
  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @ValidateIf((_, v) => v !== '')
  @Matches(PHONE, { message: 'contactPhone is a phone number.' })
  contactPhone?: string;
  @ApiPropertyOptional({ maxLength: 200 }) @IsOptional() @ValidateIf((_, v) => v !== '') @IsEmail() @MaxLength(200) contactEmail?: string;
  @ApiProperty({ enum: SOURCES }) @IsIn(SOURCES) source!: Source;
  @ApiPropertyOptional({ maxLength: 300 }) @IsOptional() @IsString() @MaxLength(300) nextStep?: string;
  @ApiPropertyOptional({ format: 'date', nullable: true, type: String })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'nextStepOn is a day, as 2026-11-02.' })
  nextStepOn?: string | null;
  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String, description: 'A member of the platform team.' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  ownerId?: string | null;
}

export class MoveLead {
  @ApiProperty({ enum: STAGES }) @IsIn(STAGES) stage!: Stage;
  @ApiPropertyOptional({ format: 'uuid', description: 'Required for trial: the school opened for it.' })
  @IsOptional()
  @IsUUID()
  schoolId?: string;
  @ApiPropertyOptional({ enum: LOST_REASONS, description: 'Required for lost.' }) @IsOptional() @IsIn(LOST_REASONS) lostReason?: LostReason;
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** next_step_on as text: a day, not a midnight in the server's zone. */
const COLUMNS = `id, school_name, city, board, students, contact_name, contact_phone, contact_email, source, stage, stage_since,
  lost_reason, lost_note, next_step, next_step_on::text AS next_step_on, owner_user_id, owner_name, school_id, created_at`;

interface LeadRow {
  id: string;
  school_name: string;
  city: string;
  board: Board | null;
  students: number | null;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  source: Source;
  stage: Stage;
  stage_since: Date;
  lost_reason: LostReason | null;
  lost_note: string;
  next_step: string;
  next_step_on: string | null;
  owner_user_id: string | null;
  owner_name: string | null;
  school_id: string | null;
  created_at: Date;
}

interface MoveRow {
  lead_id: string;
  from_stage: Stage | null;
  to_stage: Stage;
  note: string;
  by_label: string;
  at: Date;
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
};

/**
 * The figures, from the moves alone. A lead reached a stage if any move took
 * it there - or past it on the ladder, so a lead entered straight at trial
 * counts as having been demoed. Time in a stage is from the move into it to
 * the next move out, closed intervals only: a lead still sitting there has
 * not finished being in it.
 */
export function figures(
  leads: readonly { id: string; stage: Stage }[],
  moves: readonly { leadId: string; to: Stage; at: Date }[],
): { conversion: LeadConversion[]; winRate: number | null; timeInStage: LeadStageTime[] } {
  const byLead = new Map<string, { to: Stage; at: Date }[]>();
  for (const m of moves) byLead.set(m.leadId, [...(byLead.get(m.leadId) ?? []), m]);
  const reached = new Map<Stage, number>(LADDER.map((s) => [s, 0]));
  const spans = new Map<Stage, number[]>(STAGES.map((s) => [s, []]));
  for (const lead of leads) {
    const mine = (byLead.get(lead.id) ?? []).sort((a, b) => a.at.getTime() - b.at.getTime());
    const top = Math.max(...[lead.stage, ...mine.map((m) => m.to)].map((s) => LADDER.indexOf(s)));
    for (let i = 0; i <= top; i += 1) reached.set(LADDER[i]!, reached.get(LADDER[i]!)! + 1);
    for (let i = 0; i + 1 < mine.length; i += 1) {
      spans.get(mine[i]!.to)!.push(Math.floor((mine[i + 1]!.at.getTime() - mine[i]!.at.getTime()) / DAY));
    }
  }
  const won = leads.filter((l) => l.stage === 'won').length;
  const lost = leads.filter((l) => l.stage === 'lost').length;
  return {
    conversion: LADDER.map((stage) => ({
      stage,
      reached: reached.get(stage)!,
      rate: leads.length ? reached.get(stage)! / leads.length : 0,
    })),
    winRate: won + lost ? won / (won + lost) : null,
    timeInStage: STAGES.filter((s) => s !== 'won' && s !== 'lost').map((stage) => ({
      stage,
      medianDays: median(spans.get(stage)!),
      samples: spans.get(stage)!.length,
    })),
  };
}

/** An open lead is stale with no next step, or one dated before today in India. */
export function isStale(stage: Stage, nextStepOn: string | null, today: string): boolean {
  if (stage === 'won' || stage === 'lost') return false;
  return !nextStepOn || nextStepOn < today;
}

function caller(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.actorLabel ?? 'The platform';
}


const STAGE_WORDS: Record<Stage, string> = {
  enquiry: 'enquiry',
  demo_booked: 'demo booked',
  demo_done: 'demo done',
  trial: 'trial',
  won: 'won',
  lost: 'lost',
};

@Injectable()
export class SalesService {
  constructor(private readonly db: DatabaseService) {}

  async pipeline(now: Date = new Date()): Promise<LeadPipeline> {
    const today = istDate(now);
    const { leads, moves, owners } = await this.db.withCurrentTenant(async (client) => ({
      leads: (await client.query<LeadRow>(`SELECT ${COLUMNS} FROM platform_lead ORDER BY created_at`)).rows,
      moves: (await client.query<MoveRow>('SELECT lead_id, from_stage, to_stage, note, by_label, at FROM platform_lead_stage ORDER BY at, id')).rows,
      owners: await this.owners(client),
    }));
    const movesOf = new Map<string, MoveRow[]>();
    for (const m of moves) movesOf.set(m.lead_id, [...(movesOf.get(m.lead_id) ?? []), m]);

    const items = leads.map((r) => toLead(r, movesOf.get(r.id) ?? [], now, today));
    const open = (l: Lead) => l.stage !== 'won' && l.stage !== 'lost';
    items.sort(
      (a, b) =>
        Number(open(b)) - Number(open(a)) ||
        (a.nextStepOn ?? '9999').localeCompare(b.nextStepOn ?? '9999') ||
        b.createdAt.localeCompare(a.createdAt),
    );
    const { conversion, winRate, timeInStage } = figures(
      items,
      moves.map((m) => ({ leadId: m.lead_id, to: m.to_stage, at: m.at })),
    );
    return {
      stages: STAGES.map((stage) => {
        const here = items.filter((l) => l.stage === stage);
        return { stage, leads: here.length, students: here.reduce((n, l) => n + (l.students ?? 0), 0) };
      }),
      conversion,
      winRate,
      timeInStage,
      stale: items.filter((l) => l.stale).length,
      owners,
      items,
    };
  }

  private async owners(client: PoolClient): Promise<LeadOwner[]> {
    const { rows } = await client.query<{ id: string; full_name: string }>(
      "SELECT id, full_name FROM app_user WHERE status = 'active' ORDER BY full_name, id",
    );
    return rows.map((r) => ({ id: r.id, name: r.full_name }));
  }

  private async ownerName(client: PoolClient, ownerId: string | null | undefined): Promise<string | null> {
    if (!ownerId) return null;
    const found = (await this.owners(client)).find((o) => o.id === ownerId);
    if (!found) throw new BadRequestException('The owner is not on the platform team.');
    return found.name;
  }

  private async one(id: string): Promise<Lead> {
    const found = (await this.pipeline()).items.find((l) => l.id === id);
    if (!found) throw new NotFoundException('No such lead.');
    return found;
  }

  async create(body: LeadDetails): Promise<Lead> {
    const label = caller();
    const id = await this.db.mutate(async (client, audit) => {
      const owner = await this.ownerName(client, body.ownerId);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO platform_lead (tenant_id, branch_id, school_name, city, board, students, contact_name, contact_phone,
                                    contact_email, source, next_step, next_step_on, owner_user_id, owner_name, created_by)
         SELECT app_current_tenant_id(), b.id, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
           FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1
         RETURNING id`,
        [
          body.schoolName.trim(),
          body.city?.trim() ?? '',
          body.board ?? null,
          body.students ?? null,
          body.contactName?.trim() ?? '',
          body.contactPhone?.trim() ?? '',
          body.contactEmail?.trim().toLowerCase() ?? '',
          body.source,
          body.nextStep?.trim() ?? '',
          body.nextStepOn ?? null,
          owner ? body.ownerId : null,
          owner,
          label,
        ],
      );
      const id = rows[0]!.id;
      await client.query(
        `INSERT INTO platform_lead_stage (tenant_id, branch_id, lead_id, from_stage, to_stage, by_label)
         SELECT tenant_id, branch_id, id, NULL, 'enquiry', $2 FROM platform_lead WHERE id = $1`,
        [id, label],
      );
      audit({
        action: 'lead.created',
        entityType: 'platform_lead',
        entityId: id,
        summary: `New lead: ${body.schoolName.trim()}${body.city?.trim() ? `, ${body.city.trim()}` : ''} (${body.source})`,
        after: { ...body, ownerName: owner },
      });
      return id;
    });
    return this.one(id);
  }

  async update(id: string, body: LeadDetails): Promise<Lead> {
    caller();
    await this.db.mutate(async (client, audit) => {
      const before = (await client.query<LeadRow>(`SELECT ${COLUMNS} FROM platform_lead WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!before) throw new NotFoundException('No such lead.');
      const owner = body.ownerId === undefined ? before.owner_name : await this.ownerName(client, body.ownerId);
      const ownerId = body.ownerId === undefined ? before.owner_user_id : owner ? body.ownerId : null;
      await client.query(
        `UPDATE platform_lead SET school_name = $2, city = $3, board = $4, students = $5, contact_name = $6, contact_phone = $7,
                contact_email = $8, source = $9, next_step = $10, next_step_on = $11, owner_user_id = $12, owner_name = $13,
                updated_at = now()
          WHERE id = $1`,
        [
          id,
          body.schoolName.trim(),
          body.city?.trim() ?? before.city,
          body.board === undefined ? before.board : body.board,
          body.students === undefined ? before.students : body.students,
          body.contactName?.trim() ?? before.contact_name,
          body.contactPhone?.trim() ?? before.contact_phone,
          body.contactEmail?.trim().toLowerCase() ?? before.contact_email,
          body.source,
          body.nextStep?.trim() ?? before.next_step,
          body.nextStepOn === undefined ? before.next_step_on : body.nextStepOn,
          ownerId,
          owner,
        ],
      );
      audit({
        action: 'lead.updated',
        entityType: 'platform_lead',
        entityId: id,
        summary: `Lead ${body.schoolName.trim()}: details, next step or owner changed`,
        before: {
          schoolName: before.school_name,
          nextStep: before.next_step,
          nextStepOn: before.next_step_on,
          ownerName: before.owner_name,
        },
        after: { ...body, ownerName: owner },
      });
    });
    return this.one(id);
  }

  async move(id: string, body: MoveLead): Promise<Lead> {
    const label = caller();
    if (body.stage === 'lost' && !body.lostReason) throw new BadRequestException('A lost lead needs a reason.');
    if (body.stage === 'trial' && !body.schoolId) throw new BadRequestException('A trial is a school: open it first, then move the lead with its id.');
    await this.db.mutate(async (client, audit) => {
      const before = (await client.query<LeadRow>(`SELECT ${COLUMNS} FROM platform_lead WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!before) throw new NotFoundException('No such lead.');
      if (before.stage === body.stage) throw new BadRequestException(`The lead is already at ${STAGE_WORDS[body.stage]}.`);
      let schoolId = before.school_id;
      if (body.stage === 'trial') {
        const { rows } = await client.query<{ id: string }>('SELECT id FROM app_platform_school_roster() WHERE id = $1', [body.schoolId]);
        if (!rows[0]) throw new BadRequestException('There is no such school.');
        schoolId = body.schoolId!;
      }
      const note = body.note?.trim() ?? '';
      await client.query(
        `UPDATE platform_lead SET stage = $2, stage_since = now(), lost_reason = $3, lost_note = $4, school_id = $5, updated_at = now()
          WHERE id = $1`,
        [id, body.stage, body.stage === 'lost' ? body.lostReason : null, body.stage === 'lost' ? note : '', schoolId],
      );
      await client.query(
        `INSERT INTO platform_lead_stage (tenant_id, branch_id, lead_id, from_stage, to_stage, note, by_label)
         SELECT tenant_id, branch_id, id, $2, $3, $4, $5 FROM platform_lead WHERE id = $1`,
        [id, before.stage, body.stage, note, label],
      );
      audit({
        action: 'lead.moved',
        entityType: 'platform_lead',
        entityId: id,
        summary: `${before.school_name}: ${STAGE_WORDS[before.stage]} to ${STAGE_WORDS[body.stage]}${
          body.stage === 'lost' ? ` (${body.lostReason!.replace('_', ' ')})` : ''
        }${note ? ` - ${note}` : ''}`,
        before: { stage: before.stage },
        after: { stage: body.stage, schoolId, lostReason: body.lostReason ?? null, note },
      });
    });
    return this.one(id);
  }
}

function toLead(r: LeadRow, moves: MoveRow[], now: Date, today: string): Lead {
  const nextStepOn = r.next_step_on;
  return {
    id: r.id,
    schoolName: r.school_name,
    city: r.city,
    board: r.board,
    students: r.students,
    contactName: r.contact_name,
    contactPhone: r.contact_phone,
    contactEmail: r.contact_email,
    source: r.source,
    stage: r.stage,
    stageSince: r.stage_since.toISOString(),
    daysInStage: Math.max(0, Math.floor((now.getTime() - r.stage_since.getTime()) / DAY)),
    lostReason: r.lost_reason,
    lostNote: r.lost_note,
    nextStep: r.next_step,
    nextStepOn,
    stale: isStale(r.stage, nextStepOn, today),
    ownerId: r.owner_user_id,
    ownerName: r.owner_name,
    schoolId: r.school_id,
    createdAt: r.created_at.toISOString(),
    moves: moves.map((m) => ({ from: m.from_stage, to: m.to_stage, note: m.note, by: m.by_label, at: m.at.toISOString() })),
  };
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/leads', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getSalesPipeline',
    summary: 'Every lead with its stage, next step and owner; counts by stage, conversion and time in stage',
  })
  @ApiOkResponse({ type: LeadPipeline })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  pipeline(): Promise<LeadPipeline> {
    return this.sales.pipeline();
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'createLead', summary: 'Add a lead at enquiry. Audited.' })
  @ApiOkResponse({ type: Lead })
  @ApiBadRequestResponse({ description: 'A field out of range, or an owner not on the platform team.' })
  create(@Body() body: LeadDetails): Promise<Lead> {
    return this.sales.create(body);
  }

  @Patch(':id')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'updateLead', summary: "Change a lead's details, next step or owner. Audited." })
  @ApiOkResponse({ type: Lead })
  @ApiNotFoundResponse({ description: 'No such lead.' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: LeadDetails): Promise<Lead> {
    return this.sales.update(id, body);
  }

  @Post(':id/stage')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'moveLead',
    summary: 'Move a lead to another stage. Trial names the school opened for it; lost needs a reason. Audited.',
  })
  @ApiOkResponse({ type: Lead })
  @ApiBadRequestResponse({ description: 'Lost without a reason, trial without a school, or the stage it is already at.' })
  @ApiNotFoundResponse({ description: 'No such lead.' })
  move(@Param('id', ParseUUIDPipe) id: string, @Body() body: MoveLead): Promise<Lead> {
    return this.sales.move(id, body);
  }
}
