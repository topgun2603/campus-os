import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { PoolClient } from 'pg';
import { RequirePermission } from '../authz/permission.decorator';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';

/**
 * A school's campuses (owner, 2026-11-02: "we can have multiple campus of
 * the same school, how to create that"). A campus is a branch: every record
 * a school keeps is filed against one, and the header's campus picker is the
 * list of them.
 *
 * Two seats, one set of rules. The school adds, renames and closes its own
 * campuses on its roles_audit cell (R reads, W changes) - the same cell its
 * other settings sit behind. The platform does the same from a school's page
 * while setting a school up, on platform_tenants, inside the school's own
 * transaction so the school's trail says the platform did it.
 *
 * A campus is closed, never deleted: everything filed against it stays. The
 * last open campus cannot be closed, and nor can one with children enrolled.
 */
export class Campus {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'NORTH' }) code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String }) address!: string | null;
  @ApiProperty({ nullable: true, type: String }) stateCode!: string | null;
  @ApiProperty({ enum: ['active', 'suspended', 'closed'] }) status!: 'active' | 'suspended' | 'closed';
  @ApiProperty() students!: number;
  @ApiProperty() staff!: number;
  @ApiProperty() classes!: number;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class AddCampus {
  @ApiProperty({ example: 'Mogappair Campus' }) @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @ApiPropertyOptional({ example: 'NORTH', description: 'Short code: capitals, digits and hyphens. Made from the name when left out.' })
  @IsOptional()
  @Matches(/^[A-Z0-9][A-Z0-9-]{0,15}$/, { message: 'code is 1 to 16 capitals, digits and hyphens.' })
  code?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) address?: string;
  @ApiPropertyOptional({ example: '33' }) @IsOptional() @Matches(/^\d{2}$/) stateCode?: string;
}

export class ChangeCampus {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) address?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{2}$/) stateCode?: string;
  @ApiPropertyOptional({ enum: ['active', 'closed'], description: 'Close a campus, or reopen it.' })
  @IsOptional()
  @IsIn(['active', 'closed'])
  status?: 'active' | 'closed';
}

/** A short code from a name: "Mogappair Campus" is MOGAPPAIR. */
export function codeFrom(name: string): string {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && w !== 'CAMPUS' && w !== 'BRANCH' && w !== 'SCHOOL');
  return (words[0] ?? 'CAMPUS').slice(0, 16);
}

interface Row {
  id: string;
  code: string;
  name: string;
  address: string | null;
  state_code: string | null;
  status: Campus['status'];
  created_at: Date;
  students: string;
  staff: string;
  classes: string;
}

const toCampus = (r: Row): Campus => ({
  id: r.id,
  code: r.code,
  name: r.name,
  address: r.address,
  stateCode: r.state_code,
  status: r.status,
  students: Number(r.students),
  staff: Number(r.staff),
  classes: Number(r.classes),
  createdAt: r.created_at.toISOString(),
});

async function readAll(client: PoolClient): Promise<Campus[]> {
  const { rows } = await client.query<Row>(
    `SELECT b.id, b.code, b.name, b.address, b.state_code, b.status, b.created_at,
            (SELECT count(*) FROM student s WHERE s.branch_id = b.id AND s.status = 'enrolled')::text AS students,
            (SELECT count(*) FROM staff f WHERE f.branch_id = b.id)::text AS staff,
            (SELECT count(*) FROM class c WHERE c.branch_id = b.id)::text AS classes
       FROM branch b
      ORDER BY b.status = 'closed', b.created_at, b.code`,
  );
  return rows.map(toCampus);
}

@Injectable()
export class CampusesService {
  constructor(private readonly db: DatabaseService) {}

  list(schoolId?: string): Promise<Campus[]> {
    return schoolId ? this.db.withTenant(schoolId, readAll) : this.db.withCurrentTenant(readAll);
  }

  async add(body: AddCampus, schoolId?: string): Promise<Campus> {
    const id = await this.write(schoolId, async (client, audit) => {
      // A code nobody chose is made from the name and kept unique.
      let code = body.code ?? codeFrom(body.name);
      if (!body.code) {
        const { rows } = await client.query<{ code: string }>('SELECT code FROM branch');
        const taken = new Set(rows.map((r) => r.code));
        for (let n = 2; taken.has(code); n += 1) code = `${codeFrom(body.name).slice(0, 13)}-${n}`;
      }
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO branch (tenant_id, code, name, address, state_code)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4) RETURNING id`,
        [code, body.name.trim(), body.address?.trim() || null, body.stateCode ?? null],
      );
      const made = rows[0]!.id;
      audit({
        action: 'campus.added',
        entityType: 'branch',
        entityId: made,
        summary: `Added the campus ${body.name.trim()} (${code})`,
        after: { code, name: body.name.trim() },
      });
      return made;
    }).catch((error: unknown) => {
      if ((error as { constraint?: string }).constraint === 'branch_code_unique_per_tenant') {
        throw new ConflictException('Another campus already has that code.');
      }
      throw error;
    });
    return this.one(id, schoolId);
  }

  async change(id: string, body: ChangeCampus, schoolId?: string): Promise<Campus> {
    await this.write(schoolId, async (client, audit) => {
      const { rows } = await client.query<Row>(`SELECT b.*, '0' AS students, '0' AS staff, '0' AS classes FROM branch b WHERE b.id = $1 FOR UPDATE`, [id]);
      const before = rows[0];
      if (!before) throw new NotFoundException('No such campus.');
      if (body.status === 'closed' && before.status !== 'closed') {
        const { rows: open } = await client.query<{ n: string }>("SELECT count(*)::text AS n FROM branch WHERE status = 'active' AND id <> $1", [id]);
        if (Number(open[0]?.n ?? 0) === 0) throw new ConflictException('This is the school’s only open campus; it cannot be closed.');
        const { rows: kids } = await client.query<{ n: string }>(
          "SELECT count(*)::text AS n FROM student WHERE branch_id = $1 AND status = 'enrolled'",
          [id],
        );
        if (Number(kids[0]?.n ?? 0) > 0) {
          throw new ConflictException(`${kids[0]!.n} children are enrolled at this campus. Move them before closing it.`);
        }
      }
      await client.query(
        `UPDATE branch SET name = coalesce($2, name), address = coalesce($3, address),
                state_code = coalesce($4, state_code), status = coalesce($5, status)
          WHERE id = $1`,
        [id, body.name?.trim() ?? null, body.address?.trim() ?? null, body.stateCode ?? null, body.status ?? null],
      );
      audit({
        action: body.status === 'closed' ? 'campus.closed' : body.status === 'active' && before.status === 'closed' ? 'campus.reopened' : 'campus.changed',
        entityType: 'branch',
        entityId: id,
        summary:
          body.status === 'closed'
            ? `Closed the campus ${before.name}`
            : body.status === 'active' && before.status === 'closed'
              ? `Reopened the campus ${before.name}`
              : `Changed the campus ${before.name}`,
        before: { name: before.name, address: before.address, status: before.status },
        after: { name: body.name ?? before.name, address: body.address ?? before.address, status: body.status ?? before.status },
      });
    });
    return this.one(id, schoolId);
  }

  private write<T>(
    schoolId: string | undefined,
    fn: Parameters<DatabaseService['mutate']>[0] extends (...a: infer A) => unknown ? (...a: A) => Promise<T> : never,
  ): Promise<T> {
    if (!schoolId) return this.db.mutate(fn);
    const context = currentContext();
    return this.db.mutateAsTenant(
      { tenantId: schoolId, actorLabel: `${context?.actorLabel ?? 'An operator'} (platform)`, requestId: currentRequestId() },
      fn,
    );
  }

  private async one(id: string, schoolId?: string): Promise<Campus> {
    const found = (await this.list(schoolId)).find((c) => c.id === id);
    if (!found) throw new NotFoundException('No such campus.');
    return found;
  }
}

@ApiTags('settings')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'campuses', version: '1' })
export class CampusesController {
  constructor(private readonly campuses: CampusesService) {}

  @Get()
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiOperation({ operationId: 'listCampuses', summary: 'The school’s campuses, with children, staff and classes at each' })
  @ApiOkResponse({ type: [Campus] })
  list(): Promise<Campus[]> {
    return this.campuses.list();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiOperation({ operationId: 'addCampus', summary: 'Add a campus to the school' })
  @ApiCreatedResponse({ type: Campus })
  @ApiConflictResponse({ description: 'Another campus already has that code.' })
  add(@Body() body: AddCampus): Promise<Campus> {
    return this.campuses.add(body);
  }

  @Patch(':id')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiOperation({ operationId: 'changeCampus', summary: 'Rename a campus, change its address, or close or reopen it' })
  @ApiOkResponse({ type: Campus })
  @ApiConflictResponse({ description: 'The only open campus, or children still enrolled there.' })
  change(@Param('id', ParseUUIDPipe) id: string, @Body() body: ChangeCampus): Promise<Campus> {
    return this.campuses.change(id, body);
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/schools/:schoolId/campuses', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformCampusesController {
  constructor(private readonly campuses: CampusesService) {}

  @Get()
  @RequirePlatformPermission({ module: 'platform_tenants', level: 'R' })
  @ApiOperation({ operationId: 'listSchoolCampuses', summary: 'A school’s campuses, for the platform' })
  @ApiOkResponse({ type: [Campus] })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  list(@Param('schoolId', ParseUUIDPipe) schoolId: string): Promise<Campus[]> {
    return this.campuses.list(schoolId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: 'platform_tenants', level: 'A' })
  @ApiOperation({ operationId: 'addSchoolCampus', summary: 'Add a campus to a school, recorded in its trail as the platform' })
  @ApiCreatedResponse({ type: Campus })
  add(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: AddCampus): Promise<Campus> {
    return this.campuses.add(body, schoolId);
  }

  @Patch(':id')
  @RequirePlatformPermission({ module: 'platform_tenants', level: 'A' })
  @ApiOperation({ operationId: 'changeSchoolCampus', summary: 'Rename, close or reopen a school’s campus' })
  @ApiOkResponse({ type: Campus })
  change(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ChangeCampus,
  ): Promise<Campus> {
    return this.campuses.change(id, body, schoolId);
  }
}

@Module({
  controllers: [CampusesController, PlatformCampusesController],
  providers: [CampusesService, PlatformPermissionGuard],
})
export class CampusesModule {}
