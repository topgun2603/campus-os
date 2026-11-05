import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';

/**
 * Restoring one school: the two operators, and the rehearsals (S4-PLT-45).
 *
 * This API never touches a restored copy or a school's rows. It holds the
 * decision. One operator asks; the tool (scripts/restore-school) attaches a dry
 * run; a different operator approves that exact run, saying so out loud if money
 * moves; only then will the tool commit. The tool checks all of it again itself,
 * and the database refuses the same person twice.
 *
 * A quarter is how often a rehearsal is due. A throwaway database proves the
 * tool; only a real point-in-time restore proves recovery, and the board keeps
 * the two apart so that the first cannot be read as the second.
 */
export const REHEARSAL_DUE_DAYS = 92;
const KINDS = ['throwaway_postgres', 'rds_point_in_time'] as const;
const OUTCOMES = ['passed', 'failed'] as const;
const STATUSES = ['requested', 'planned', 'approved', 'rejected', 'completed', 'failed'] as const;
type Status = (typeof STATUSES)[number];

export class RestorePlanTable {
  @ApiProperty() table!: string;
  @ApiProperty({ enum: ['rewind', 'money', 'append', 'clear'] }) treatment!: string;
  @ApiProperty() insert!: number;
  @ApiProperty() update!: number;
  @ApiProperty() delete!: number;
  @ApiProperty() same!: number;
}

export class RestorePlanTotals {
  @ApiProperty() insert!: number;
  @ApiProperty() update!: number;
  @ApiProperty() delete!: number;
  @ApiProperty() same!: number;
}

export class RestorePlanView {
  @ApiProperty({ type: [RestorePlanTable], description: 'Tables with a change. Every table was compared.' }) tables!: RestorePlanTable[];
  @ApiProperty({ type: RestorePlanTotals }) totals!: RestorePlanTotals;
  @ApiProperty() tablesChecked!: number;
  @ApiProperty() rowsCompared!: number;
  @ApiProperty() fingerprint!: string;
}

export class RestoreRequest {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ format: 'date-time' }) restorePoint!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ enum: STATUSES }) status!: Status;
  @ApiProperty() requestedBy!: string;
  @ApiProperty({ description: 'Whether the person asking is the one who asked: they may not approve it.' }) mine!: boolean;
  @ApiProperty({ nullable: true, type: String }) approvedBy!: string | null;
  @ApiProperty({ nullable: true, type: RestorePlanView }) plan!: RestorePlanView | null;
  @ApiProperty({ description: 'Rows recording money the plan removes or changes.' }) moneyChanges!: number;
  @ApiProperty() moneyAcknowledged!: boolean;
  @ApiProperty({ nullable: true, type: String }) rejectedReason!: string | null;
  @ApiProperty({ nullable: true, type: String }) failure!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) completedAt!: string | null;
}

export class RestoreRehearsal {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'date' }) rehearsedOn!: string;
  @ApiProperty({ enum: KINDS }) kind!: (typeof KINDS)[number];
  @ApiProperty({ enum: OUTCOMES }) outcome!: (typeof OUTCOMES)[number];
  @ApiProperty() sourceLabel!: string;
  @ApiProperty({ nullable: true, type: Number }) tablesChecked!: number | null;
  @ApiProperty({ nullable: true, type: Number }) rowsCompared!: number | null;
  @ApiProperty({ nullable: true, type: String }) notes!: string | null;
  @ApiProperty() recordedBy!: string;
}

export class RestoreSchoolOption {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
}

export class RestoreBoard {
  @ApiProperty({ type: [RestoreRequest], description: 'Newest first.' }) requests!: RestoreRequest[];
  @ApiProperty({ type: [RestoreRehearsal], description: 'Newest first.' }) rehearsals!: RestoreRehearsal[];
  @ApiProperty({ type: [RestoreSchoolOption] }) schools!: RestoreSchoolOption[];
  @ApiProperty({ description: 'Requests still waiting on something.' }) open!: number;
  @ApiProperty({ description: 'Waiting on a second operator.' }) awaitingApproval!: number;
  @ApiProperty({ nullable: true, type: String, format: 'date', description: 'The last passed rehearsal of any kind.' })
  lastRehearsal!: string | null;
  @ApiProperty({ nullable: true, type: String, format: 'date', description: 'The last passed real point-in-time restore. Null: recovery on RDS is unproven.' })
  lastRdsRehearsal!: string | null;
  @ApiProperty({ description: 'No passed real point-in-time restore in the last quarter.' }) rehearsalDue!: boolean;
}

export class CreateRestoreRequest {
  @ApiProperty({ format: 'uuid' }) @IsUUID() schoolId!: string;
  @ApiProperty({ format: 'date-time' }) @IsDateString() restorePoint!: string;
  @ApiProperty() @IsString() @MinLength(10) @MaxLength(2000) reason!: string;
}

export class ApproveRestoreRequest {
  @ApiProperty({ description: 'Required true when the plan removes or changes rows recording money.' })
  @IsBoolean()
  acknowledgeMoney!: boolean;
}

export class RejectRestoreRequest {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(2000) reason!: string;
}

export class RecordRehearsal {
  @ApiProperty({ format: 'date' }) @IsDateString() rehearsedOn!: string;
  @ApiProperty({ enum: KINDS }) @IsIn(KINDS) kind!: (typeof KINDS)[number];
  @ApiProperty({ enum: OUTCOMES }) @IsIn(OUTCOMES) outcome!: (typeof OUTCOMES)[number];
  @ApiProperty({ description: 'Which copy, for example the snapshot identifier.' }) @IsString() @MinLength(2) @MaxLength(200) sourceLabel!: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) tablesChecked?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) rowsCompared?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

interface RequestRow {
  id: string;
  target_tenant_id: string;
  target_name: string;
  restore_point: Date;
  reason: string;
  status: Status;
  requested_by: string;
  requested_by_label: string;
  approved_by_label: string | null;
  plan: (RestorePlanView & Record<string, unknown>) | null;
  money_changes: number | null;
  money_acknowledged: boolean;
  rejected_reason: string | null;
  failure: string | null;
  created_at: Date;
  completed_at: Date | null;
}

interface RehearsalRow {
  id: string;
  rehearsed_on: string;
  kind: (typeof KINDS)[number];
  outcome: (typeof OUTCOMES)[number];
  source_label: string;
  tables_checked: number | null;
  rows_compared: string | null;
  notes: string | null;
  recorded_by_label: string;
}

const me = () => {
  const context = currentContext();
  return { userId: context?.userId ?? '', label: context?.actorLabel ?? 'Someone' };
};

/** Whether a real restore passed in the last quarter. */
export function rehearsalDue(lastRds: string | null, today: Date): boolean {
  if (!lastRds) return true;
  return (today.getTime() - Date.parse(`${lastRds}T00:00:00Z`)) / 86_400_000 > REHEARSAL_DUE_DAYS;
}

@Injectable()
export class RestoresService {
  constructor(private readonly db: DatabaseService) {}

  private view(r: RequestRow, userId: string): RestoreRequest {
    return {
      id: r.id,
      schoolId: r.target_tenant_id,
      schoolName: r.target_name,
      restorePoint: r.restore_point.toISOString(),
      reason: r.reason,
      status: r.status,
      requestedBy: r.requested_by_label,
      mine: r.requested_by === userId,
      approvedBy: r.approved_by_label,
      plan: r.plan
        ? { tables: r.plan.tables, totals: r.plan.totals, tablesChecked: r.plan.tablesChecked, rowsCompared: r.plan.rowsCompared, fingerprint: r.plan.fingerprint }
        : null,
      moneyChanges: r.money_changes ?? 0,
      moneyAcknowledged: r.money_acknowledged,
      rejectedReason: r.rejected_reason,
      failure: r.failure,
      createdAt: r.created_at.toISOString(),
      completedAt: r.completed_at?.toISOString() ?? null,
    };
  }

  async board(now: Date = new Date()): Promise<RestoreBoard> {
    const { userId } = me();
    const [requests, rehearsals] = await this.db.withCurrentTenant(async (client) => [
      (await client.query<RequestRow>('SELECT * FROM school_restore_request ORDER BY created_at DESC LIMIT 500')).rows,
      (await client.query<RehearsalRow>(`SELECT *, rehearsed_on::text AS rehearsed_on FROM school_restore_rehearsal ORDER BY rehearsed_on DESC, created_at DESC LIMIT 500`)).rows,
    ] as const);
    const schools = await this.db.listSchools();
    const passed = rehearsals.filter((r) => r.outcome === 'passed');
    const lastRds = passed.find((r) => r.kind === 'rds_point_in_time')?.rehearsed_on ?? null;
    return {
      requests: requests.map((r) => this.view(r, userId)),
      rehearsals: rehearsals.map((r) => ({
        id: r.id,
        rehearsedOn: r.rehearsed_on,
        kind: r.kind,
        outcome: r.outcome,
        sourceLabel: r.source_label,
        tablesChecked: r.tables_checked,
        rowsCompared: r.rows_compared === null ? null : Number(r.rows_compared),
        notes: r.notes,
        recordedBy: r.recorded_by_label,
      })),
      schools: schools.map((s) => ({ id: s.id, name: s.name })),
      open: requests.filter((r) => r.status === 'requested' || r.status === 'planned' || r.status === 'approved').length,
      awaitingApproval: requests.filter((r) => r.status === 'planned').length,
      lastRehearsal: passed[0]?.rehearsed_on ?? null,
      lastRdsRehearsal: lastRds,
      rehearsalDue: rehearsalDue(lastRds, now),
    };
  }

  async request(body: CreateRestoreRequest, now: Date = new Date()): Promise<RestoreRequest> {
    const { userId, label } = me();
    const school = (await this.db.listSchools()).find((s) => s.id === body.schoolId);
    if (!school) throw new NotFoundException('No such school.');
    const point = new Date(body.restorePoint);
    if (point.getTime() >= now.getTime()) throw new BadRequestException('A restore point is in the past.');
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<RequestRow>(
        `INSERT INTO school_restore_request
           (tenant_id, target_tenant_id, target_name, restore_point, reason, requested_by, requested_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6) RETURNING *`,
        [school.id, school.name, point, body.reason.trim(), userId, label],
      );
      const row = rows[0]!;
      audit({
        action: 'school_restore.requested',
        entityType: 'school_restore_request',
        entityId: row.id,
        summary: `Restore of ${school.name} to ${point.toISOString()} asked for`,
        reason: body.reason.trim(),
        after: { schoolId: school.id, restorePoint: point.toISOString() },
      });
      return this.view(row, userId);
    });
  }

  async approve(id: string, body: ApproveRestoreRequest): Promise<RestoreRequest> {
    const { userId, label } = me();
    return this.db.mutate(async (client, audit) => {
      const row = await this.locked(client, id);
      if (row.requested_by === userId) throw new ConflictException('A second operator has to approve this. You asked for it.');
      if (row.status !== 'planned') throw new ConflictException(`This is ${row.status}. Only a request with a dry run can be approved.`);
      const money = row.money_changes ?? 0;
      if (money > 0 && !body.acknowledgeMoney) {
        throw new ConflictException(`This removes or changes ${money} rows recording money. Approving it has to say so.`);
      }
      const { rows } = await client.query<RequestRow>(
        `UPDATE school_restore_request
            SET status = 'approved', approved_by = $2, approved_by_label = $3, approved_at = now(), money_acknowledged = $4
          WHERE id = $1 RETURNING *`,
        [id, userId, label, money > 0],
      );
      audit({
        action: 'school_restore.approved',
        entityType: 'school_restore_request',
        entityId: id,
        summary: `Restore of ${row.target_name} approved`,
        after: { fingerprint: row.plan?.fingerprint, moneyChanges: money },
      });
      return this.view(rows[0]!, userId);
    });
  }

  async reject(id: string, body: RejectRestoreRequest): Promise<RestoreRequest> {
    const { userId } = me();
    return this.db.mutate(async (client, audit) => {
      const row = await this.locked(client, id);
      if (!['requested', 'planned', 'approved'].includes(row.status)) throw new ConflictException(`This is already ${row.status}.`);
      const { rows } = await client.query<RequestRow>(
        `UPDATE school_restore_request SET status = 'rejected', rejected_reason = $2 WHERE id = $1 RETURNING *`,
        [id, body.reason.trim()],
      );
      audit({
        action: 'school_restore.rejected',
        entityType: 'school_restore_request',
        entityId: id,
        summary: `Restore of ${row.target_name} rejected`,
        reason: body.reason.trim(),
      });
      return this.view(rows[0]!, userId);
    });
  }

  async rehearsal(body: RecordRehearsal, now: Date = new Date()): Promise<RestoreRehearsal> {
    const { userId, label } = me();
    if (Date.parse(`${body.rehearsedOn.slice(0, 10)}T00:00:00Z`) > now.getTime()) {
      throw new BadRequestException('A rehearsal that has not happened cannot be recorded.');
    }
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<RehearsalRow>(
        `INSERT INTO school_restore_rehearsal
           (tenant_id, rehearsed_on, kind, outcome, source_label, tables_checked, rows_compared, notes, recorded_by, recorded_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *, rehearsed_on::text AS rehearsed_on`,
        [body.rehearsedOn.slice(0, 10), body.kind, body.outcome, body.sourceLabel.trim(), body.tablesChecked ?? null, body.rowsCompared ?? null, body.notes?.trim() || null, userId, label],
      );
      const row = rows[0]!;
      audit({
        action: 'school_restore.rehearsed',
        entityType: 'school_restore_rehearsal',
        entityId: row.id,
        summary: `${body.kind} rehearsal on ${row.rehearsed_on}: ${body.outcome}`,
        after: { kind: body.kind, outcome: body.outcome, sourceLabel: body.sourceLabel.trim() },
      });
      return {
        id: row.id,
        rehearsedOn: row.rehearsed_on,
        kind: row.kind,
        outcome: row.outcome,
        sourceLabel: row.source_label,
        tablesChecked: row.tables_checked,
        rowsCompared: row.rows_compared === null ? null : Number(row.rows_compared),
        notes: row.notes,
        recordedBy: row.recorded_by_label,
      };
    });
  }

  private async locked(client: { query: <R extends object>(text: string, values: unknown[]) => Promise<{ rows: R[] }> }, id: string): Promise<RequestRow> {
    const { rows } = await client.query<RequestRow>('SELECT * FROM school_restore_request WHERE id = $1 FOR UPDATE', [id]);
    if (!rows[0]) throw new NotFoundException('No such request.');
    return rows[0];
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/restores', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class RestoresController {
  constructor(private readonly restores: RestoresService) {}

  @Get()
  @RequirePlatformPermission({ module: 'platform_restore', level: 'R' })
  @ApiOperation({ operationId: 'getRestoreBoard', summary: 'Restore requests, rehearsals, and whether a rehearsal is due' })
  @ApiOkResponse({ type: RestoreBoard })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_restore.' })
  board(): Promise<RestoreBoard> {
    return this.restores.board();
  }

  @Post()
  @RequirePlatformPermission({ module: 'platform_restore', level: 'W' })
  @ApiOperation({ operationId: 'requestRestore', summary: 'Ask for one school to be restored to a point in time' })
  @ApiCreatedResponse({ type: RestoreRequest })
  @ApiBadRequestResponse({ description: 'A restore point not in the past.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_restore W.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  request(@Body() body: CreateRestoreRequest): Promise<RestoreRequest> {
    return this.restores.request(body);
  }

  @Post('rehearsals')
  @RequirePlatformPermission({ module: 'platform_restore', level: 'W' })
  @ApiOperation({ operationId: 'recordRestoreRehearsal', summary: 'Write down a rehearsal that happened' })
  @ApiCreatedResponse({ type: RestoreRehearsal })
  @ApiBadRequestResponse({ description: 'A date in the future.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_restore W.' })
  rehearsal(@Body() body: RecordRehearsal): Promise<RestoreRehearsal> {
    return this.restores.rehearsal(body);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePlatformPermission({ module: 'platform_restore', level: 'A' })
  @ApiOperation({ operationId: 'approveRestore', summary: 'As the second operator, agree to this exact dry run' })
  @ApiOkResponse({ type: RestoreRequest })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_restore A.' })
  @ApiNotFoundResponse({ description: 'No such request.' })
  @ApiConflictResponse({ description: 'You asked for it, it has no dry run, it is past approving, or money was not acknowledged.' })
  approve(@Param('id', ParseUUIDPipe) id: string, @Body() body: ApproveRestoreRequest): Promise<RestoreRequest> {
    return this.restores.approve(id, body);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePlatformPermission({ module: 'platform_restore', level: 'A' })
  @ApiOperation({ operationId: 'rejectRestore', summary: 'Say no, and why' })
  @ApiOkResponse({ type: RestoreRequest })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_restore A.' })
  @ApiNotFoundResponse({ description: 'No such request.' })
  @ApiConflictResponse({ description: 'It has already finished.' })
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() body: RejectRestoreRequest): Promise<RestoreRequest> {
    return this.restores.reject(id, body);
  }
}
