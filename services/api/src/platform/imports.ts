import {
  BadRequestException,
  Body,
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
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { AppAccessService } from '../app-access/app-access.service';
import { BulkGuardianResult } from '../app-access/app-access.dto';
import { DatabaseService } from '../database/database.service';
import { currentContext, runInTenantContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { ImportProblem, StaffImportResult, ImportStaffRow, StaffImportService } from '../staff/staff-import';
import { ImportStudentRow } from '../students/students.dto';
import { StudentsService } from '../students/students.service';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';

/**
 * The import centre (owner, 2026-11-02, S4-PLT-29).
 *
 * Getting a school live means its spreadsheets: children, staff, then parents
 * on the app. The platform does that for a school, but never invisibly: each
 * run states why, and is done inside the school as a support visit
 * (impersonation_grant) - the record a school reads to answer "when was the
 * platform in our data, and why". The work itself is the school's own import,
 * so the platform cannot import anything a school could not.
 */
const VISIT_MINUTES = 30;

export class ImportBody {
  @ApiProperty({ enum: ['students', 'staff'] }) @IsIn(['students', 'staff']) kind!: 'students' | 'staff';
  @ApiProperty({ description: 'Why the platform is importing for this school. Recorded on the visit the school sees.' })
  @IsString()
  @MinLength(8)
  @MaxLength(300)
  reason!: string;
  @ApiPropertyOptional({ maxLength: 200 }) @IsOptional() @IsString() @MaxLength(200) fileName?: string;
  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() dryRun?: boolean;
  @ApiPropertyOptional({ type: [ImportStudentRow], description: 'With kind students.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => ImportStudentRow)
  students?: ImportStudentRow[];
  @ApiPropertyOptional({ type: [ImportStaffRow], description: 'With kind staff.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => ImportStaffRow)
  staff?: ImportStaffRow[];
}

export class ParentsBody {
  @ApiProperty() @IsString() @MinLength(8) @MaxLength(300) reason!: string;
  @ApiPropertyOptional({ default: false, description: 'Send each new parent a welcome text.' }) @IsOptional() @IsBoolean() sendWelcome?: boolean;
}

export class PlatformImportResult extends StaffImportResult {
  @ApiProperty({ format: 'uuid', description: 'The support visit this ran under.' }) visitId!: string;
}

export class PlatformParentsResult extends BulkGuardianResult {
  @ApiProperty({ format: 'uuid' }) visitId!: string;
}

export class PlaceClass {
  @ApiProperty() name!: string;
  @ApiProperty({ type: [String] }) sections!: string[];
}

export class PlaceCampus {
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: [PlaceClass], description: 'Classes of the newest year at this campus.' }) classes!: PlaceClass[];
}

/** A school's own names, for its template and its refusals (S4-PLT-34). */
export class SchoolPlaces {
  @ApiProperty({ nullable: true, type: String, description: 'The newest academic year with classes, or null when there are none.' }) academicYear!: string | null;
  @ApiProperty({ type: [PlaceCampus] }) campuses!: PlaceCampus[];
}

/** Names that exist, said after a refusal that named one that does not. */
export function withWhatExists(message: string, places: SchoolPlaces): string {
  const list = (names: string[]) => (names.length > 8 ? `${names.slice(0, 8).join(', ')} and ${names.length - 8} more` : names.join(', '));
  if (/campus/i.test(message) && /no (open )?campus|more than one campus|campus called/i.test(message)) {
    return `${message} This school has: ${list(places.campuses.map((c) => `${c.name} (${c.code})`))}.`;
  }
  if (/no class called|no section|section called/i.test(message)) {
    const classes = places.campuses.flatMap((c) => c.classes.map((k) => (k.sections.length ? `${k.name} (${k.sections.join(', ')})` : k.name)));
    return classes.length
      ? `${message} Classes this year: ${list(classes)}.`
      : `${message} This school has no classes yet: leave Class and Section empty, or have the school create its classes first.`;
  }
  return message;
}

export function placesFrom(rows: { campus_code: string; campus_name: string; academic_year: string | null; class_name: string | null; section_name: string | null }[]): SchoolPlaces {
  const campuses: PlaceCampus[] = [];
  for (const r of rows) {
    let campus = campuses.find((c) => c.code === r.campus_code);
    if (!campus) campuses.push((campus = { code: r.campus_code, name: r.campus_name, classes: [] }));
    if (!r.class_name) continue;
    let klass = campus.classes.find((k) => k.name === r.class_name);
    if (!klass) campus.classes.push((klass = { name: r.class_name, sections: [] }));
    if (r.section_name && !klass.sections.includes(r.section_name)) klass.sections.push(r.section_name);
  }
  return { academicYear: rows.find((r) => r.class_name)?.academic_year ?? null, campuses };
}

export class ImportLogEntry {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ enum: ['students', 'staff', 'parents'] }) kind!: string;
  @ApiProperty() fileName!: string;
  @ApiProperty() rowsIn!: number;
  @ApiProperty() created!: number;
  @ApiProperty() reason!: string;
  @ApiProperty() by!: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
}

interface Operator {
  id: string;
  label: string;
}

function operator(): Operator {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { id: context.userId, label: context.actorLabel ?? 'The platform' };
}

/** Problems from either import, in one shape. */
const asProblems = (r: { problems: { line: number; admissionNo?: string; key?: string; message: string }[] }): ImportProblem[] =>
  r.problems.map((p) => ({ line: p.line, key: p.key ?? p.admissionNo ?? '', message: p.message }));

@Injectable()
export class ImportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly students: StudentsService,
    private readonly staff: StaffImportService,
    private readonly access: AppAccessService,
  ) {}

  /**
   * The support visit this operator holds in the school, opened with the
   * reason when there is none live. A preview and the import after it share
   * one visit; the school sees one entry, not one per click.
   */
  private async visit(schoolId: string, op: Operator, reason: string): Promise<string> {
    const { rows: schools } = await this.db.withCurrentTenant((client) =>
      client.query<{ id: string; status: string }>('SELECT id, status FROM app_platform_school_states() WHERE id = $1', [schoolId]),
    );
    const school = schools[0];
    if (!school) throw new NotFoundException('No such school.');
    if (school.status !== 'active') throw new ForbiddenException('The school is not active. Reopen it before importing.');

    const live = await this.db.withTenant(schoolId, async (client) =>
      (
        await client.query<{ id: string }>(
          `SELECT id FROM impersonation_grant
            WHERE operator_user_id = $1 AND target_user_id IS NULL AND ended_at IS NULL AND expires_at > now()
            ORDER BY expires_at DESC LIMIT 1`,
          [op.id],
        )
      ).rows[0],
    );
    if (live) return live.id;
    return this.db.mutateAsTenant(
      { tenantId: schoolId, userId: op.id, actorLabel: `${op.label} (platform support)`, requestId: currentRequestId(), impersonatedBy: { userId: op.id, label: op.label } },
      async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO impersonation_grant (tenant_id, operator_user_id, operator_label, reason, expires_at)
           VALUES (app_current_tenant_id(), $1, $2, $3, now() + ($4 || ' minutes')::interval) RETURNING id`,
          [op.id, op.label, `Import: ${reason}`, String(VISIT_MINUTES)],
        );
        const id = rows[0]!.id;
        audit({ action: 'support.session_opened', entityType: 'impersonation_grant', entityId: id, summary: `The platform came in to import: ${reason}` });
        return id;
      },
    );
  }

  private async endVisit(schoolId: string, op: Operator, visitId: string): Promise<void> {
    await this.db.mutateAsTenant(
      { tenantId: schoolId, userId: op.id, actorLabel: `${op.label} (platform support)`, requestId: currentRequestId(), impersonatedBy: { userId: op.id, label: op.label } },
      async (client, audit) => {
        await client.query('UPDATE impersonation_grant SET ended_at = now() WHERE id = $1 AND ended_at IS NULL', [visitId]);
        audit({ action: 'support.session_ended', entityType: 'impersonation_grant', entityId: visitId, summary: 'The platform finished importing and left' });
      },
    );
  }

  /** Inside the school, as the support visit: every row read and written is that school's, and audited as the platform. */
  private inSchool<T>(schoolId: string, op: Operator, fn: () => Promise<T>): Promise<T> {
    return runInTenantContext(
      {
        tenantId: schoolId,
        userId: op.id,
        actorLabel: `${op.label} (platform support)`,
        requestId: currentRequestId(),
        impersonatedBy: { userId: op.id, label: op.label },
      },
      fn,
    );
  }

  private async log(schoolId: string, kind: string, fileName: string, rowsIn: number, created: number, reason: string, visitId: string, op: Operator): Promise<void> {
    await this.db.mutate(async (client, audit) => {
      await client.query(
        `INSERT INTO platform_import (tenant_id, branch_id, school_id, kind, file_name, rows_in, created, reason, visit_id, by_label)
         SELECT app_current_tenant_id(), b.id, $1, $2, $3, $4, $5, $6, $7, $8
           FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1`,
        [schoolId, kind, fileName, rowsIn, created, reason, visitId, op.label],
      );
      audit({
        action: 'platform.imported',
        entityType: 'platform_import',
        summary: `Imported ${created} ${kind} for a school${fileName ? ` from ${fileName}` : ''}: ${reason}`,
        after: { schoolId, kind, rowsIn, created },
      });
    });
  }

  async places(schoolId: string): Promise<SchoolPlaces> {
    const rows = await this.db.withCurrentTenant(async (client) =>
      (
        await client.query<{ campus_code: string; campus_name: string; academic_year: string | null; class_name: string | null; section_name: string | null }>(
          'SELECT * FROM app_platform_school_places($1)',
          [schoolId],
        )
      ).rows,
    );
    if (rows.length === 0) throw new NotFoundException('No such school, or it has no open campus.');
    return placesFrom(rows);
  }

  async run(schoolId: string, body: ImportBody): Promise<PlatformImportResult> {
    const op = operator();
    const rows = body.kind === 'students' ? body.students ?? [] : body.staff ?? [];
    if (rows.length === 0) throw new BadRequestException(`No ${body.kind} rows were sent.`);
    const reason = body.reason.trim();
    const visitId = await this.visit(schoolId, op, reason);
    const dryRun = body.dryRun ?? false;
    const result =
      body.kind === 'students'
        ? await this.inSchool(schoolId, op, () => this.students.importStudents(schoolId, op.id, body.students ?? [], dryRun))
        : await this.inSchool(schoolId, op, () => this.staff.importStaff(body.staff ?? [], dryRun));
    if (result.committed) {
      await this.log(schoolId, body.kind, body.fileName?.trim() ?? '', rows.length, result.created, reason, visitId, op);
      await this.endVisit(schoolId, op, visitId);
    }
    const problems = asProblems(result);
    if (problems.length) {
      const places = await this.places(schoolId);
      for (const p of problems) p.message = withWhatExists(p.message, places);
    }
    return { committed: result.committed, created: result.created, problems, visitId };
  }

  async parents(schoolId: string, body: ParentsBody): Promise<PlatformParentsResult> {
    const op = operator();
    const reason = body.reason.trim();
    const visitId = await this.visit(schoolId, op, reason);
    const result = await this.inSchool(schoolId, op, () => this.access.bulk(schoolId, op.id, { sendWelcome: body.sendWelcome ?? false }));
    await this.log(schoolId, 'parents', '', result.students, result.created + result.linked, reason, visitId, op);
    await this.endVisit(schoolId, op, visitId);
    return { ...result, visitId };
  }

  async history(from?: string, to?: string): Promise<ImportLogEntry[]> {
    for (const d of [from, to]) {
      if (d !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new BadRequestException('from and to are days, as 2026-11-02.');
    }
    const rows = await this.db.withCurrentTenant(async (client) =>
      (
        await client.query<{
          id: string; school_id: string; school_name: string | null; kind: string; file_name: string; rows_in: number; created: number; reason: string; by_label: string; at: Date;
        }>(
          `SELECT i.*, s.name AS school_name FROM platform_import i
             LEFT JOIN app_platform_school_states() s ON s.id = i.school_id
            WHERE ($1::date IS NULL OR i.at >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
              AND ($2::date IS NULL OR i.at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
            ORDER BY i.at DESC LIMIT 200`,
          [from ?? null, to ?? null],
        )
      ).rows,
    );
    return rows.map((r) => ({
      id: r.id,
      schoolId: r.school_id,
      schoolName: r.school_name ?? '',
      kind: r.kind,
      fileName: r.file_name,
      rowsIn: r.rows_in,
      created: r.created,
      reason: r.reason,
      by: r.by_label,
      at: r.at.toISOString(),
    }));
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Post('schools/:schoolId/imports')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'importForSchool',
    summary: "Import a school's students or staff from a spreadsheet, all of it or none of it, as a recorded support visit",
    description:
      'With dryRun the import runs and is rolled back: every problem, by line, and nothing kept. The reason is written on the ' +
      "support visit the school sees; a preview and the import after it share one visit, which ends when the import commits.",
  })
  @ApiOkResponse({ type: PlatformImportResult })
  @ApiBadRequestResponse({ description: 'No rows, or a reason shorter than a sentence.' })
  @ApiForbiddenResponse({ description: 'The school is not active, or the caller may not change platform tenants.' })
  run(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: ImportBody): Promise<PlatformImportResult> {
    return this.imports.run(schoolId, body);
  }

  @Get('schools/:schoolId/places')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getSchoolPlaces',
    summary: "A school's campuses, and the classes and sections of its newest year, by name - for its import template",
    description: 'Names only. No visit is opened: nothing about a person is read.',
  })
  @ApiOkResponse({ type: SchoolPlaces })
  places(@Param('schoolId', ParseUUIDPipe) schoolId: string): Promise<SchoolPlaces> {
    return this.imports.places(schoolId);
  }

  @Post('schools/:schoolId/parents-access')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'giveParentsAccessForSchool',
    summary: "Give app access to every parent on a school's admissions, as a recorded support visit",
    description: 'The school’s own bulk grant: a parent with a mobile on the admission gets a login linked to their child. Idempotent.',
  })
  @ApiOkResponse({ type: PlatformParentsResult })
  parents(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: ParentsBody): Promise<PlatformParentsResult> {
    return this.imports.parents(schoolId, body);
  }

  @Get('imports')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listPlatformImports', summary: 'What the platform has imported, where, and why; newest first' })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiOkResponse({ type: [ImportLogEntry] })
  history(@Query('from') from?: string, @Query('to') to?: string): Promise<ImportLogEntry[]> {
    return this.imports.history(from, to);
  }
}
