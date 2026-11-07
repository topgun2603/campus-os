import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { RequirePermission } from '../authz/permission.decorator';
import { ScopeService } from '../authz/scope.service';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';

/**
 * A parent's DPDP requests about their child's data (owner, 2026-11-01,
 * S4-PLT-20; migration 0219). The parent asks for a summary of what is held,
 * a correction, or erasure; the school, holding consent W, answers within
 * thirty days; the platform sees every school's queue and what is overdue.
 */
export const KINDS = ['access', 'correct', 'erase'] as const;
export const OUTCOMES = ['in_progress', 'done', 'refused'] as const;

export class DataRequest {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() studentName!: string;
  @ApiProperty({ enum: KINDS }) kind!: (typeof KINDS)[number];
  @ApiProperty() details!: string;
  @ApiProperty() requestedBy!: string;
  @ApiProperty({ enum: ['open', 'in_progress', 'done', 'refused'] }) status!: 'open' | 'in_progress' | 'done' | 'refused';
  @ApiProperty({ format: 'date-time' }) dueAt!: string;
  @ApiProperty() overdue!: boolean;
  @ApiProperty({ nullable: true, type: String }) answer!: string | null;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) resolvedAt!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class PlatformDataRequest extends DataRequest {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
}

export class MakeDataRequest {
  @ApiProperty({ format: 'uuid' }) @IsUUID() studentId!: string;
  @ApiProperty({ enum: KINDS }) @IsIn(KINDS) kind!: (typeof KINDS)[number];
  @ApiPropertyOptional({ description: 'What to correct, or anything the school should know.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

export class AnswerDataRequest {
  @ApiProperty({ enum: OUTCOMES }) @IsIn(OUTCOMES) status!: (typeof OUTCOMES)[number];
  @ApiPropertyOptional({ description: 'What was done, or why not. Required to close.' })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  answer?: string;
}

interface Row {
  id: string;
  student_id: string;
  student_name: string;
  kind: DataRequest['kind'];
  details: string;
  requested_by_label: string;
  status: DataRequest['status'];
  due_at: Date;
  answer: string | null;
  resolved_at: Date | null;
  created_at: Date;
}

const SELECT = `SELECT r.id, r.student_id, s.full_name AS student_name, r.kind, r.details, r.requested_by_label, r.status,
                       r.due_at, r.answer, r.resolved_at, r.created_at
                  FROM data_request r JOIN student s ON s.id = r.student_id`;

const toRequest = (r: Row): DataRequest => ({
  id: r.id,
  studentId: r.student_id,
  studentName: r.student_name,
  kind: r.kind,
  details: r.details,
  requestedBy: r.requested_by_label,
  status: r.status,
  dueAt: r.due_at.toISOString(),
  overdue: (r.status === 'open' || r.status === 'in_progress') && r.due_at.getTime() < Date.now(),
  answer: r.answer,
  resolvedAt: r.resolved_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
});

function me(): { tenantId: string; userId: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: context.userId, label: context.actorLabel ?? 'A parent' };
}

@Injectable()
export class DataRequestsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /** Consent R and W say which module, not whose rows: the children this caller reaches (S1-API-30). */
  private async reach(): Promise<{ sql: string; params: unknown[] }> {
    const { tenantId, userId } = me();
    return this.scope.studentFilter(await this.scope.studentScope(tenantId, userId), userId, 's');
  }

  /** The caller's own requests: a parent's, for their children. */
  async mine(): Promise<DataRequest[]> {
    const { userId } = me();
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(`${SELECT} WHERE r.requested_by = $1 ORDER BY r.created_at DESC`, [userId]);
      return rows.map(toRequest);
    });
  }

  async make(body: MakeDataRequest): Promise<DataRequest> {
    const caller = me();
    const id = await this.db.mutate(async (client, audit) => {
      // Only a guardian of the child may ask about the child's data.
      const { rows: guard } = await client.query<{ branch_id: string; full_name: string }>(
        `SELECT s.branch_id, s.full_name FROM student s
           JOIN student_guardian g ON g.student_id = s.id AND g.user_id = $2
          WHERE s.id = $1`,
        [body.studentId, caller.userId],
      );
      const child = guard[0];
      if (!child) throw new ForbiddenException('You can ask only about a child you are a guardian of.');
      const { rows: open } = await client.query(
        "SELECT 1 FROM data_request WHERE student_id = $1 AND kind = $2 AND status IN ('open', 'in_progress')",
        [body.studentId, body.kind],
      );
      if (open.length) throw new ConflictException('A request of this kind for this child is already open.');
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO data_request (tenant_id, branch_id, student_id, kind, details, requested_by, requested_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6) RETURNING id`,
        [child.branch_id, body.studentId, body.kind, body.details?.trim() ?? '', caller.userId, caller.label],
      );
      audit({
        action: 'data_request.made',
        entityType: 'data_request',
        entityId: rows[0]!.id,
        summary: `${caller.label} asked to ${body.kind === 'access' ? 'see' : body.kind} the data held about ${child.full_name}`,
      });
      return rows[0]!.id;
    });
    const found = (await this.mine()).find((r) => r.id === id);
    if (!found) throw new NotFoundException('The request could not be read back.');
    return found;
  }

  /** The school's queue. */
  async school(): Promise<DataRequest[]> {
    const filter = await this.reach();
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(
        `${SELECT} WHERE ${filter.sql} ORDER BY (r.status IN ('open', 'in_progress')) DESC, r.due_at`,
        filter.params,
      );
      return rows.map(toRequest);
    });
  }

  async answer(id: string, body: AnswerDataRequest): Promise<DataRequest> {
    const caller = me();
    const closing = body.status === 'done' || body.status === 'refused';
    if (closing && !body.answer?.trim()) throw new ConflictException('Say what was done, or why not, to close a request.');
    const filter = await this.reach();
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ status: string; student_name: string }>(
        `SELECT r.status, s.full_name AS student_name FROM data_request r JOIN student s ON s.id = r.student_id
          WHERE ${filter.sql} AND r.id = $${filter.params.length + 1} FOR UPDATE OF r`,
        [...filter.params, id],
      );
      const before = rows[0];
      if (!before) throw new NotFoundException('No such request.');
      if (before.status === 'done' || before.status === 'refused') throw new ConflictException('This request is already closed.');
      await client.query(
        `UPDATE data_request SET status = $2, answer = coalesce($3, answer),
                resolved_at = CASE WHEN $4 THEN now() END, resolved_by_label = CASE WHEN $4 THEN $5 END
          WHERE id = $1`,
        [id, body.status, body.answer?.trim() ?? null, closing, caller.label],
      );
      audit({
        action: `data_request.${body.status}`,
        entityType: 'data_request',
        entityId: id,
        summary: `${body.status === 'done' ? 'Answered' : body.status === 'refused' ? 'Refused' : 'Started on'} a data request about ${before.student_name}`,
        ...(body.answer ? { reason: body.answer.trim() } : {}),
        before: { status: before.status },
        after: { status: body.status },
      });
    });
    const found = (await this.school()).find((r) => r.id === id);
    if (!found) throw new NotFoundException('No such request.');
    return found;
  }

  /** Every school's queue, for the platform. */
  async platform(): Promise<PlatformDataRequest[]> {
    const schools = await this.db.withCurrentTenant(
      async (client) => (await client.query<{ id: string; name: string }>('SELECT id, name FROM app_platform_school_states()')).rows,
    );
    const out: PlatformDataRequest[] = [];
    for (const s of schools) {
      const rows = await this.db.withTenant(s.id, async (client) => (await client.query<Row>(`${SELECT} ORDER BY r.due_at`)).rows);
      for (const r of rows) out.push({ ...toRequest(r), schoolId: s.id, schoolName: s.name });
    }
    return out.sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.dueAt.localeCompare(b.dueAt));
  }
}

@ApiTags('me')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'me/data-requests', version: '1' })
export class MyDataRequestsController {
  constructor(private readonly requests: DataRequestsService) {}

  @Get()
  @ApiOperation({ operationId: 'getMyDataRequests', summary: 'Your requests about your children’s data, and the school’s answers' })
  @ApiOkResponse({ type: [DataRequest] })
  mine(): Promise<DataRequest[]> {
    return this.requests.mine();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    operationId: 'makeDataRequest',
    summary: 'Ask the school to show, correct or erase what it holds about your child (DPDP Act 2023)',
    description: 'Only a guardian of the child. The school answers within thirty days.',
  })
  @ApiCreatedResponse({ type: DataRequest })
  @ApiForbiddenResponse({ description: 'Not a guardian of that child.' })
  make(@Body() body: MakeDataRequest): Promise<DataRequest> {
    return this.requests.make(body);
  }
}

@ApiTags('consent')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'data-requests', version: '1' })
export class SchoolDataRequestsController {
  constructor(private readonly requests: DataRequestsService) {}

  @Get()
  @RequirePermission({ module: 'consent', level: 'R' })
  @ApiOperation({ operationId: 'listDataRequests', summary: 'Parents’ data requests to this school, open first, by due date' })
  @ApiOkResponse({ type: [DataRequest] })
  list(): Promise<DataRequest[]> {
    return this.requests.school();
  }

  @Post(':id/answer')
  @RequirePermission({ module: 'consent', level: 'W' })
  @ApiOperation({ operationId: 'answerDataRequest', summary: 'Start on a request, or close it as done or refused with what was done or why not' })
  @ApiOkResponse({ type: DataRequest })
  answer(@Param('id', ParseUUIDPipe) id: string, @Body() body: AnswerDataRequest): Promise<DataRequest> {
    return this.requests.answer(id, body);
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/data-requests', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformDataRequestsController {
  constructor(private readonly requests: DataRequestsService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listPlatformDataRequests', summary: 'Every school’s data requests, overdue first' })
  @ApiOkResponse({ type: [PlatformDataRequest] })
  list(): Promise<PlatformDataRequest[]> {
    return this.requests.platform();
  }
}
